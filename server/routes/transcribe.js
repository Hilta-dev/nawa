/**
 * /ws/transcribe  — browser WebSocket proxy to Meta Muse Voice Transcribe.
 *
 * Auth: the first text frame from the browser must be JSON:
 *   { "type": "auth", "token": "<supabase access token>" }
 * The token is checked with the Supabase Auth server before any audio is sent.
 *
 * Handshake (official schema: dev.meta.ai/docs/api-reference/voice/schemas):
 *   1.  Open wss://api.meta.ai/v1/asr/realtime — NO auth header on the upgrade
 *   2.  Send ONE JSON text frame immediately:
 *         { authorization: { accessToken: "Bearer <key>" },
 *           audioEncoding: "PCM_24KHZ",
 *           model: "muse-voice-transcribe-1.0",
 *           mode: "PUSH_TO_TALK",
 *           partialMode: "CUMULATIVE" }
 *   3.  Wait for ANY message that has a "sessionId" field — that is the ack.
 *   4.  Only then send binary PCM16 frames (24 kHz mono).
 *   5.  Signal end-of-stream with { "type": "endStream" }.
 *   6.  Meta sends transcript messages; log the raw JSON to learn the exact shape.
 *
 * Protocol (browser → this server), after the auth frame:
 *   binary frames  : raw Int16 PCM chunks at 24 kHz mono
 *   text "stop"    : browser is done speaking
 *
 * Protocol (this server → browser):
 *   { type: "partial", transcript }
 *   { type: "final",   transcript }
 *   { type: "error",   message    }
 */

import { WebSocket } from 'ws';
import { verifySupabaseToken, checkRateLimit } from '../services/auth.js';

const UPSTREAM = 'wss://api.meta.ai/v1/asr/realtime';
const MODEL    = 'muse-voice-transcribe-1.0';

