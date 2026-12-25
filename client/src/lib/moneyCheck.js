//money check part: calculate profit in code, never with AI
//this file only reads data; it never creates or changes a record
import { supabase } from './supabase'

const TZ = 'Africa/Windhoek'

//money part: format N$ with 2 decimals
function fmtMoney(n) {
  return `N$${Number(n).toLocaleString('en-NA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100
}

function pad2(n) {
  return String(n).padStart(2, '0')
}

//date part: get the date parts in Windhoek time zone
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

//week part: Monday starts the week
function weekStart(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  const day = dt.getUTCDay() // 0 = Sunday
  const back = day === 0 ? 6 : day - 1
  return addDays(dateStr, -back)
}

//period part: today / this week / this month in Africa/Windhoek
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

//period text part
export function periodLabel(period) {
  if (period === 'week') return 'this week'
  if (period === 'month') return 'this month'
  return 'today'
}

//cost helper part: read a cost value, return null when it is missing
function readCost(value) {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  if (isNaN(n)) return null
  return n
}

//money check part: load all records for a period and calculate profit
export async function getMoneyCheck(userId, period = 'today') {
  if (!userId) throw new Error('Please sign in again.')

  const range = getPeriodRange(period)
  const label = periodLabel(range.period)

  //sales in the period with their items part (customer payments are not sales)
  const { data: sales, error: salesErr } = await supabase
    .from('transactions')
    .select('id, total, paid, transaction_items(product_id, product_name, qty, unit_price, unit_cost)')
    .eq('user_id', userId)
    .eq('type', 'sale')
    .gte('created_at', range.startISO)
  if (salesErr) throw salesErr

  //current product cost price for old items without unit_cost part
  const { data: products, error: productsErr } = await supabase
    .from('products')
    .select('id, name, price, cost_price')
    .eq('user_id', userId)
  if (productsErr) throw productsErr

  const productsById = new Map((products ?? []).map((p) => [p.id, p]))

  //expenses in the period, but not Stock purchases part
  const { data: expensesData, error: expensesErr } = await supabase
    .from('expenses')
    .select('amount')
    .eq('user_id', userId)
    .gte('expense_date', range.startDate)
    .neq('category', 'Stock purchases')
  if (expensesErr) throw expensesErr

  //stock losses in the period part
  const { data: lossesData, error: lossesErr } = await supabase
    .from('stock_losses')
    .select('id, product_id, product_name, qty, unit_cost, reason, created_at')
    .eq('user_id', userId)
    .gte('created_at', range.startISO)
  if (lossesErr) throw lossesErr

  let salesTotal        = 0
  let stillOwed         = 0
  let includedSales     = 0
  let includedSalesCount = 0
  let excludedSalesCount = 0
  let excludedSalesTotal = 0
  let cogs              = 0
  let estimatedCogs     = 0
  let estimatedItemCount = 0
  const productMap      = new Map()

  for (const sale of sales ?? []) {
    const saleTotal = Number(sale.total ?? 0)
    const salePaid  = Number(sale.paid ?? 0)
    salesTotal += saleTotal
    stillOwed  += Math.max(0, saleTotal - salePaid)

    const items = sale.transaction_items ?? []
    let saleHasAllCosts = items.length > 0
    const saleItems = []

    //check the cost of every item before adding this sale to profit part
    for (const it of items) {
      const qty = Number(it.qty ?? 0)
      let cost = readCost(it.unit_cost)
      let estimated = false

      //old item without unit_cost: use the current product cost_price and mark estimated
      if (cost === null) {
        const prod = it.product_id ? productsById.get(it.product_id) : null
        const currentCost = readCost(prod?.cost_price)
        if (currentCost === null) {
          saleHasAllCosts = false
          break
        }
        cost = currentCost
        estimated = true
      }

      if (qty <= 0) continue
      saleItems.push({ it, qty, cost, estimated })
    }

    //one item with no cost: leave the whole sale out of profit
    if (!saleHasAllCosts) {
      excludedSalesCount += 1
      excludedSalesTotal += saleTotal
      continue
    }

    includedSales += saleTotal
    includedSalesCount += 1

    for (const { it, qty, cost, estimated } of saleItems) {
      const itemCost = round2(qty * cost)
      cogs += itemCost
      if (estimated) {
        estimatedCogs += itemCost
        estimatedItemCount += 1
      }

      //best and worst product part: use the item selling price and its cost
      const unitPrice = readCost(it.unit_price)
      if (unitPrice === null) continue

      const prod = it.product_id ? productsById.get(it.product_id) : null
      const name = (it.product_name || prod?.name || 'item').trim()
      const key = it.product_id ? `id:${it.product_id}` : `name:${name.toLowerCase()}`
      const itemProfit = round2(qty * unitPrice - itemCost)
      const prev = productMap.get(key)
      if (prev) {
        prev.profit = round2(prev.profit + itemProfit)
        prev.estimated = prev.estimated || estimated
      } else {
        productMap.set(key, { name, profit: itemProfit, estimated })
      }
    }
  }

  //expenses part: Stock purchases is already excluded in the query
  const expenses = round2((expensesData ?? []).reduce((sum, e) => sum + Number(e.amount ?? 0), 0))

  //stock losses part: qty x unit_cost, never treat a missing cost as 0
  let stockLosses = 0
  let missingLossCostCount = 0
  for (const loss of lossesData ?? []) {
    const unitCost = readCost(loss.unit_cost)
    const qty = Number(loss.qty ?? 0)
    if (unitCost === null) {
      missingLossCostCount += 1
      continue
    }
    stockLosses += qty * unitCost
  }

  salesTotal     = round2(salesTotal)
  stillOwed      = round2(stillOwed)
  includedSales  = round2(includedSales)
  excludedSalesTotal = round2(excludedSalesTotal)
  cogs           = round2(cogs)
  estimatedCogs  = round2(estimatedCogs)
  stockLosses    = round2(stockLosses)

  //profit = sales counted - cost of goods - expenses - stock losses
  const profit = round2(includedSales - cogs - expenses - stockLosses)

  //best and worst earning products part
  const productList = Array.from(productMap.values())
    .sort((a, b) => b.profit - a.profit)
  const bestProduct  = productList[0] ?? null
  const worstProduct = productList.length > 0 ? productList[productList.length - 1] : null

  return {
    period: range.period,
    label,
    startDate: range.startDate,
    salesTotal,
    salesCount: (sales ?? []).length,
    includedSales,
    includedSalesCount,
    excludedSalesCount,
    excludedSalesTotal,
    cogs,
    estimatedCogs,
    estimatedItemCount,
    expenses,
    stockLosses,
    missingLossCostCount,
    profit,
    stillOwed,
    bestProduct,
    worstProduct,
  }
}

//ask part: answer "Did I make a profit today?" with the same code
export function formatProfitAnswer(m, period) {
  const label = periodLabel(period)
  let verdict
  if (m.profit > 0) {
    verdict = `Yes, you made a profit of ${fmtMoney(m.profit)} ${label}.`
  } else if (m.profit < 0) {
    verdict = `No, you made a loss of ${fmtMoney(Math.abs(m.profit))} ${label}.`
  } else {
    verdict = `You broke even ${label}. The profit is N$0.00.`
  }
  let detail = `Sales ${fmtMoney(m.includedSales)}, cost of goods ${fmtMoney(m.cogs)}`
  if (m.estimatedItemCount > 0) {
    detail += ` (estimated ${fmtMoney(m.estimatedCogs)} for old items)`
  }
  detail += `, expenses ${fmtMoney(m.expenses)}, stock losses ${fmtMoney(m.stockLosses)}.`
  let extra = ''
  if (m.excludedSalesCount > 0) {
    extra += ` ${m.excludedSalesCount} sale${m.excludedSalesCount === 1 ? '' : 's'} left out because an item has no cost.`
  }
  if (m.missingLossCostCount > 0) {
    extra += ` ${m.missingLossCostCount} stock loss${m.missingLossCostCount === 1 ? '' : 'es'} left out because the cost is unknown.`
  }
  return `${verdict} ${detail}${extra}`
}
