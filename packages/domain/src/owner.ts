import type { FilterTuple, FrappeClient } from '@monika/api-client'
import { metric, type Metric } from './dashboard'

/**
 * The owner's company-wide picture. Every section is its own real query against ERPNext/Frappe and fails on its
 * own, so a role that may not read accounts still sees what it may. Nothing here is estimated or invented.
 *
 * Definitions (stated on screen as well):
 *  - Invoiced sales: submitted Sales Invoices (credit notes included as negatives), posting date in the period,
 *    **excluding GST** (net total).
 *  - Order and quotation values: document grand total, **including GST**.
 *  - Receivables: submitted invoices with an outstanding amount, as of today. Overdue = due date before today.
 *  - Pipeline: open CRM deals at their expected value. Never added to sales.
 *  - Short stock: items whose projected quantity (on hand - reserved + incoming) is below zero.
 */
export interface Period {
  from: string // YYYY-MM-DD, inclusive
  to: string // YYYY-MM-DD, inclusive
  label: string
}

const pad = (v: number) => String(v).padStart(2, '0')
/** Local calendar date (not UTC), so an evening in India is still "today". */
export const localDay = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const addDays = (d: Date, days: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days)

export type PeriodKey = '7d' | '30d' | 'month' | 'quarter' | 'year'

export function periodFor(key: PeriodKey, now: Date = new Date()): Period {
  const to = localDay(now)
  switch (key) {
    case '7d': return { from: localDay(addDays(now, -6)), to, label: 'Last 7 days' }
    case '30d': return { from: localDay(addDays(now, -29)), to, label: 'Last 30 days' }
    case 'month': return { from: localDay(new Date(now.getFullYear(), now.getMonth(), 1)), to, label: 'This month' }
    case 'quarter': return { from: localDay(new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1)), to, label: 'This quarter' }
    case 'year': return { from: localDay(new Date(now.getFullYear(), 0, 1)), to, label: 'This year' }
  }
}

type Row = Record<string, unknown>
const num = (v: unknown): number => (typeof v === 'number' ? v : 0)
const str = (v: unknown, fallback = '—'): string => (typeof v === 'string' && v ? v : fallback)
const SUM = (field: string, as: string) => ({ SUM: field, as })
const COUNT = (as = 'n') => ({ COUNT: 'name', as })

export interface Count { status: string; count: number; value: number }

export interface OwnerDashboard {
  asOf: string
  period: Period
  sales: Metric<{ total: number; invoices: number; previousTotal: number; daily: { date: string; total: number }[] }>
  enquiries: Metric<{ total: number; byStatus: { status: string; count: number }[]; bySource: { source: string; count: number }[] }>
  pipeline: Metric<{ count: number; value: number; byStage: Count[] }>
  quotations: Metric<{ open: { count: number; value: number }; byStatus: Count[] }>
  orders: Metric<{ count: number; value: number; pendingValue: number; late: number; byStatus: Count[]; oldest: OrderRow[] }>
  deliveries: Metric<{ draftNotes: number; ordersAwaitingDelivery: number }>
  receivables: Metric<{ total: number; overdue: number; invoices: number; ageing: { label: string; amount: number }[]; topDebtors: { customer: string; outstanding: number }[]; truncated: boolean }>
  collected: Metric<{ total: number; payments: number }>
  payables: Metric<{ outstanding: number; purchaseOrders: { count: number; value: number }; toReceive: number }>
  inventory: Metric<{ skus: number; units: number; value: number; reserved: number; short: ShortItem[] }>
  recent: Metric<RecentChange[]>
  team: Metric<TeamRow[]>
}

export interface OrderRow { name: string; customer: string; value: number; delivered: number; due: string | null; status: string }
export interface ShortItem { item_code: string; onHand: number; reserved: number; projected: number }
export interface RecentChange { doctype: string; name: string; label: string; by: string; when: string }
export interface TeamRow { user: string; enquiries: number; deals: number; quotations: number; quotationValue: number }

const OPEN_ORDER_STATUSES = ['To Deliver and Bill', 'To Deliver']