export function attachTranscribeWs(wsServer) {
  wsServer.on('connection', (clientWs, req) => {
    //only handle our path
    if (req.url !== '/ws/transcribe') return;

    console.log('[transcribe] browser connected');

    let state = 'waiting_auth';   // waiting_auth | checking | ready
    let authPending = false;
    const early = [];             // messages that arrive while token check runs
    let handleClientMessage = () => {};

    const authTimer = setTimeout(() => {
      if (state !== 'ready') {
        console.log('[transcribe] auth timeout');
        clientWs.close(1008, 'auth timeout');
      }
    }, 10000);

    //start the session after auth succeeds part
    function startSession() {
      const apiKey = String(process.env.META_API_KEY || '').trim().replace(/^["']+|["']+$/g, '');

      // ─── mock mode ───────────────────────────────────────────────────────────
      if (!apiKey) {
        console.log('[transcribe] no META_API_KEY — running in mock mode');
        let mockTimer = null;

        handleClientMessage = (data, isBinary) => {
          if (!isBinary) {
            const text = data.toString();
            if (text === 'stop') {
              console.log('[transcribe] mock: browser sent stop');
              clearInterval(mockTimer);
              mockTimer = null;
              clientWs.send(JSON.stringify({
                type: 'final',
                transcript: 'Sold 2 bags of maize to Grace, she paid 100 and owes 50.',
              }));
              return;
            }
          }
          if (!mockTimer && clientWs.readyState === WebSocket.OPEN) {
            mockTimer = setInterval(() => {
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(JSON.stringify({ type: 'partial', transcript: '…listening…' }));
              }
            }, 500);
          }
        };

        clientWs.on('close', () => {
          console.log('[transcribe] mock: browser disconnected');
          clearInterval(mockTimer);
        });
        return;
      }

      // ─── real mode ────────────────────────────────────────────────────────────
      let sessionReady  = false;
      let endStreamSent = false;            // true after we signal stop to Meta
      let stopPending   = false;            // browser sent stop before Meta was ready
      let closeTimer    = null;             // 5-s safety timeout after endStream
      const pending     = [];              // PCM frames buffered before sessionId ack

      // Open the upstream connection with NO auth headers on the HTTP upgrade.
      const upstream = new WebSocket(UPSTREAM);

      //send endStream only after all buffered audio is sent part
      function sendEndStream() {
        if (endStreamSent) return;
        if (!sessionReady || upstream.readyState !== WebSocket.OPEN) {
          stopPending = true;
          return;
        }
        stopPending = false;
        endStreamSent = true;
        console.log('[transcribe] signalling endStream');
        upstream.send(JSON.stringify({ type: 'endStream' }));
        // Safety: force-close after 5 s if Meta never sends the final transcript
        closeTimer = setTimeout(() => {
          console.log('[transcribe] endStream timeout — forcing close');
          if (upstream.readyState === WebSocket.OPEN) upstream.close();
        }, 5000);
      }

      upstream.on('open', () => {
        console.log('[transcribe] upstream socket open — sending credential frame');

        // ── First (and only) config frame — exact schema from official docs ─────
        // No extra fields: no sampleRate, no channels, no language.
        upstream.send(JSON.stringify({
          authorization: { accessToken: `Bearer ${apiKey}` },
          audioEncoding: 'PCM_24KHZ',
          model:         MODEL,
          mode:          'PUSH_TO_TALK',
          partialMode:   'CUMULATIVE',
        }));
        // Do NOT send audio yet — wait for the sessionId ack message first.
      });

      upstream.on('message', (raw) => {
        let msg;
        try {
          msg = JSON.parse(raw.toString());
        } catch {
          // Non-JSON frame from Meta — ignore silently
          return;
        }

        // ── Always print the full raw JSON (requirement 4) ─────────────────────
        // This lets us see exactly what field names Meta uses in production.
        // The key is never present in these messages so this is safe to log.
        console.log('[transcribe] upstream raw:', JSON.stringify(msg));

        // ── Session ack: any message that carries sessionId ────────────────────
        // The official docs do not give this message a "type" field; the
        // only reliable signal is the presence of sessionId.
        if (!sessionReady && msg.sessionId) {
          console.log('[transcribe] session ready (sessionId present), flushing',
            pending.length, 'buffered frame(s)');
          sessionReady = true;
          for (const frame of pending) upstream.send(frame);
          pending.length = 0;
          //browser may have sent stop while Meta was still connecting part
          if (stopPending) sendEndStream();
          return;
        }

        // ── Transcript messages ────────────────────────────────────────────────
        // Confirmed shape from the server log: { type:"transcript", transcript:"...", final:true/false }
        // Also handle older guessed shapes so nothing is silently dropped.
        const text = msg.transcript ?? msg.text ?? '';

        const isPartial =
          (msg.type === 'transcript' && msg.final === false) ||
          msg.type === 'transcript.partial' ||
          (msg.type === 'TRANSCRIPT' && msg.isFinal === false) ||
          msg.type === 'partial';

        const isFinal =
          (msg.type === 'transcript' && msg.final === true) ||
          msg.type === 'transcript.final' ||
          msg.type === 'transcript.done'  ||
          (msg.type === 'TRANSCRIPT' && msg.isFinal === true);

        if (isPartial && clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ type: 'partial', transcript: text }));
          return;
        }
        if (isFinal && clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ type: 'final', transcript: text }));
          // Final received — cancel the safety timer and close cleanly
          clearTimeout(closeTimer);
          if (upstream.readyState === WebSocket.OPEN) upstream.close(1000, 'done');
          return;
        }

        // ── Error message from Meta ────────────────────────────────────────────
        if (msg.type === 'error' || msg.error) {
          const detail = JSON.stringify(msg.error ?? msg.message ?? msg);
          console.error('[transcribe] Meta error message:', detail);
          if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(JSON.stringify({ type: 'error', message: 'Meta error: ' + detail }));
          }
        }
        // All other message types are logged by the raw line above; no crash.
      });

      upstream.on('error', (err) => {
        // WebSocket 'error' events from the 'ws' library rarely carry a useful
        // message — the real reason arrives in the 'close' event's reason buffer.
        console.error('[transcribe] upstream socket error:', err.message || '(no message)');
      });

      upstream.on('close', (code, reasonBuf) => {
        clearTimeout(closeTimer);
        const reason = reasonBuf ? reasonBuf.toString() : '';
        console.log('[transcribe] upstream closed — code:', code, '| reason:', reason || '(none)');
        if (clientWs.readyState !== WebSocket.OPEN) return;
        // 1000 = normal close, OR we already sent endStream (Meta closes with 1008
        // "ingress slower than real-time" when it receives endStream — treat that
        // as normal too, because the final transcript was already delivered above).
        const isNormal = code === 1000 || endStreamSent;
        if (!isNormal) {
          clientWs.send(JSON.stringify({
            type: 'error',
            message: `Upstream closed ${code}: ${reason || 'no reason given'}`,
          }));
        }
        clientWs.close();
      });

      // ── Forward messages from the browser to Meta ───────────────────────────
      handleClientMessage = (data, isBinary) => {
        if (!isBinary) {
          // Text frame — decode and check for the stop command
          const text = data.toString();
          if (text === 'stop') {
            console.log('[transcribe] browser sent stop');
            sendEndStream();
          }
          return;
        }

        // Binary: raw PCM16 chunk — forward to Meta
        console.log('[transcribe] chunk bytes:', data.byteLength);
        if (sessionReady && upstream.readyState === WebSocket.OPEN && !endStreamSent) {
          upstream.send(data);
        } else if (!endStreamSent) {
          pending.push(data);
        }
      };

      clientWs.on('close', () => {
        console.log('[transcribe] browser disconnected');
        clearTimeout(closeTimer);
        if (upstream.readyState === WebSocket.OPEN) upstream.close();
      });

      clientWs.on('error', (err) => {
        console.error('[transcribe] client error:', err.message);
        clearTimeout(closeTimer);
        if (upstream.readyState === WebSocket.OPEN) upstream.close();
      });
    }

    // ── First message must be auth: { token } part ────────────────────────────
    clientWs.on('message', async (data, isBinary) => {
      if (state === 'ready') {
        handleClientMessage(data, isBinary);
        return;
      }
      if (authPending) {
        early.push({ data, isBinary });
        return;
      }

      clearTimeout(authTimer);

      if (isBinary) {
        clientWs.send(JSON.stringify({ type: 'error', message: 'Sign in first.' }));
        clientWs.close(1008, 'unauthorized');
        return;
      }

      let token = '';
      try {
        const msg = JSON.parse(data.toString());
        token = msg?.token || msg?.access_token || '';
      } catch {
        token = data.toString().trim();
      }

      authPending = true;
      state = 'checking';
      const user = await verifySupabaseToken(token);
      authPending = false;

      if (clientWs.readyState !== WebSocket.OPEN) return;
      if (!user) {
        console.log('[transcribe] auth failed');
        clientWs.send(JSON.stringify({ type: 'error', message: 'Please sign in again.' }));
        clientWs.close(1008, 'unauthorized');
        return;
      }

      //simple per-user rate limit part
      if (!checkRateLimit(user.id, 'ws', 10, 60000)) {
        console.log('[transcribe] rate limit hit user=%s', user.id);
        clientWs.send(JSON.stringify({ type: 'error', message: 'Too many requests. Please wait a moment and try again.' }));
        clientWs.close(1008, 'rate limit');
        return;
      }

      state = 'ready';
      startSession();
      // replay anything sent during the token check
      for (const m of early) handleClientMessage(m.data, m.isBinary);
      early.length = 0;
    });
  });
}
