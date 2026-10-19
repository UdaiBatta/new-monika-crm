import { ApiError, type FilterTuple, type FrappeClient } from '@monika/api-client'
import { metric, type Metric } from './dashboard'

/**
 * Warehouse work on ERPNext v16's own stock documents (verified on 16.51.1):
 *  - receiving = a Purchase Receipt made from the purchase order with ERPNext's mapping
 *    (make_purchase_receipt); dispatch = a Delivery Note made from the sales order (make_delivery_note)
 *  - serial numbers are given per line (use_serial_batch_fields + serial_no); ERPNext creates the
 *    serial-and-batch bundles, the Serial No records and the stock ledger entries when the document is submitted
 *  - every serial-tracked line must carry exactly as many serial numbers as units (universal traceability)
 * Documents are created as drafts first; submitting is a separate, confirmed step. Concurrent dispatch of the same
 * units is still subject to ISSUE-001 (ERPNext returns a deadlock error to the losing request).
 */

type Row = Record<string, unknown>
const s = (v: unknown) => (typeof v === 'string' ? v : '')
const n = (v: unknown) => (typeof v === 'number' ? v : 0)

// ------------------------------------------------------------------ overview

export interface InventoryOverview {
  stock: Metric<{ items: number; units: number; value: number; short: { item_code: string; projected: number; onHand: number; reserved: number }[] }>
  toReceive: Metric<{ name: string; supplier: string; expected: string; received: number; total: number }[]>
  toDispatch: Metric<DispatchRow[]>
  drafts: Metric<{ receipts: number; deliveries: number }>
  serials: Metric<{ status: string; count: number }[]>
  movements: Metric<{ name: string; date: string; item_code: string; warehouse: string; qty: number; voucher_type: string; voucher_no: string }[]>
}

export interface DispatchRow {
  name: string
  customer: string
  due: string
  delivered: number
  total: number
  /** Enough units are physically in the order's warehouses for every remaining line, after serving earlier-promised orders first. */
  ready: boolean
  short: string[]
}

/**
 * Which orders could ship now. Stock is handed out to open orders in promised-date order (earliest first), per item
 * and warehouse, so two orders are never both counted as ready on the same units. This is a planning view:
 * nothing is allocated or reserved by it.
 */
export function readiness(
  orders: { name: string; due: string }[],
  lines: { order: string; item_code: string; warehouse: string; remaining: number }[],
  stock: { item_code: string; warehouse: string; actual: number }[],
): Record<string, { ready: boolean; short: string[] }> {
  const at = (item: string, wh: string) => `${item}|${wh}`
  const pool = new Map(stock.map((b) => [at(b.item_code, b.warehouse), b.actual]))
  const out: Record<string, { ready: boolean; short: string[] }> = {}
  for (const o of [...orders].sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'))) {
    const mine = lines.filter((l) => l.order === o.name && l.remaining > 0)
    const short = mine.filter((l) => (pool.get(at(l.item_code, l.warehouse)) ?? 0) < l.remaining).map((l) => l.item_code)
    if (short.length === 0) for (const l of mine) pool.set(at(l.item_code, l.warehouse), (pool.get(at(l.item_code, l.warehouse)) ?? 0) - l.remaining)
    out[o.name] = { ready: mine.length > 0 && short.length === 0, short: [...new Set(short)] }
  }
  return out
}