export async function loadOwnerDashboard(c: FrappeClient, period: Period, now: Date = new Date(), signal?: AbortSignal): Promise<OwnerDashboard> {
  const today = localDay(now)
  const inPeriod = (field: string): FilterTuple[] => [[field, '>=', period.from], [field, '<=', period.to]]
  const days = Math.round((new Date(period.to).getTime() - new Date(period.from).getTime()) / 86_400_000) + 1
  const prevTo = localDay(addDays(new Date(period.from + 'T00:00:00'), -1))
  const prevFrom = localDay(addDays(new Date(period.from + 'T00:00:00'), -days))
  const list = <T = Row>(doctype: string, p: Parameters<FrappeClient['list']>[1]) => c.list<T>(doctype, p, signal)
  const open: FilterTuple[] = [['docstatus', '=', 1], ['outstanding_amount', '>', 0]]

  const sales = metric(async () => {
    const [daily, prev] = await Promise.all([
      list('Sales Invoice', { fields: ['posting_date', SUM('net_total', 'total'), COUNT()], filters: [['docstatus', '=', 1], ...inPeriod('posting_date')], groupBy: 'posting_date', orderBy: 'posting_date asc', pageLength: 400 }),
      list('Sales Invoice', { fields: [SUM('net_total', 'total')], filters: [['docstatus', '=', 1], ['posting_date', '>=', prevFrom], ['posting_date', '<=', prevTo]], pageLength: 1 }),
    ])
    return {
      total: daily.reduce((s, r) => s + num(r['total']), 0),
      invoices: daily.reduce((s, r) => s + num(r['n']), 0),
      previousTotal: num(prev[0]?.['total']),
      daily: daily.map((r) => ({ date: str(r['posting_date']), total: num(r['total']) })),
    }
  })

  const enquiries = metric(async () => {
    const [byStatus, bySource] = await Promise.all([
      list('CRM Lead', { fields: ['status', COUNT()], filters: inPeriod('creation'), groupBy: 'status', pageLength: 50 }),
      list('CRM Lead', { fields: ['source', COUNT()], filters: inPeriod('creation'), groupBy: 'source', pageLength: 50 }),
    ])
    return {
      total: byStatus.reduce((s, r) => s + num(r['n']), 0),
      byStatus: byStatus.map((r) => ({ status: str(r['status']), count: num(r['n']) })).sort((a, b) => b.count - a.count),
      bySource: bySource.map((r) => ({ source: str(r['source'], 'Not recorded'), count: num(r['n']) })).sort((a, b) => b.count - a.count),
    }
  })

  const pipeline = metric(async () => {
    const rows = await list('CRM Deal', { fields: ['status', SUM('deal_value', 'value'), COUNT()], filters: [['status', 'not in', ['Won', 'Lost']]], groupBy: 'status', pageLength: 50 })
    const byStage = rows.map((r) => ({ status: str(r['status']), count: num(r['n']), value: num(r['value']) }))
    return { count: byStage.reduce((s, r) => s + r.count, 0), value: byStage.reduce((s, r) => s + r.value, 0), byStage }
  })

  const quotations = metric(async () => {
    const rows = await list('Quotation', { fields: ['status', SUM('grand_total', 'value'), COUNT()], filters: [['docstatus', '<', 2], ...inPeriod('transaction_date')], groupBy: 'status', pageLength: 50 })
    const byStatus = rows.map((r) => ({ status: str(r['status']), count: num(r['n']), value: num(r['value']) }))
    const o = byStatus.find((r) => r.status === 'Open')
    return { open: { count: o?.count ?? 0, value: o?.value ?? 0 }, byStatus }
  })

  const orders = metric(async () => {
    const rows = await list('Sales Order', { fields: ['name', 'customer', 'grand_total', 'per_delivered', 'delivery_date', 'status'], filters: [['docstatus', '=', 1], ['status', 'in', OPEN_ORDER_STATUSES]], orderBy: 'delivery_date asc', pageLength: 500 })
    const byStatus = new Map<string, Count>()
    let pendingValue = 0
    let late = 0
    for (const r of rows) {
      if (typeof r['delivery_date'] === 'string' && r['delivery_date'] < today && num(r['per_delivered']) < 100) late += 1
      const status = str(r['status'])
      const cur = byStatus.get(status) ?? { status, count: 0, value: 0 }
      cur.count += 1
      cur.value += num(r['grand_total'])
      byStatus.set(status, cur)
      pendingValue += (num(r['grand_total']) * (100 - num(r['per_delivered']))) / 100
    }
    return {
      count: rows.length,
      value: rows.reduce((s, r) => s + num(r['grand_total']), 0),
      pendingValue,
      late,
      byStatus: [...byStatus.values()],
      oldest: rows.slice(0, 8).map((r) => ({ name: str(r['name']), customer: str(r['customer']), value: num(r['grand_total']), delivered: num(r['per_delivered']), due: typeof r['delivery_date'] === 'string' ? r['delivery_date'] : null, status: str(r['status']) })),
    }
  })

  const deliveries = metric(async () => {
    const [drafts, awaiting] = await Promise.all([
      c.count('Delivery Note', [['docstatus', '=', 0]], [], signal),
      c.count('Sales Order', [['docstatus', '=', 1], ['status', 'in', OPEN_ORDER_STATUSES], ['per_delivered', '<', 100]], [], signal),
    ])
    return { draftNotes: drafts, ordersAwaitingDelivery: awaiting }
  })

  const receivables = metric(async () => {
    const LIMIT = 1000
    const rows = await list('Sales Invoice', { fields: ['customer', 'due_date', 'outstanding_amount'], filters: open, pageLength: LIMIT })
    const buckets = [0, 0, 0, 0] // not yet due / 1-30 / 31-60 / over 60 days late
    const byCustomer = new Map<string, number>()
    let total = 0
    let overdue = 0
    const todayMs = new Date(today + 'T00:00:00').getTime()
    for (const r of rows) {
      const amount = num(r['outstanding_amount'])
      total += amount
      const customer = str(r['customer'])
      byCustomer.set(customer, (byCustomer.get(customer) ?? 0) + amount)
      const due = typeof r['due_date'] === 'string' ? new Date(r['due_date'] + 'T00:00:00').getTime() : todayMs
      const late = Math.floor((todayMs - due) / 86_400_000)
      if (late > 0) overdue += amount
      buckets[late <= 0 ? 0 : late <= 30 ? 1 : late <= 60 ? 2 : 3]! += amount
    }
    return {
      total,
      overdue,
      invoices: rows.length,
      ageing: [{ label: 'Not yet due', amount: buckets[0]! }, { label: '1–30 days late', amount: buckets[1]! }, { label: '31–60 days late', amount: buckets[2]! }, { label: 'Over 60 days late', amount: buckets[3]! }],
      topDebtors: [...byCustomer].map(([customer, outstanding]) => ({ customer, outstanding })).sort((a, b) => b.outstanding - a.outstanding).slice(0, 6),
      truncated: rows.length >= LIMIT,
    }
  })

  const collected = metric(async () => {
    const rows = await list('Payment Entry', { fields: [SUM('paid_amount', 'total'), COUNT()], filters: [['docstatus', '=', 1], ['payment_type', '=', 'Receive'], ...inPeriod('posting_date')], pageLength: 1 })
    return { total: num(rows[0]?.['total']), payments: num(rows[0]?.['n']) }
  })

  const payables = metric(async () => {
    const [inv, po, toReceive] = await Promise.all([
      list('Purchase Invoice', { fields: [SUM('outstanding_amount', 'total')], filters: [['docstatus', '=', 1], ['outstanding_amount', '>', 0]], pageLength: 1 }),
      list('Purchase Order', { fields: [SUM('grand_total', 'value'), COUNT()], filters: [['docstatus', '=', 1], ['status', 'in', ['To Receive and Bill', 'To Receive', 'To Bill']]], pageLength: 1 }),
      c.count('Purchase Order', [['docstatus', '=', 1], ['per_received', '<', 100], ['status', 'in', ['To Receive and Bill', 'To Receive']]], [], signal),
    ])
    return { outstanding: num(inv[0]?.['total']), purchaseOrders: { count: num(po[0]?.['n']), value: num(po[0]?.['value']) }, toReceive }
  })

  const inventory = metric(async () => {
    const [skus, totals, shortRows] = await Promise.all([
      c.count('Item', [['disabled', '=', 0], ['is_stock_item', '=', 1]], [], signal),
      list('Bin', { fields: [SUM('actual_qty', 'units'), SUM('stock_value', 'value'), SUM('reserved_qty', 'reserved')], pageLength: 1 }),
      list('Bin', { fields: ['item_code', SUM('actual_qty', 'onHand'), SUM('reserved_qty', 'reserved'), SUM('projected_qty', 'projected')], groupBy: 'item_code', pageLength: 500 }),
    ])
    return {
      skus,
      units: num(totals[0]?.['units']),
      value: num(totals[0]?.['value']),
      reserved: num(totals[0]?.['reserved']),
      short: shortRows
        .map((r) => ({ item_code: str(r['item_code']), onHand: num(r['onHand']), reserved: num(r['reserved']), projected: num(r['projected']) }))
        .filter((r) => r.projected < 0)
        .sort((a, b) => a.projected - b.projected)
        .slice(0, 8),
    }
  })

  // The audit log needs administrator rights, so recent activity is read from the business records themselves:
  // the latest changes to each kind of document, with who changed it and when. It is not a complete event history.
  const recent = metric(async () => {
    const kinds: { doctype: string; fields: string[]; label: (r: Row) => string }[] = [
      { doctype: 'CRM Lead', fields: ['name', 'lead_name', 'status', 'modified', 'modified_by'], label: (r) => `Enquiry ${str(r['lead_name'], str(r['name']))} — ${str(r['status'])}` },
      { doctype: 'Quotation', fields: ['name', 'party_name', 'status', 'modified', 'modified_by'], label: (r) => `Quotation ${str(r['name'])} for ${str(r['party_name'])} — ${str(r['status'])}` },
      { doctype: 'Sales Order', fields: ['name', 'customer', 'status', 'modified', 'modified_by'], label: (r) => `Sales order ${str(r['name'])} for ${str(r['customer'])} — ${str(r['status'])}` },
      { doctype: 'Delivery Note', fields: ['name', 'customer', 'status', 'modified', 'modified_by'], label: (r) => `Delivery note ${str(r['name'])} for ${str(r['customer'])} — ${str(r['status'])}` },
      { doctype: 'Sales Invoice', fields: ['name', 'customer', 'status', 'modified', 'modified_by'], label: (r) => `Invoice ${str(r['name'])} for ${str(r['customer'])} — ${str(r['status'])}` },
      { doctype: 'Payment Entry', fields: ['name', 'party', 'status', 'modified', 'modified_by'], label: (r) => `Payment ${str(r['name'])} from ${str(r['party'])} — ${str(r['status'])}` },
      { doctype: 'Purchase Order', fields: ['name', 'supplier', 'status', 'modified', 'modified_by'], label: (r) => `Purchase order ${str(r['name'])} to ${str(r['supplier'])} — ${str(r['status'])}` },
    ]
    const settled = await Promise.allSettled(kinds.map((k) => list(k.doctype, { fields: k.fields, orderBy: 'modified desc', pageLength: 3 })))
    const out: RecentChange[] = []
    let anyOk = false
    let firstError: unknown
    settled.forEach((s, i) => {
      if (s.status === 'rejected') {
        firstError ??= s.reason
        return
      }
      anyOk = true
      for (const r of s.value) out.push({ doctype: kinds[i]!.doctype, name: str(r['name']), label: kinds[i]!.label(r), by: str(r['modified_by']), when: str(r['modified']) })
    })
    if (!anyOk && firstError) throw firstError
    return out.sort((a, b) => b.when.localeCompare(a.when)).slice(0, 12)
  })

  const team = metric(async () => {
    const [leads, deals, quotes] = await Promise.all([
      list('CRM Lead', { fields: ['lead_owner', COUNT()], filters: inPeriod('creation'), groupBy: 'lead_owner', pageLength: 100 }),
      list('CRM Deal', { fields: ['deal_owner', COUNT()], filters: [['status', 'not in', ['Won', 'Lost']]], groupBy: 'deal_owner', pageLength: 100 }),
      list('Quotation', { fields: ['owner', COUNT(), SUM('grand_total', 'value')], filters: [['docstatus', '<', 2], ...inPeriod('transaction_date')], groupBy: 'owner', pageLength: 100 }),
    ])
    const rows = new Map<string, TeamRow>()
    const row = (user: string): TeamRow => rows.get(user) ?? (rows.set(user, { user, enquiries: 0, deals: 0, quotations: 0, quotationValue: 0 }), rows.get(user)!)
    for (const r of leads) row(str(r['lead_owner'], 'Unassigned')).enquiries += num(r['n'])
    for (const r of deals) row(str(r['deal_owner'], 'Unassigned')).deals += num(r['n'])
    for (const r of quotes) {
      const t = row(str(r['owner']))
      t.quotations += num(r['n'])
      t.quotationValue += num(r['value'])
    }
    return [...rows.values()].sort((a, b) => b.quotationValue + b.deals - (a.quotationValue + a.deals))
  })

  const [s, e, p, q, o, d, r, co, pa, i, re, t] = await Promise.all([sales, enquiries, pipeline, quotations, orders, deliveries, receivables, collected, payables, inventory, recent, team])
  return { asOf: today, period, sales: s, enquiries: e, pipeline: p, quotations: q, orders: o, deliveries: d, receivables: r, collected: co, payables: pa, inventory: i, recent: re, team: t }
}

/** Rupees with Indian digit grouping (12,34,567), without depending on the platform's Intl support. */
export function inr(v: number): string {
  const sign = v < 0 ? '-' : ''
  const [int = '0', frac] = Math.abs(v).toFixed(2).split('.')
  const last3 = int.slice(-3)
  const rest = int.slice(0, -3)
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3
  return `${sign}₹${grouped}${frac && frac !== '00' ? `.${frac}` : ''}`
}

/** Compact form for tiles: ₹1.45 L, ₹5.1 Cr. */
export function inrCompact(v: number): string {
  const a = Math.abs(v)
  const sign = v < 0 ? '-' : ''
  if (a >= 1e7) return `${sign}₹${(a / 1e7).toFixed(2).replace(/\.?0+$/, '')} Cr`
  if (a >= 1e5) return `${sign}₹${(a / 1e5).toFixed(2).replace(/\.?0+$/, '')} L`
  return inr(v)
}
