//cash count part: totals for today in Africa/Windhoek
//this file only reads data for the form and saves one cash count
import { supabase } from './supabase'
import { getPeriodRange } from './moneyCheck'

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100
}

//load today's cash inputs: paid on sales, customer payments, cash expenses part
export async function loadCashCountData(userId) {
  if (!userId) throw new Error('Please sign in again.')

  const { startDate, startISO } = getPeriodRange('today')

  //paid on today's sales part
  const { data: sales, error: salesErr } = await supabase
    .from('transactions')
    .select('paid')
    .eq('user_id', userId)
    .eq('type', 'sale')
    .gte('created_at', startISO)
  if (salesErr) throw salesErr

  //today's customer payments part
  const { data: payments, error: payErr } = await supabase
    .from('transactions')
    .select('total')
    .eq('user_id', userId)
    .eq('type', 'payment')
    .gte('created_at', startISO)
  if (payErr) throw payErr

  //today's expenses paid with Cash, including stock purchases part
  const { data: expenses, error: expErr } = await supabase
    .from('expenses')
    .select('amount')
    .eq('user_id', userId)
    .eq('expense_date', startDate)
    .eq('method', 'Cash')
  if (expErr) throw expErr

  return {
    date: startDate,
    salesPaid: round2((sales ?? []).reduce((sum, t) => sum + Number(t.paid ?? 0), 0)),
    customerPayments: round2((payments ?? []).reduce((sum, t) => sum + Number(t.total ?? 0), 0)),
    cashExpenses: round2((expenses ?? []).reduce((sum, e) => sum + Number(e.amount ?? 0), 0)),
  }
}

//cash count part: expected cash in the drawer
export function calcExpectedCash({ openingCash, salesPaid, customerPayments, cardMobile, cashExpenses }) {
  return round2(
    Number(openingCash || 0) +
    Number(salesPaid || 0) +
    Number(customerPayments || 0) -
    Number(cardMobile || 0) -
    Number(cashExpenses || 0)
  )
}

//cash count part: compare counted cash with expected cash
export function cashCountStatus(counted, expected) {
  const diff = round2(Number(counted || 0) - Number(expected || 0))
  if (Math.abs(diff) < 0.005) return { kind: 'balanced', amount: 0 }
  if (diff < 0) return { kind: 'short', amount: Math.abs(diff) }
  return { kind: 'over', amount: diff }
}

//cash count part: save the count to cash_counts
export async function saveCashCount(userId, { counted, expected }) {
  if (!userId) throw new Error('Please sign in again.')
  const { error } = await supabase
    .from('cash_counts')
    .insert({
      user_id: userId,
      counted: round2(counted),
      expected: round2(expected),
    })
  if (error) throw error
  return { ok: true }
}