export async function loadInventoryOverview(c: FrappeClient, signal?: AbortSignal): Promise<InventoryOverview> {
  const [stock, toReceive, toDispatch, drafts, serials, movements] = await Promise.all([
    metric(async () => {
      const rows = await c.list<Row>('Bin', { fields: ['item_code', { SUM: 'actual_qty', as: 'a' }, { SUM: 'reserved_qty', as: 'r' }, { SUM: 'projected_qty', as: 'p' }, { SUM: 'stock_value', as: 'v' }], groupBy: 'item_code', pageLength: 2000 }, signal)
      return {
        items: rows.filter((r) => n(r['a']) > 0).length,
        units: rows.reduce((t, r) => t + n(r['a']), 0),
        value: rows.reduce((t, r) => t + n(r['v']), 0),
        short: rows.filter((r) => n(r['p']) < 0).map((r) => ({ item_code: s(r['item_code']), projected: n(r['p']), onHand: n(r['a']), reserved: n(r['r']) })).sort((a, b) => a.projected - b.projected),
      }
    }),
    metric(async () => {
      const rows = await c.list<Row>('Purchase Order', { fields: ['name', 'supplier', 'schedule_date', 'per_received', 'grand_total'], filters: [['docstatus', '=', 1], ['per_received', '<', 100], ['status', 'not in', ['Closed', 'On Hold', 'Completed']]], orderBy: 'schedule_date asc', pageLength: 20 }, signal)
      return rows.map((r) => ({ name: s(r['name']), supplier: s(r['supplier']), expected: s(r['schedule_date']), received: n(r['per_received']), total: n(r['grand_total']) }))
    }),
    metric(async () => {
      const open: FilterTuple[] = [['docstatus', '=', 1], ['per_delivered', '<', 100], ['status', 'in', ['To Deliver and Bill', 'To Deliver']]]
      const [rows, items, bins] = await Promise.all([
        c.list<Row>('Sales Order', { fields: ['name', 'customer', 'delivery_date', 'per_delivered', 'grand_total'], filters: open, orderBy: 'delivery_date asc', pageLength: 200 }, signal),
        c.list<Row>('Sales Order', { fields: ['name', 'items.item_code', 'items.qty', 'items.delivered_qty', 'items.warehouse'], filters: open, pageLength: 2000 }, signal),
        c.list<Row>('Bin', { fields: ['item_code', 'warehouse', 'actual_qty'], pageLength: 5000 }, signal),
      ])
      const ready = readiness(
        rows.map((r) => ({ name: s(r['name']), due: s(r['delivery_date']) })),
        items.map((i) => ({ order: s(i['name']), item_code: s(i['item_code']), warehouse: s(i['warehouse']), remaining: n(i['qty']) - n(i['delivered_qty']) })),
        bins.map((b) => ({ item_code: s(b['item_code']), warehouse: s(b['warehouse']), actual: n(b['actual_qty']) })),
      )
      return rows.map((r) => ({ name: s(r['name']), customer: s(r['customer']), due: s(r['delivery_date']), delivered: n(r['per_delivered']), total: n(r['grand_total']), ready: ready[s(r['name'])]?.ready ?? false, short: ready[s(r['name'])]?.short ?? [] }))
    }),
    metric(async () => ({ receipts: await c.count('Purchase Receipt', [['docstatus', '=', 0]], [], signal), deliveries: await c.count('Delivery Note', [['docstatus', '=', 0]], [], signal) })),
    metric(async () => {
      const rows = await c.list<Row>('Serial No', { fields: ['status', { COUNT: 'name', as: 'n' }], groupBy: 'status', pageLength: 20 }, signal)
      return rows.map((r) => ({ status: s(r['status']) || '—', count: n(r['n']) }))
    }),
    metric(async () => {
      const rows = await c.list<Row>('Stock Ledger Entry', { fields: ['name', 'posting_date', 'item_code', 'warehouse', 'actual_qty', 'voucher_type', 'voucher_no'], filters: [['is_cancelled', '=', 0]], orderBy: 'creation desc', pageLength: 10 }, signal)
      return rows.map((r) => ({ name: s(r['name']), date: s(r['posting_date']), item_code: s(r['item_code']), warehouse: s(r['warehouse']), qty: n(r['actual_qty']), voucher_type: s(r['voucher_type']), voucher_no: s(r['voucher_no']) }))
    }),
  ])
  return { stock, toReceive, toDispatch, drafts, serials, movements }
}

// ------------------------------------------------------------------ receiving and dispatch

export interface StockLine {
  idx: number // row number in the mapped document
  item_code: string
  item_name: string
  uom: string
  warehouse: string
  pending: number // still to receive / deliver on the source order
  serialized: boolean
}

export interface LineEntry {
  idx: number
  qty: number
  serials: string[]
}

export function parseSerials(text: string): string[] {
  return text.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean)
}

/** Universal serial traceability: a serial-tracked line needs exactly one distinct serial per unit. */
export function validateEntries(lines: StockLine[], entries: LineEntry[]): string[] {
  const problems: string[] = []
  const all: string[] = []
  const used = entries.filter((e) => e.qty > 0)
  if (used.length === 0) problems.push('Enter a quantity on at least one line.')
  for (const e of used) {
    const line = lines.find((l) => l.idx === e.idx)
    if (!line) continue
    if (e.qty > line.pending) problems.push(`${line.item_code}: ${e.qty} is more than the ${line.pending} still open on the order.`)
    if (line.serialized) {
      if (!Number.isInteger(e.qty)) problems.push(`${line.item_code}: serial-tracked items are counted in whole units.`)
      if (e.serials.length !== e.qty) problems.push(`${line.item_code}: ${e.serials.length} serial number${e.serials.length === 1 ? '' : 's'} for ${e.qty} unit${e.qty === 1 ? '' : 's'}. Every unit needs its own.`)
      if (new Set(e.serials).size !== e.serials.length) problems.push(`${line.item_code}: the same serial number is entered twice.`)
    }
    all.push(...e.serials)
  }
  if (new Set(all).size !== all.length) problems.push('A serial number appears on more than one line.')
  return problems
}

const MAPPERS = {
  receive: { doctype: 'Purchase Receipt', method: 'erpnext.buying.doctype.purchase_order.purchase_order.make_purchase_receipt', pendingFrom: (i: Row) => n(i['qty']) },
  dispatch: { doctype: 'Delivery Note', method: 'erpnext.selling.doctype.sales_order.sales_order.make_delivery_note', pendingFrom: (i: Row) => n(i['qty']) },
} as const

