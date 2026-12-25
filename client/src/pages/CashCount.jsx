//cash count part: opened from the Dashboard
import { useState, useEffect, useCallback } from 'react'
import { loadCashCountData, calcExpectedCash, cashCountStatus, saveCashCount } from '../lib/cashCount'
import Icon from '../components/Icon'

function fmt(n) {
  return Number(n).toLocaleString('en-NA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function parseInput(value) {
  if (value === '' || value === null || value === undefined) return null
  const n = Number(value)
  if (isNaN(n) || n < 0) return null
  return n
}

export default function CashCount({ userId, onBack }) {
  const [totals,  setTotals]  = useState(null)
  const [loading, setLoading] = useState(true)
  const [err,     setErr]     = useState('')

  const [opening,    setOpening]    = useState('')
  const [cardMobile, setCardMobile] = useState('')
  const [counted,    setCounted]    = useState('')

  const [saving,  setSaving]  = useState(false)
  const [saved,   setSaved]   = useState(false)
  const [formErr, setFormErr] = useState('')

  const load = useCallback(async () => {
    if (!userId) return
    setLoading(true)
    setErr('')
    try {
      const data = await loadCashCountData(userId)
      setTotals(data)
    } catch (e) {
      setTotals(null)
      setErr(e?.message || 'Could not load today\'s cash totals.')
    } finally {
      setLoading(false)
    }
  }, [userId])

  useEffect(() => { load() }, [load])

  const openingNum = parseInput(opening)
  const cardNum    = parseInput(cardMobile)
  const countedNum = parseInput(counted)

  const expected = totals
    ? calcExpectedCash({
        openingCash:      openingNum ?? 0,
        salesPaid:        totals.salesPaid,
        customerPayments: totals.customerPayments,
        cardMobile:       cardNum ?? 0,
        cashExpenses:     totals.cashExpenses,
      })
    : 0

  const status = countedNum != null ? cashCountStatus(countedNum, expected) : null

  function change(setter, value) {
    setter(value)
    setSaved(false)
    setFormErr('')
  }

  async function save() {
    if (openingNum == null) { setFormErr('Enter the opening cash. Use 0 if there was none.'); return }
    if (cardNum == null)    { setFormErr('Enter the card or mobile money received. Use 0 if there was none.'); return }
    if (countedNum == null) { setFormErr('Enter the cash counted. Use 0 if there was none.'); return }
    setSaving(true)
    setFormErr('')
    try {
      await saveCashCount(userId, { counted: countedNum, expected })
      setSaved(true)
    } catch (e) {
      setFormErr('Could not save the cash count: ' + (e?.message || 'Please try again.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div style={{ padding: '16px 16px 8px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
        <button onClick={onBack} style={iconBtn} aria-label="Back to dashboard">
          <Icon name="back" size={20} />
        </button>
        <h3 style={{ margin: 0, fontSize: 16, flex: 1 }}>End of day cash count</h3>
        <button onClick={load} style={ghostBtn}>
          <Icon name="refresh" size={20} /> Refresh
        </button>
      </div>

      {loading && <p style={msgStyle}>Loading…</p>}
      {err && <p style={{ ...msgStyle, color: '#dc2626' }}>Error: {err}</p>}

      {!loading && !err && totals && (
        <>
          {/* expected cash card */}
          <div style={summaryCard}>
            <p style={{ margin: '0 0 4px', fontSize: 13, color: 'rgba(255,255,255,0.8)' }}>
              Expected cash · {totals.date}
            </p>
            <p style={{ margin: 0, fontSize: 32, fontWeight: 700, color: '#fff' }}>
              N${fmt(expected)}
            </p>
          </div>

          {/* status card */}
          {status && (
            <div style={statusCard(status.kind)}>
              <p style={{ margin: 0, fontSize: 18, fontWeight: 700, color: statusColor(status.kind) }}>
                {status.kind === 'balanced' && 'Balanced'}
                {status.kind === 'short' && `Short by N$${fmt(status.amount)}`}
                {status.kind === 'over' && `Over by N$${fmt(status.amount)}`}
              </p>
            </div>
          )}

          {/* inputs */}
          <div style={cardStyle}>
            <h4 style={sectionHead}>Cash count inputs</h4>

            <label style={labelStyle}>Opening cash (N$)</label>
            <input
              type="number" min="0" step="0.01"
              value={opening}
              onChange={(e) => change(setOpening, e.target.value)}
              placeholder="0.00"
              style={fieldStyle}
            />

            <label style={labelStyle}>Money received today by card or mobile money (N$)</label>
            <input
              type="number" min="0" step="0.01"
              value={cardMobile}
              onChange={(e) => change(setCardMobile, e.target.value)}
              placeholder="0.00"
              style={fieldStyle}
            />

            <label style={labelStyle}>Cash counted (N$)</label>
            <input
              type="number" min="0" step="0.01"
              value={counted}
              onChange={(e) => change(setCounted, e.target.value)}
              placeholder="0.00"
              style={fieldStyle}
            />
          </div>

          {/* breakdown */}
          <div style={{ ...cardStyle, marginTop: 12 }}>
            <h4 style={sectionHead}>How expected cash is calculated</h4>
            <Row label="Opening cash" value={`N$${fmt(openingNum ?? 0)}`} />
            <Row label="Paid on today's sales" value={`+ N$${fmt(totals.salesPaid)}`} />
            <Row label="Today's customer payments" value={`+ N$${fmt(totals.customerPayments)}`} />
            <Row label="Card or mobile money received" value={`− N$${fmt(cardNum ?? 0)}`} />
            <Row label="Today's cash expenses" value={`− N$${fmt(totals.cashExpenses)}`} />
            <Row label="Expected cash" value={`N$${fmt(expected)}`} strong />
          </div>

          <p style={noteStyle}>
            Cash expenses include stock purchases. Card or mobile money is subtracted because it is not in the cash drawer.
          </p>

          {formErr && <p style={errStyle}>{formErr}</p>}
          {saved && (
            <p style={okStyle}>Cash count saved. Expected N${fmt(expected)} and counted N${fmt(countedNum ?? 0)}.</p>
          )}

          <button
            onClick={save}
            disabled={saving || saved}
            style={{ ...saveBtn, opacity: saving || saved ? 0.6 : 1 }}
          >
            {saving ? 'Saving…' : saved ? 'Saved' : 'Save cash count'}
          </button>
        </>
      )}
    </div>
  )
}

function Row({ label, value, strong }) {
  return (
    <div style={{
      display: 'flex', justifyContent: 'space-between', gap: 12,
      padding: '8px 0', borderBottom: '1px solid #f1f5f9',
    }}>
      <span style={{ fontSize: 13, color: '#6b7280' }}>{label}</span>
      <span style={{
        fontSize: 13, textAlign: 'right',
        fontWeight: strong ? 700 : 600,
        color: strong ? '#1a1a1a' : '#374151',
        whiteSpace: 'nowrap',
      }}>
        {value}
      </span>
    </div>
  )
}

// ── styles ────────────────────────────────────────────────────────────────────

const msgStyle = { padding: '24px 0', textAlign: 'center', color: '#6b7280' }
const summaryCard = {
  background: '#14532d', borderRadius: 16, padding: '20px 18px', marginBottom: 12,
}
const cardStyle = {
  background: '#ffffff', border: '1px solid #e5e7eb',
  borderRadius: 12, boxShadow: '0 1px 4px rgba(0,0,0,0.08)', padding: '12px 14px',
}
const sectionHead = {
  margin: '0 0 8px', fontSize: 11, fontWeight: 700, color: '#6b7280',
  textTransform: 'uppercase', letterSpacing: '.04em',
}
const labelStyle = {
  display: 'block', fontSize: 11, color: '#6b7280', marginBottom: 2,
}
const fieldStyle = {
  display: 'block', width: '100%', padding: '8px 10px', fontSize: 14,
  border: '1px solid #d1d5db', borderRadius: 6, boxSizing: 'border-box',
  minHeight: 44, marginBottom: 8,
}
const noteStyle = {
  margin: '10px 0 0', fontSize: 12, color: '#374151',
  background: '#f8fafc', border: '1px solid #e2e8f0',
  borderRadius: 8, padding: '8px 10px', lineHeight: 1.4,
}
const errStyle = {
  fontSize: 12, color: '#dc2626', background: '#fef2f2',
  border: '1px solid #fca5a5', borderRadius: 6, padding: '6px 10px', margin: '10px 0 0',
}
const okStyle = {
  fontSize: 12, color: '#166534', background: '#f0fdf4',
  border: '1px solid #bbf7d0', borderRadius: 6, padding: '6px 10px', margin: '10px 0 0',
}
const saveBtn = {
  background: '#16a34a', color: '#fff', border: 'none',
  borderRadius: 8, padding: '10px 16px', fontSize: 14, cursor: 'pointer',
  minHeight: 44, fontWeight: 600, width: '100%', marginTop: 14,
}
const ghostBtn = {
  background: 'none', border: '1px solid #d1d5db', borderRadius: 6,
  padding: '6px 12px', fontSize: 13, cursor: 'pointer', color: '#374151',
  minHeight: 44, display: 'inline-flex', alignItems: 'center', gap: 6,
}
const iconBtn = {
  background: 'none', border: 'none', padding: 8, cursor: 'pointer',
  color: '#374151', minWidth: 44, minHeight: 44,
  display: 'flex', alignItems: 'center', justifyContent: 'center',
}
const statusColor = (kind) => (
  kind === 'balanced' ? '#166534' : kind === 'short' ? '#991b1b' : '#92400e'
)
const statusCard = (kind) => ({
  background: kind === 'balanced' ? '#f0fdf4' : kind === 'short' ? '#fef2f2' : '#fffbeb',
  border: `1px solid ${kind === 'balanced' ? '#bbf7d0' : kind === 'short' ? '#fecaca' : '#fde68a'}`,
  borderRadius: 12, padding: '12px 14px', marginBottom: 12, textAlign: 'center',
})
