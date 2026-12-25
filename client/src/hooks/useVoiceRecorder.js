import { useRef, useState, useCallback } from 'react'
import { supabase } from '../lib/supabase'

/**
 * useVoiceRecorder(onChunk, onTranscript)
 *
 * onChunk(ArrayBuffer)              — called for every raw PCM frame
 * onTranscript({ type, transcript }) — called for every message from /ws/transcribe
 *
 * Returned extra state:
 *   wsStatus  'idle' | 'connecting' | 'connected' | 'closed' | 'error'
 */
export function useVoiceRecorder(onChunk, onTranscript) {
  const [isRecording, setIsRecording] = useState(false)
  const [error,       setError]       = useState('')
  const [wsStatus,    setWsStatus]    = useState('idle')

  const sessionRef   = useRef(null)  //current or last session object
  const sessionIdRef = useRef(0)     //bumped to ignore old sessions

  //keep the newest callbacks without causing re-renders
  const onChunkRef      = useRef(onChunk)
  const onTranscriptRef = useRef(onTranscript)
  onChunkRef.current      = onChunk
  onTranscriptRef.current = onTranscript

  //close mic and socket for a session part
  const closeSession = useCallback((session, closeWs = true) => {
    if (!session) return
    if (session.closeTimer) clearTimeout(session.closeTimer)
    if (session.node) {
      session.node.port.onmessage = null
      try { session.node.disconnect() } catch {}
    }
    session.stream?.getTracks().forEach((t) => t.stop())
    try { session.ctx?.close() } catch {}
    session.stream = null
    session.ctx    = null
    session.node   = null
    if (closeWs && session.ws) {
      const ws = session.ws
      ws.onopen = null
      ws.onmessage = null
      ws.onclose = null
      ws.onerror = null
      try {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close()
        }
      } catch {}
    }
    if (closeWs) session.ws = null
  }, [])

  //cancel part: close mic + WebSocket and ignore later transcripts
  const cancel = useCallback(() => {
    sessionIdRef.current += 1
    const session = sessionRef.current
    sessionRef.current = null
    if (session) closeSession(session, true)
    setIsRecording(false)
    setWsStatus('idle')
  }, [closeSession])

  //start part
  const start = useCallback(async () => {
    //cancel old session before starting a new one part
    sessionIdRef.current += 1
    const old = sessionRef.current
    sessionRef.current = null
    if (old) closeSession(old, true)

    setError('')
    setWsStatus('connecting')

    //get the Supabase access token for the first WebSocket message part
    let token = ''
    try {
      const { data } = await supabase.auth.getSession()
      token = data?.session?.access_token || ''
    } catch {}
    if (!token) {
      setError('Not signed in')
      setWsStatus('error')
      return false
    }

    const id = ++sessionIdRef.current
    const session = {
      id, ws: null, stream: null, ctx: null, node: null,
      open: false, pending: [], stopQueued: false, stopSent: false,
      stopping: false, finalized: false, closeTimer: null, finalize: null,
    }
    sessionRef.current = session

    try {
      //1. open WebSocket first so PCM can start flowing immediately
      const wsProto = location.protocol === 'https:' ? 'wss' : 'ws'
      const ws = new WebSocket(`${wsProto}://${location.host}/ws/transcribe`)
      ws.binaryType = 'arraybuffer'
      session.ws = ws

      //queue audio and stop until the socket is open part
      const sendAudio = (buf) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(buf)
        else session.pending.push(buf)
      }
      const sendStop = () => {
        if (ws.readyState === WebSocket.OPEN) {
          session.stopSent = true
          ws.send('stop')
        } else {
          session.stopQueued = true
        }
      }

      ws.onopen = () => {
        if (sessionIdRef.current !== id) return
        session.open = true
        console.log('[transcribe] WebSocket connected')
        setWsStatus('connected')
        //token goes as the first message, not in the URL part
        ws.send(JSON.stringify({ type: 'auth', token }))
        //send any audio queued while connecting, then stop if queued
        for (const buf of session.pending) ws.send(buf)
        session.pending = []
        if (session.stopQueued) {
          session.stopQueued = false
          sendStop()
        }
      }

      ws.onclose = (e) => {
        if (sessionIdRef.current !== id) return
        console.log('[transcribe] WebSocket closed', e.code, e.reason)
        setWsStatus('closed')
      }

      ws.onmessage = (e) => {
        //ignore messages from a cancelled or old session part
        if (sessionIdRef.current !== id) return
        try {
          const msg = JSON.parse(e.data)
          console.log('transcribe msg', msg)   // ← required debug line
          onTranscriptRef.current?.(msg)
        } catch {
          console.warn('[transcribe] unparseable frame:', e.data)
        }
      }

      ws.onerror = () => {
        if (sessionIdRef.current !== id) return
        console.error('[transcribe] WebSocket error')
        setWsStatus('error')
        setError('WebSocket error — is the server running?')
      }

      //2. get microphone
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      })
      //cancelled while waiting for mic permission part
      if (sessionIdRef.current !== id) {
        stream.getTracks().forEach((t) => t.stop())
        return false
      }
      session.stream = stream

      // Force 24000 Hz so the graph runs at the target rate natively.
      // This paces chunk delivery at real-time and makes ratio=1 in the worklet.
      const ctx = new AudioContext({ sampleRate: 24000 })
      session.ctx = ctx
      console.log('[recorder] AudioContext sampleRate:', ctx.sampleRate)
      await ctx.audioWorklet.addModule('/pcm-worklet.js')
      if (sessionIdRef.current !== id) {
        closeSession(session, true)
        return false
      }

      const source = ctx.createMediaStreamSource(stream)
      const node   = new AudioWorkletNode(ctx, 'pcm-processor')
      session.node = node

      node.port.onmessage = (e) => {
        if (sessionIdRef.current !== id) return
        const buf = e.data
        console.log('[recorder] chunk bytes:', buf.byteLength)
        //pass chunk to the local consumer (for WAV preview)
        onChunkRef.current?.(buf)
        //stream to server over WebSocket (queued while connecting)
        sendAudio(buf)
      }

      //silent output so the browser keeps the worker alive
      const mute = ctx.createGain()
      mute.gain.value = 0
      source.connect(node)
      node.connect(mute)
      mute.connect(ctx.destination)

      setIsRecording(true)
      return true
    } catch (err) {
      //mic failed: close the socket and do not start recording part
      if (sessionIdRef.current === id) {
        closeSession(session, true)
        sessionRef.current = null
        setWsStatus('error')
        setError(err.name + ': ' + err.message)
        setIsRecording(false)
      }
      return false
    }
  }, [closeSession])

  //stop part
  const stop = useCallback(() => {
    const session = sessionRef.current
    if (!session) {
      setIsRecording(false)
      return
    }
    if (session.stopping) return
    const { id } = session
    session.stopping = true
    setIsRecording(false)

    const finalize = () => {
      if (session.finalized) return
      session.finalized = true
      if (session.closeTimer) clearTimeout(session.closeTimer)
      //send stop only after the last chunk was sent or queued part
      if (sessionIdRef.current === id && !session.stopSent && !session.stopQueued) {
        if (session.ws && session.ws.readyState === WebSocket.OPEN) {
          session.stopSent = true
          session.ws.send('stop')
        } else if (session.ws) {
          session.stopQueued = true
        }
      }
      //close the mic only; keep the socket open for the final transcript part
      if (session.node) {
        session.node.port.onmessage = null
        try { session.node.disconnect() } catch {}
      }
      session.stream?.getTracks().forEach((t) => t.stop())
      try { session.ctx?.close() } catch {}
      session.stream = null
      session.ctx    = null
      session.node   = null
    }
    //flush any remaining PCM samples from the worklet
    if (session.node) {
      try { session.node.port.postMessage('flush') } catch {}
    }
    //wait a short time so the flushed last chunk is sent before stop part
    session.closeTimer = setTimeout(finalize, 120)
  }, [])

  return { isRecording, error, wsStatus, start, stop, cancel }
}
