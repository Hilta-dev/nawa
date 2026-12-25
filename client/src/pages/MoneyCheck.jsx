//money check part: opened from the Dashboard
import { useState, useEffect, useCallback } from 'react'
import { getMoneyCheck } from '../lib/moneyCheck'
import Icon from '../components/Icon'

function fmt(n) {
  return Number(n).toLocaleString('en-NA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

const PERIODS = [
  { key: 'today', label: 'Today' },
  { key: 'week',  label: 'This week' },
  { key: 'month', label: 'This month' },
]

export default function MoneyCheck({ userId, onBack }) {
  const [period,  setPeriod]  = useState('today')
  const [result,  setResult]  = useState(null)
  const [loading, setLoading] = useState(true)
  const [err,     setErr]     = useState('')

  const load = useCallback(async () => {
    if (!userId) return
    setLoading(true)
    setErr('')
    try {
      const data = await getMoneyCheck(userId, period)
      setResult(data)
    } catch (e) {
      setResult(null)
      setErr(e?.message || 'Could not load Money Check.')
    } finally {
      setLoading(false)
    }
  }, [userId, period])

  useEffect(() => { load() }, [load])

  return (
    <div style={{ padding: '16px 16px 8px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
        <button onClick={onBack} style={iconBtn} aria-label="Back to dashboard">
          <Icon name="back" size={20} />
        </button>
        <h3 style={{ margin: 0, fontSize: 16, flex: 1 }}>Money Check</h3>
        <button onClick={load} style={ghostBtn}>
          <Icon name="refresh" size={20} /> Refresh
        </button>
      </div>

      {/* period buttons */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        {PERIODS.map((p) => {
          const active = period === p.key
          return (
            <button
              key={p.key}
              onClick={() => setPeriod(p.key)}
              style={periodBtn(active)}
            >
              {p.label}
            </button>
          )
        })}
      </div>

      {loading && <p style={msgStyle}>Loading…</p>}
      {err && <p style={{ ...msgStyle, color: '#dc2626' }}>Error: {err}</p>}

      {!loading && !err && result && (
        <>
          {/* profit card */}
          <div style={{
            ...profitCard,
            background: result.profit < 0 ? '#7f1d1d' : '#14532d',
          }}>
            <p style={{ margin: '0 0 4px', fontSize: 13, color: 'rgba(255,255,255,0.8)' }}>
              {result.profit < 0 ? 'Loss' : 'Profit'} · {PERIODS.find((p) => p.key === result.period)?.label}
            </p>
            <p style={{ margin: 0, fontSize: 32, fontWeight: 700, color: '#fff' }}>
              N${fmt(Math.abs(result.profit))}
            </p>
            <p style={{ margin: '8px 0 0', fontSize: 11, color: 'rgba(255,255,255,0.7)', lineHeight: 1.4 }}>
              Profit = sales − cost of goods − expenses − stock losses
            </p>
          </div>

          {/* breakdown */}
          <div style={cardStyle}>
            <h4 style={sectionHead}>How this was calculated</h4>
            <Row label="Sales (all sale totals)" value={`N$${fmt(result.salesTotal)}`} />
            {result.excludedSalesCount > 0 && (
              <>
                <Row
                  label={`Left out of profit (${result.excludedSalesCount} sale${result.excludedSalesCount === 1 ? '' : 's'} with no cost)`}
                  value={`N$${fmt(result.excludedSalesTotal)}`}
                  warn
                />
                <Row label="Sales counted for profit" value={`N$${fmt(result.includedSales)}`} />
              </>
            )}
            <Row
              label={`Cost of goods${result.estimatedItemCount > 0 ? ' (includes estimated)' : ''}`}
              value={`− N$${fmt(result.cogs)}`}
            />
            <Row label="Expenses (no Stock purchases)" value={`− N$${fmt(result.expenses)}`} />
            <Row label="Stock losses" value={`− N$${fmt(result.stockLosses)}`} />
            <Row label="Profit" value={`N$${fmt(result.profit)}`} strong />
          </div>

          {/* estimated cost note */}
          {result.estimatedItemCount > 0 && (
            <p style={noteStyle}>
              {result.estimatedItemCount} old item{result.estimatedItemCount === 1 ? '' : 's'} had no saved cost.
              The current cost price was used. Estimated cost: N${fmt(result.estimatedCogs)}.
            </p>
          )}

          {/* left out note */}
          {result.excludedSalesCount > 0 && (
            <p style={warnNoteStyle}>
              {result.excludedSalesCount} sale{result.excludedSalesCount === 1 ? '' : 's'} left out of profit
              because an item has no cost. A missing cost is never treated as 0.
            </p>
          )}

          {/* missing loss cost note */}
          {result.missingLossCostCount > 0 && (
            <p style={warnNoteStyle}>
              {result.missingLossCostCount} stock loss{result.missingLossCostCount === 1 ? '' : 'es'} left out
              because the cost is unknown.
            </p>
          )}

          {/* still owed */}
          <div style={{ ...cardStyle, marginTop: 12 }}>
            <h4 style={sectionHead}>Still owed from these sales</h4>
            <p style={{ margin: 0, fontSize: 24, fontWeight: 700, color: result.stillOwed > 0 ? '#dc2626' : '#16a34a' }}>
              N${fmt(result.stillOwed)}
            </p>
            <p style={{ margin: '4px 0 0', fontSize: 11, color: '#9ca3af' }}>
              Unpaid part of the sales in this period. Customer payments are not new sales.
            </p>
          </div>

          {/* best and worst products */}
          <div style={{ ...cardStyle, marginTop: 12 }}>
            <h4 style={sectionHead}>Best and worst earning products</h4>
            {!result.bestProduct ? (
              <p style={{ margin: 0, fontSize: 13, color: '#6b7280' }}>
                No product earnings to show for this period.
              </p>
            ) : (
              <>
                <ProductRow
                  label="Best"
                  product={result.bestProduct}
                  color="#166534"
                  bg="#f0fdf4"
                />
                <ProductRow
                  label="Worst"
                  product={result.worstProduct}
                  color={result.worstProduct.profit < 0 ? '#991b1b' : '#374151'}
                  bg={result.worstProduct.profit < 0 ? '#fef2f2' : '#f8fafc'}
                />
              </>
            )}
          </div>
        </>
      )}
    </div>
  )
}

function Row({ label, value, strong, warn }) {
  return (
    <div style={{
      display: 'flex', justifyContent: 'space-between', gap: 12,
      padding: '8px 0', borderBottom: '1px solid #f1f5f9',
    }}>
      <span style={{ fontSize: 13, color: warn ? '#92400e' : '#6b7280' }}>{label}</span>
      <span style={{
        fontSize: 13, textAlign: 'right',
        fontWeight: strong ? 700 : 600,
        color: warn ? '#92400e' : strong ? '#1a1a1a' : '#374151',
        whiteSpace: 'nowrap',
      }}>
        {value}
      </span>
    </div>
  )
}

function ProductRow({ label, product, color, bg }) {
  return (
    <div style={{
      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
      gap: 10, background: bg, borderRadius: 8, padding: '10px 12px', marginBottom: 8,
    }}>
      <div style={{ minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: '#6b7280',
                    textTransform: 'uppercase', letterSpacing: '.04em' }}>
          {label}
        </p>
        <p style={{ margin: '2px 0 0', fontSize: 14, fontWeight: 600, color: '#1a1a1a' }}>
          {product.name}
          {product.estimated && (
            <span style={{ marginLeft: 6, fontSize: 11, color: '#92400e', fontWeight: 400 }}>
              (estimated cost)
            </span>
          )}
        </p>
      </div>
      <span style={{ fontSize: 15, fontWeight: 700, color, whiteSpace: 'nowrap' }}>
        {product.profit < 0 ? '− ' : ''}N${fmt(Math.abs(product.profit))}
      </span>
    </div>
  )
}

// ── styles ────────────────────────────────────────────────────────────────────

const msgStyle = { padding: '24px 0', textAlign: 'center', color: '#6b7280' }
const profitCard = { borderRadius: 16, padding: '20px 18px', marginBottom: 16 }
const cardStyle = {
  background: '#ffffff', border: '1px solid #e5e7eb',
  borderRadius: 12, boxShadow: '0 1px 4px rgba(0,0,0,0.08)', padding: '12px 14px',
}
const sectionHead = {
  margin: '0 0 8px', fontSize: 11, fontWeight: 700, color: '#6b7280',
  textTransform: 'uppercase', letterSpacing: '.04em',
}
const noteStyle = {
  margin: '10px 0 0', fontSize: 12, color: '#92400e',
  background: '#fffbeb', border: '1px solid #fde68a',
  borderRadius: 8, padding: '8px 10px', lineHeight: 1.4,
}
const warnNoteStyle = {
  margin: '10px 0 0', fontSize: 12, color: '#991b1b',
  background: '#fef2f2', border: '1px solid #fecaca',
  borderRadius: 8, padding: '8px 10px', lineHeight: 1.4,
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
const periodBtn = (active) => ({
  flex: 1, minHeight: 44, borderRadius: 8, fontSize: 13, fontWeight: 600,
  cursor: 'pointer',
  border: active ? '2px solid #16a34a' : '1px solid #d1d5db',
  background: active ? '#f0fdf4' : '#fff',
  color: active ? '#166534' : '#374151',
  padding: '8px 10px',
})
