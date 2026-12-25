//ask part: answer questions from the logged-in user's own data
//this file only reads data; it never creates or changes a record
import { supabase } from './supabase'

const TZ = 'Africa/Windhoek'

//format money in N$ part
function fmtMoney(n) {
  return `N$${Number(n).toLocaleString('en-NA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

//format quantity without trailing .00 part
function fmtQty(n) {
  return Number(n).toLocaleString('en-NA', { maximumFractionDigits: 2 })
}

function pad2(n) {
  return String(n).padStart(2, '0')
}

//get the date parts in Windhoek time zone part
function windhoekDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date)
  const get = (type) => parts.find((p) => p.type === type)?.value
  return { year: Number(get('year')), month: Number(get('month')), day: Number(get('day')) }
}

function dateString({ year, month, day }) {
  return `${year}-${pad2(month)}-${pad2(day)}`
}

function addDays(dateStr, delta) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  dt.setUTCDate(dt.getUTCDate() + delta)
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`
}

//Monday starts the week part
function weekStart(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  const day = dt.getUTCDay() // 0 = Sunday
  const back = day === 0 ? 6 : day - 1
  return addDays(dateStr, -back)
}

//today / this week / this month in Africa/Windhoek part
export function getPeriodRange(period) {
  const today = dateString(windhoekDateParts())
  const p = period === 'week' || period === 'month' ? period : 'today'
  let startDate = today
  if (p === 'week') startDate = weekStart(today)
  if (p === 'month') startDate = `${today.slice(0, 7)}-01`
  //Windhoek is UTC+2 all year, so the day starts at +02:00
  const startISO = `${startDate}T00:00:00+02:00`
  return { period: p, startDate, startISO }
}

function periodLabel(period) {
  if (period === 'week') return 'this week'
  if (period === 'month') return 'this month'
  return 'today'
}

//customer name matching part (unknown and similar names)
function normName(s) {
  return (s ?? '').toLowerCase().replace(/['’]s\b/g, '').trim()
}

function editDistance(a, b) {
  const m = a.length, n = b.length
  const dp = Array.from({ length: m + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
  )
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = a[i - 1] === b[j - 1]
        ? dp[i - 1][j - 1]
        : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1])
    }
  }
  return dp[m][n]
}

function findCustomerMatches(parsedName, customers) {
  const norm = normName(parsedName)
  if (!norm) return []
  const exact = customers.filter((c) => normName(c.name) === norm)
  if (exact.length) return exact
  const threshold = norm.length <= 5 ? 1 : 2
  return customers.filter((c) => {
    const cn = normName(c.name)
    if (!cn) return false
    if (cn.includes(norm) || norm.includes(cn)) return true
    return editDistance(cn, norm) <= threshold
  })
}

