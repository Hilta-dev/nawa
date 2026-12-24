/**
 * receipt.js  Shared receipt builder helpers.
 *
 * No React, no side effects. Pure functions that return strings and URL objects.
 */
import { normalisePhone, isValidPhone } from './phone.js'

/**
 * pluralUnit(qty, unit)
 *
 * Returns the correct singular or plural form of a unit.
 * kg, g, ml, and dozen never change.
 * loaf becomes loaves, box becomes boxes.
 * Everything else: add s when plural, drop trailing s when singular.
 */
export function pluralUnit(qty, unit) {
  if (!unit) return ''
  const u = unit.trim()
  const plural = Number(qty) !== 1
  const lower = u.toLowerCase()
  const INVARIANT = ['kg', 'g', 'ml', 'dozen']
  if (INVARIANT.includes(lower)) return u
  if (plural) {
    if (lower === 'loaf')  return 'loaves'
    if (lower === 'box')   return 'boxes'
    if (lower.endsWith('s')) return u
    return u + 's'
  } else {
    if (lower === 'loaves') return 'loaf'
    if (lower === 'boxes')  return 'box'
    if (lower.endsWith('s')) return u.slice(0, -1)
    return u
  }
}

function fmtAmt(n) {
  return Number(n).toLocaleString('en-NA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function fmtDate(isoString) {
  return new Date(isoString).toLocaleDateString('en-NA', {
    year: 'numeric', month: 'short', day: 'numeric',
  })
}

/**
 * buildSaleReceiptText({ shopName, date, customerName, items, total, paid, cashGiven, balance })
 *
 * items = [{ qty, unit, product, unit_price }]
 * cashGiven = cash the customer handed over (may be more than the total).
 *             When missing, the paid amount is used.
 * balance = customer's current balance AFTER this sale was saved.
 */
export function buildSaleReceiptText({ shopName, date, customerName, items, total, paid, cashGiven, balance }) {
  const shop = shopName?.trim() || 'Nawa'
  const lines = [
    `Receipt from ${shop}`,
    `Date: ${fmtDate(date)}`,
    `Customer: ${customerName}`,
    'Items:',
  ]
  for (const it of items ?? []) {
    if (typeof it === 'string') {
      lines.push(`  ${it}`)
    } else {
      const qty  = Number(it.qty ?? 0)
      const unit = it.unit
        ? ` ${qty <= 1
            ? (it.unit.endsWith('s') ? it.unit.slice(0, -1) : it.unit)
            : (!it.unit.endsWith('s') ? it.unit + 's' : it.unit)}`
        : ''
      const unitPrice = it.unit_price != null ? Number(it.unit_price) : null
      if (unitPrice != null && !isNaN(unitPrice)) {
        const linePrice = Math.round(qty * unitPrice * 100) / 100
        lines.push(`  ${qty}${unit} ${it.product_name ?? it.product ?? 'item'} @ N$${fmtAmt(unitPrice)} = N$${fmtAmt(linePrice)}`)
      } else {
        lines.push(`  ${qty}${unit} ${it.product_name ?? it.product ?? 'item'}`)
      }
    }
  }
  const totalNum = Number(total ?? 0)
  const cashNum  = Number(cashGiven != null ? cashGiven : (paid ?? 0))
  const changeNum = Math.round(Math.max(0, cashNum - totalNum) * 100) / 100
  lines.push(`Total: N$${fmtAmt(totalNum)}`)
  lines.push(`Cash given: N$${fmtAmt(cashNum)}`)
  lines.push(`Change: N$${fmtAmt(changeNum)}`)
  lines.push(`Balance owed: N$${fmtAmt(balance)}`)
  lines.push('Thank you!')
  return lines.join('\n')
}

/**
 * buildPaymentReceiptText({ shopName, date, customerName, amount, balance })
 *
 * balance = customer's current balance AFTER this payment was saved.
 */
export function buildPaymentReceiptText({ shopName, date, customerName, amount, balance }) {
  const shop = shopName?.trim() || 'Nawa'
  const balanceLine = Number(balance) <= 0
    ? 'Fully paid. Thank you!'
    : `Balance owed: N$${fmtAmt(balance)}`
  return [
    `Receipt from ${shop}`,
    `Date: ${fmtDate(date)}`,
    `Customer: ${customerName}`,
    `Payment received: N$${fmtAmt(amount)}`,
    balanceLine,
    'Thank you!',
  ].join('\n')
}

/**
 * buildReceiptUrls(phone, receiptText)
 *
 * Returns { wa, sms } href strings using the normalised phone number,
 * or null if the phone is not valid.
 */
export function buildReceiptUrls(phone, receiptText) {
  if (!phone) return null
  const kind = isValidPhone(phone)
  if (kind === 'empty' || kind === 'invalid') return null
  const norm = normalisePhone(phone)
  if (!norm) return null
  const waNumber = norm.startsWith('+') ? norm.slice(1) : norm
  const encoded  = encodeURIComponent(receiptText)
  return {
    wa:  `https://wa.me/${waNumber}?text=${encoded}`,
    sms: `sms:${norm}?body=${encoded}`,
  }
}