async function mapped(c: FrappeClient, kind: keyof typeof MAPPERS, source: string): Promise<Row> {
  return c.call<Row>(MAPPERS[kind].method, { source_name: source }, 'POST')
}

/** What is still open on the order, as ERPNext's own mapping sees it (already received/delivered units excluded). */
export async function openLines(c: FrappeClient, kind: keyof typeof MAPPERS, source: string): Promise<StockLine[]> {
  const doc = await mapped(c, kind, source)
  const items = ((doc['items'] as Row[]) ?? [])
  if (items.length === 0) return []
  const codes = [...new Set(items.map((i) => s(i['item_code'])))]
  const meta = await c.list<Row>('Item', { fields: ['item_code', 'has_serial_no'], filters: [['item_code', 'in', codes]], pageLength: codes.length })
  const serialized = new Set(meta.filter((m) => m['has_serial_no']).map((m) => s(m['item_code'])))
  return items.map((i, k) => ({ idx: k, item_code: s(i['item_code']), item_name: s(i['item_name']), uom: s(i['uom']) || s(i['stock_uom']), warehouse: s(i['warehouse']), pending: MAPPERS[kind].pendingFrom(i), serialized: serialized.has(s(i['item_code'])) }))
}

/** Creates the draft receipt / delivery note with the entered quantities and serials. Returns its name. */
export async function createStockDraft(c: FrappeClient, kind: keyof typeof MAPPERS, source: string, entries: LineEntry[]): Promise<string> {
  const lines = await openLines(c, kind, source)
  const problems = validateEntries(lines, entries)
  if (problems.length) throw new ApiError('validation', problems.join(' '))
  const doc = await mapped(c, kind, source)
  const items = ((doc['items'] as Row[]) ?? [])
    .map((row, k) => {
      const e = entries.find((x) => x.idx === k)
      if (!e || e.qty <= 0) return null
      const line = lines[k]!
      return {
        ...row,
        qty: e.qty,
        ...(kind === 'receive' ? { received_qty: e.qty, rejected_qty: 0 } : {}),
        ...(line.serialized ? { use_serial_batch_fields: 1, serial_no: e.serials.join('\n') } : {}),
      }
    })
    .filter((x): x is NonNullable<typeof x> => !!x)
  const saved = await c.request<{ data: Row }>('POST', `/api/resource/${MAPPERS[kind].doctype}`, { body: { ...doc, items } })
  return s(saved.data['name'])
}

/** Submitting posts the stock movement. ERPNext checks serials, stock and permissions again. */
export async function submitStockDocument(c: FrappeClient, doctype: 'Purchase Receipt' | 'Delivery Note', name: string): Promise<string> {
  const doc = await c.get<Row>(doctype, name)
  if (n(doc['docstatus']) !== 0) throw new ApiError('validation', `${name} is not a draft.`)
  const res = await c.call<Row>('frappe.client.submit', { doc }, 'POST')
  return s(res['status'])
}

/** Units of an item that can be dispatched from a warehouse: Active serials currently in that warehouse. */
export async function serialsInStock(c: FrappeClient, itemCode: string, warehouse: string, signal?: AbortSignal): Promise<string[]> {
  const filters: FilterTuple[] = [['item_code', '=', itemCode], ['status', '=', 'Active'], ...(warehouse ? [['warehouse', '=', warehouse] as FilterTuple] : [])]
  const rows = await c.list<Row>('Serial No', { fields: ['name'], filters, orderBy: 'creation asc', pageLength: 500 }, signal)
  return rows.map((r) => s(r['name']))
}

// ------------------------------------------------------------------ serial history

export interface SerialMovement {
  bundle: string
  voucher_type: string
  voucher_no: string
  direction: string // Inward / Outward
  warehouse: string
  when: string
}

/** Every stock document a serial number passed through, read from ERPNext's serial-and-batch bundles. */
export async function serialHistory(c: FrappeClient, serial: string, signal?: AbortSignal): Promise<SerialMovement[]> {
  const rows = await c.list<Row>('Serial and Batch Bundle', { fields: ['name', 'voucher_type', 'voucher_no', 'type_of_transaction', 'warehouse', 'creation', 'docstatus', 'is_cancelled'], filters: [['Serial and Batch Entry', 'serial_no', '=', serial], ['docstatus', '=', 1], ['is_cancelled', '=', 0]], orderBy: 'creation asc', pageLength: 100 }, signal)
  const seen = new Set<string>()
  return rows
    .filter((r) => !seen.has(s(r['name'])) && seen.add(s(r['name'])))
    .map((r) => ({ bundle: s(r['name']), voucher_type: s(r['voucher_type']), voucher_no: s(r['voucher_no']), direction: s(r['type_of_transaction']), warehouse: s(r['warehouse']), when: s(r['creation']) }))
}