//main function part: action comes from the AI ask_question action
export async function answerQuestion(action, userId) {
  const type = action?.question_type
  const customerName = action?.customer ?? ''
  const period = action?.period ?? 'today'

  try {
    if (!userId) return 'Please sign in again to ask a question.'

    //who owes me the most? part
    if (type === 'top_debtor') {
      const { data, error } = await supabase
        .from('customers')
        .select('name, balance_owed')
        .eq('user_id', userId)
        .gt('balance_owed', 0)
        .order('balance_owed', { ascending: false })
        .limit(1)
      if (error) throw error
      const top = data?.[0]
      if (!top) return 'You are not owed anything right now.'
      return `${top.name} owes you the most: ${fmtMoney(top.balance_owed)}.`
    }

    //how much am I owed in total? part
    if (type === 'total_owed') {
      const { data, error } = await supabase
        .from('customers')
        .select('balance_owed')
        .eq('user_id', userId)
      if (error) throw error
      const total = (data ?? []).reduce((sum, r) => sum + Math.max(0, Number(r.balance_owed ?? 0)), 0)
      if (total <= 0) return 'You are not owed anything right now.'
      return `You are owed ${fmtMoney(total)} in total.`
    }

    //how much does [customer] owe me? part
    if (type === 'customer_owed') {
      if (!customerName.trim()) {
        return 'Which customer do you mean? Please include the customer name.'
      }
      const { data, error } = await supabase
        .from('customers')
        .select('name, balance_owed')
        .eq('user_id', userId)
      if (error) throw error
      const matches = findCustomerMatches(customerName, data ?? [])
      if (matches.length === 0) {
        return `I could not find a customer called "${customerName}".`
      }
      if (matches.length > 1) {
        const names = matches.slice(0, 3).map((c) => c.name).join(', ')
        return `I found more than one customer with a similar name: ${names}. Please say the full name.`
      }
      const customer = matches[0]
      const balance = Number(customer.balance_owed ?? 0)
      if (balance <= 0) return `${customer.name} does not owe you anything.`
      return `${customer.name} owes you ${fmtMoney(balance)}.`
    }

    //how much did I sell today / this week? part
    if (type === 'sales_total') {
      const range = getPeriodRange(period)
      const { data, error } = await supabase
        .from('transactions')
        .select('total')
        .eq('user_id', userId)
        .eq('type', 'sale')
        .gte('created_at', range.startISO)
      if (error) throw error
      const label = periodLabel(range.period)
      if (!data || data.length === 0) return `You made no sales ${label}.`
      const total = data.reduce((sum, r) => sum + Number(r.total ?? 0), 0)
      return `You sold ${fmtMoney(total)} ${label}.`
    }

    //what did I sell today? part
    if (type === 'sales_items') {
      const range = getPeriodRange(period)
      const label = periodLabel(range.period)
      const { data: txns, error } = await supabase
        .from('transactions')
        .select('id')
        .eq('user_id', userId)
        .eq('type', 'sale')
        .gte('created_at', range.startISO)
      if (error) throw error
      if (!txns || txns.length === 0) return `You made no sales ${label}.`

      const ids = txns.map((t) => t.id)
      const { data: items, error: itemsErr } = await supabase
        .from('transaction_items')
        .select('product_name, qty, unit')
        .in('transaction_id', ids)
      if (itemsErr) throw itemsErr
      if (!items || items.length === 0) {
        return `You recorded sales ${label}, but no item details were saved.`
      }

      //add up the quantities per product part
      const totals = new Map()
      for (const it of items) {
        const name = (it.product_name || 'item').trim()
        const unit = (it.unit || '').trim()
        const key = `${name.toLowerCase()}|${unit.toLowerCase()}`
        const prev = totals.get(key)
        if (prev) prev.qty += Number(it.qty ?? 0)
        else totals.set(key, { name, unit, qty: Number(it.qty ?? 0) })
      }
      const list = []
      for (const it of totals.values()) {
        const unitPart = it.unit ? `${it.unit} ` : ''
        list.push(`${fmtQty(it.qty)} ${unitPart}${it.name}`)
      }
      const cap = label.charAt(0).toUpperCase() + label.slice(1)
      return `${cap} you sold: ${list.join(', ')}.`
    }

    //what did I spend today / this month? part
    if (type === 'expenses_total') {
      const range = getPeriodRange(period)
      const label = periodLabel(range.period)
      const { data, error } = await supabase
        .from('expenses')
        .select('amount')
        .eq('user_id', userId)
        .gte('expense_date', range.startDate)
      if (error) throw error
      if (!data || data.length === 0) return `You recorded no expenses ${label}.`
      const total = data.reduce((sum, r) => sum + Number(r.amount ?? 0), 0)
      return `You spent ${fmtMoney(total)} ${label}.`
    }

    //what is low on stock? part
    if (type === 'low_stock') {
      const { data, error } = await supabase
        .from('products')
        .select('name, unit, stock_qty, low_stock_level')
        .eq('user_id', userId)
      if (error) throw error
      if (!data || data.length === 0) return 'You have no products in your stock list yet.'
      const low = data.filter((p) => {
        const qty = Number(p.stock_qty ?? 0)
        const level = Number(p.low_stock_level ?? 0)
        return qty <= 0 || qty <= level
      })
      if (low.length === 0) return 'Nothing is low on stock right now.'
      const shown = low.slice(0, 5).map((p) => {
        const qty = Number(p.stock_qty ?? 0)
        const unit = p.unit ? ` ${p.unit}` : ''
        return `${p.name} (${fmtQty(qty)}${unit})`
      })
      const more = low.length > 5 ? ` and ${low.length - 5} more` : ''
      return `Low on stock: ${shown.join(', ')}${more}.`
    }

    //unsupported question part
    return 'I cannot answer that yet. Ask me who owes you the most, how much you are owed, how much you sold, what you spent, or what is low on stock.'
  } catch (err) {
    console.error('[ask] could not read data:', err?.message || err)
    return 'I could not read your data just now. Please try again.'
  }
}
