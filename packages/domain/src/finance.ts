import { ApiError, type FilterTuple, type FrappeClient } from '@monika/api-client'
import { metric, type Metric } from './dashboard'
import type { Period } from './owner'
import { saveDraft } from './transactions'

/**
 * Finance on ERPNext's own documents and reports (verified on 16.51.1 with India Compliance 16.10.1):
 *  - a sales invoice is mapped from a sales order or a delivery note (make_sales_invoice); GST rows come with it
 *  - a payment is a Payment Entry made by ERPNext's get_payment_entry for one invoice, then allocated; ERPNext
 *    updates the invoice's outstanding amount when the payment is submitted. The app never changes a balance itself.
 *  - receivables, payables and the trial balance are ERPNext's reports, run with the user's own permissions
 *  - GST figures are read from the general ledger (the GST accounts), never re-derived
 * No e-invoice, e-way bill or return is generated or filed from here.
 */

type Row = Record<string, unknown>
const s = (v: unknown) => (typeof v === 'string' ? v : '')
const n = (v: unknown) => (typeof v === 'number' ? v : Number(v) || 0)

// ------------------------------------------------------------------ invoices

/** A draft sales invoice from a submitted sales order or delivery note, by ERPNext's mapping. */
export async function salesInvoiceFrom(c: FrappeClient, from: 'Sales Order' | 'Delivery Note', source: string): Promise<string> {
  const method = from === 'Sales Order' ? 'erpnext.selling.doctype.sales_order.sales_order.make_sales_invoice' : 'erpnext.stock.doctype.delivery_note.delivery_note.make_sales_invoice'
  const mapped = await c.call<Row>(method, { source_name: source }, 'POST')
  if (!Array.isArray(mapped['items']) || !(mapped['items'] as unknown[]).length) throw new ApiError('validation', `Everything on ${source} is already invoiced.`)
  return s((await saveDraft(c, 'Sales Invoice', undefined, mapped))['name'])
}

// ------------------------------------------------------------------ payments

export interface PaymentDraft {
  doctype: 'Sales Invoice' | 'Purchase Invoice'
  invoice: string
  amount: number
  mode_of_payment: string
  reference_no?: string
  reference_date?: string
  posting_date?: string
}

/**
 * A draft Payment Entry against one invoice, for all or part of what is outstanding. ERPNext chooses the accounts
 * (party account, and the bank or cash account of the mode of payment); the invoice's balance changes only when the
 * payment is submitted.
 */
export async function paymentFor(c: FrappeClient, d: PaymentDraft): Promise<string> {
  if (!(d.amount > 0)) throw new ApiError('validation', 'Enter an amount above zero.')
  if (!d.mode_of_payment) throw new ApiError('validation', 'Choose how it was paid.')
  const pe = await c.call<Row>('erpnext.accounts.doctype.payment_entry.payment_entry.get_payment_entry', { dt: d.doctype, dn: d.invoice }, 'POST')
  const refs = Array.isArray(pe['references']) ? (pe['references'] as Row[]) : []
  const ref = refs.find((r) => r['reference_name'] === d.invoice)
  const outstanding = n(ref?.['outstanding_amount'])
  if (!ref || outstanding <= 0) throw new ApiError('validation', `${d.invoice} has nothing outstanding.`)
  if (d.amount > outstanding + 0.005) throw new ApiError('validation', `The amount is more than the ${outstanding.toFixed(2)} outstanding on ${d.invoice}.`)
  const company = s(pe['company'])
  // the mode's own account when it has one set up; otherwise ERPNext's default bank account stays (from get_payment_entry)
  const account = await c.call<{ account?: string }>('erpnext.accounts.doctype.sales_invoice.sales_invoice.get_bank_cash_account', { mode_of_payment: d.mode_of_payment, company }, 'POST').catch(() => undefined)
  const receive = s(pe['payment_type']) === 'Receive'
  const body: Row = {
    ...pe,
    mode_of_payment: d.mode_of_payment,
    ...(account?.account ? (receive ? { paid_to: account.account } : { paid_from: account.account }) : {}),
    paid_amount: d.amount,
    received_amount: d.amount,
    references: [{ ...ref, allocated_amount: d.amount }],
    ...(d.posting_date ? { posting_date: d.posting_date } : {}),
    ...(d.reference_no ? { reference_no: d.reference_no, reference_date: d.reference_date || d.posting_date || s(pe['posting_date']) } : {}),
  }
  return s((await saveDraft(c, 'Payment Entry', undefined, body))['name'])
}

export async function modesOfPayment(c: FrappeClient, signal?: AbortSignal): Promise<{ name: string; type: string }[]> {
  const rows = await c.list<Row>('Mode of Payment', { fields: ['name', 'type'], filters: [['enabled', '=', 1]], orderBy: 'name asc', pageLength: 50 }, signal)
  return rows.map((r) => ({ name: s(r['name']), type: s(r['type']) }))
}

// ------------------------------------------------------------------ finance overview

export interface FinanceOverview {
  invoiced: Metric<{ value: number; count: number; net: number; gst: number }> // sales invoices submitted in the period
  collected: Metric<{ value: number; count: number }> // customer payments submitted in the period
  receivable: Metric<{ outstanding: number; overdue: number; overdueCount: number; unpaidCount: number }>
  payable: Metric<{ outstanding: number; overdue: number; unpaidCount: number }>
  paidOut: Metric<{ value: number; count: number }> // supplier payments submitted in the period
  status: Metric<{ status: string; count: number; value: number }[]> // sales invoices by status
  ordersBooked: Metric<{ value: number; count: number }> // sales orders submitted in the period (not revenue)
  gst: Metric<{ account: string; amount: number }[]> // GST account movements in the period (credit − debit for output, debit − credit for input)
  attention: Metric<{ doctype: string; name: string; party: string; due: string; outstanding: number }[]> // oldest overdue invoices
}

const inPeriod = (field: string, p: Period): FilterTuple[] => [[field, '>=', p.from], [field, '<=', p.to]]

export async function loadFinanceOverview(c: FrappeClient, p: Period, today: string, signal?: AbortSignal): Promise<FinanceOverview> {
  const sum = async (doctype: string, field: string, filters: FilterTuple[], extra: Record<string, string> = {}) => {
    const rows = await c.list<Row>(doctype, { fields: [{ COUNT: 'name', as: 'n' }, { SUM: field, as: 'v' }, ...Object.entries(extra).map(([as, f]) => ({ SUM: f, as }))], filters, pageLength: 1 }, signal)
    return rows[0] ?? {}
  }
  const unpaid: FilterTuple[] = [['docstatus', '=', 1], ['outstanding_amount', '>', 0]]
  const [invoiced, collected, receivable, payable, paidOut, status, ordersBooked, gst, attention] = await Promise.all([
    metric(async () => {
      const r = await sum('Sales Invoice', 'base_grand_total', [['docstatus', '=', 1], ['is_return', '=', 0], ...inPeriod('posting_date', p)], { net: 'base_net_total', gst: 'base_total_taxes_and_charges' })
      return { value: n(r['v']), count: n(r['n']), net: n(r['net']), gst: n(r['gst']) }
    }),
    metric(async () => {
      const r = await sum('Payment Entry', 'base_received_amount', [['docstatus', '=', 1], ['payment_type', '=', 'Receive'], ['party_type', '=', 'Customer'], ...inPeriod('posting_date', p)])
      return { value: n(r['v']), count: n(r['n']) }
    }),
    metric(async () => {
      const [all, late] = await Promise.all([sum('Sales Invoice', 'outstanding_amount', unpaid), sum('Sales Invoice', 'outstanding_amount', [...unpaid, ['due_date', '<', today]])])
      return { outstanding: n(all['v']), unpaidCount: n(all['n']), overdue: n(late['v']), overdueCount: n(late['n']) }
    }),
    metric(async () => {
      const [all, late] = await Promise.all([sum('Purchase Invoice', 'outstanding_amount', unpaid), sum('Purchase Invoice', 'outstanding_amount', [...unpaid, ['due_date', '<', today]])])
      return { outstanding: n(all['v']), unpaidCount: n(all['n']), overdue: n(late['v']) }
    }),
    metric(async () => {
      const r = await sum('Payment Entry', 'base_paid_amount', [['docstatus', '=', 1], ['payment_type', '=', 'Pay'], ['party_type', '=', 'Supplier'], ...inPeriod('posting_date', p)])
      return { value: n(r['v']), count: n(r['n']) }
    }),
    metric(async () => {
      const rows = await c.list<Row>('Sales Invoice', { fields: ['status', { COUNT: 'name', as: 'n' }, { SUM: 'base_grand_total', as: 'v' }], filters: [['docstatus', '<', 2]], groupBy: 'status', pageLength: 20 }, signal)
      return rows.map((r) => ({ status: s(r['status']), count: n(r['n']), value: n(r['v']) })).sort((a, b) => b.count - a.count)
    }),
    metric(async () => {
      const r = await sum('Sales Order', 'base_grand_total', [['docstatus', '=', 1], ...inPeriod('transaction_date', p)])
      return { value: n(r['v']), count: n(r['n']) }
    }),
    metric(async () => {
      const rows = await c.list<Row>('GL Entry', { fields: ['account', { SUM: 'debit', as: 'd' }, { SUM: 'credit', as: 'c' }], filters: [['is_cancelled', '=', 0], ['account', 'like', '%Tax%GST%'], ...inPeriod('posting_date', p)], groupBy: 'account', pageLength: 50 }, signal)
      return rows.map((r) => {
        const account = s(r['account'])
        return { account, amount: account.startsWith('Input') ? n(r['d']) - n(r['c']) : n(r['c']) - n(r['d']) }
      })
    }),
    metric(async () => {
      const late: FilterTuple[] = [...unpaid, ['due_date', '<', today]]
      const [si, pi] = await Promise.all([
        c.list<Row>('Sales Invoice', { fields: ['name', 'customer', 'due_date', 'outstanding_amount'], filters: late, orderBy: 'due_date asc', pageLength: 6 }, signal),
        c.list<Row>('Purchase Invoice', { fields: ['name', 'supplier', 'due_date', 'outstanding_amount'], filters: late, orderBy: 'due_date asc', pageLength: 6 }, signal).catch(() => [] as Row[]),
      ])
      return [
        ...si.map((r) => ({ doctype: 'Sales Invoice', name: s(r['name']), party: s(r['customer']), due: s(r['due_date']), outstanding: n(r['outstanding_amount']) })),
        ...pi.map((r) => ({ doctype: 'Purchase Invoice', name: s(r['name']), party: s(r['supplier']), due: s(r['due_date']), outstanding: n(r['outstanding_amount']) })),
      ].sort((a, b) => a.due.localeCompare(b.due))
    }),
  ])
  return { invoiced, collected, receivable, payable, paidOut, status, ordersBooked, gst, attention }
}

// ------------------------------------------------------------------ ERPNext reports (read-only)

export interface ReportTable {
  columns: { field: string; label: string; type: string }[]
  rows: Row[]
}

/** Runs one of ERPNext's own reports with the signed-in user's permissions and returns its table as-is. */
export async function runReport(c: FrappeClient, report: string, filters: Record<string, unknown>): Promise<ReportTable> {
  const res = await c.call<{ columns: (Row | string)[]; result: (Row | unknown[])[] }>('frappe.desk.query_report.run', { report_name: report, filters }, 'POST')
  const columns = res.columns.map((col) => (typeof col === 'string' ? { field: col.split(':')[0]!, label: col.split(':')[0]!, type: col.split(':')[1] ?? 'Data' } : { field: s(col['fieldname']), label: s(col['label']), type: s(col['fieldtype']) || 'Data' }))
  const rows = res.result.filter((r): r is Row => !!r && typeof r === 'object' && !Array.isArray(r))
  return { columns, rows }
}

export async function companyDefaults(c: FrappeClient, signal?: AbortSignal): Promise<{ company: string; fiscalYear: { name: string; from: string; to: string } | null }> {
  const companies = await c.list<Row>('Company', { fields: ['name'], pageLength: 1 }, signal)
  const years = await c.list<Row>('Fiscal Year', { fields: ['name', 'year_start_date', 'year_end_date'], orderBy: 'year_start_date desc', pageLength: 1 }, signal).catch(() => [] as Row[])
  const y = years[0]
  return { company: s(companies[0]?.['name']), fiscalYear: y ? { name: s(y['name']), from: s(y['year_start_date']), to: s(y['year_end_date']) } : null }
}
