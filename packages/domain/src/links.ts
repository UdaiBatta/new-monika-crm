import type { FilterTuple, FrappeClient } from '@monika/api-client'
import { metric, type Metric } from './dashboard'

/**
 * Record relationships, read from ERPNext's own references (no copies, no frontend store):
 *   Quotation → Sales Order (Sales Order Item.prevdoc_docname)
 *   Sales Order → Delivery Note (Delivery Note Item.against_sales_order), Sales Invoice (Sales Invoice Item.sales_order)
 *   Delivery Note → Sales Invoice (Sales Invoice Item.delivery_note)
 *   Sales Invoice → Payment Entry (Payment Entry Reference.reference_name)
 *   Material Request → Purchase Order → Purchase Receipt → Purchase Invoice → Payment Entry; Supplier → all of them
 *   Item → stock per warehouse (Bin), open Sales Orders that include it, Serial Nos
 * Upstream links (e.g. the quotation a sales order came from) are read from the record's own item rows.
 * Each group is fetched separately and fails on its own (a role may see orders but not payments).
 */

export interface LinkRow {
  doctype: string
  name: string
  title: string
  status: string
  date: string | null
  amount: number | null
}

export interface LinkGroup {
  label: string
  doctype: string
  direction: 'from' | 'to'
  rows: Metric<LinkRow[]>
}

type Row = Record<string, unknown>
const s = (v: unknown) => (typeof v === 'string' ? v : '')
const n = (v: unknown) => (typeof v === 'number' ? v : null)

const DOC_FIELDS: Record<string, { party: string; date: string; amount: string | null }> = {
  Quotation: { party: 'party_name', date: 'transaction_date', amount: 'grand_total' },
  'Sales Order': { party: 'customer', date: 'transaction_date', amount: 'grand_total' },
  'Delivery Note': { party: 'customer', date: 'posting_date', amount: 'grand_total' },
  'Sales Invoice': { party: 'customer', date: 'posting_date', amount: 'grand_total' },
  'Payment Entry': { party: 'party', date: 'posting_date', amount: 'paid_amount' },
  'Purchase Order': { party: 'supplier', date: 'transaction_date', amount: 'grand_total' },
  'Purchase Receipt': { party: 'supplier', date: 'posting_date', amount: 'grand_total' },
  'Purchase Invoice': { party: 'supplier', date: 'posting_date', amount: 'grand_total' },
  'Material Request': { party: 'material_request_type', date: 'schedule_date', amount: null },
}

async function docsWhere(c: FrappeClient, doctype: string, filters: FilterTuple[], signal?: AbortSignal): Promise<LinkRow[]> {
  const f = DOC_FIELDS[doctype]!
  const fields = ['name', 'status', f.party, f.date, ...(f.amount ? [f.amount] : [])]
  const rows = await c.list<Row>(doctype, { fields, filters: [['docstatus', '<', 2], ...filters], orderBy: `${f.date} desc`, pageLength: 50 }, signal)
  // a document appears once even if several of its item rows match
  const seen = new Set<string>()
  return rows
    .filter((r) => !seen.has(s(r['name'])) && seen.add(s(r['name'])))
    .map((r) => ({ doctype, name: s(r['name']), title: s(r[f.party]), status: s(r['status']), date: s(r[f.date]) || null, amount: f.amount ? n(r[f.amount]) : null }))
}

const unique = (values: unknown[]) => [...new Set(values.map(s).filter(Boolean))]
const itemsOf = (doc: Row) => (Array.isArray(doc['items']) ? (doc['items'] as Row[]) : [])

function group(label: string, doctype: string, direction: 'from' | 'to', run: () => Promise<LinkRow[]>): Promise<LinkGroup> {
  return metric(run).then((rows) => ({ label, doctype, direction, rows }))
}

/** Linked documents for a record already loaded with `client.get` (so its item rows are known). */
export async function linkedRecords(c: FrappeClient, doctype: string, doc: Row, signal?: AbortSignal): Promise<LinkGroup[]> {
  const name = s(doc['name'])
  const items = itemsOf(doc)
  const byName = (dt: string, names: string[]) => (names.length ? docsWhere(c, dt, [['name', 'in', names]], signal) : Promise.resolve([]))
  switch (doctype) {
    case 'Quotation':
      return Promise.all([group('Sales orders created from this quotation', 'Sales Order', 'to', () => docsWhere(c, 'Sales Order', [['Sales Order Item', 'prevdoc_docname', '=', name]], signal))])
    case 'Sales Order':
      return Promise.all([
        group('From quotation', 'Quotation', 'from', () => byName('Quotation', unique(items.map((i) => i['prevdoc_docname'])))),
        group('Deliveries', 'Delivery Note', 'to', () => docsWhere(c, 'Delivery Note', [['Delivery Note Item', 'against_sales_order', '=', name]], signal)),
        group('Invoices', 'Sales Invoice', 'to', () => docsWhere(c, 'Sales Invoice', [['Sales Invoice Item', 'sales_order', '=', name]], signal)),
      ])
    case 'Delivery Note':
      return Promise.all([
        group('For sales order', 'Sales Order', 'from', () => byName('Sales Order', unique(items.map((i) => i['against_sales_order'])))),
        group('Invoices', 'Sales Invoice', 'to', () => docsWhere(c, 'Sales Invoice', [['Sales Invoice Item', 'delivery_note', '=', name]], signal)),
      ])
    case 'Sales Invoice':
      return Promise.all([
        group('For sales order', 'Sales Order', 'from', () => byName('Sales Order', unique(items.map((i) => i['sales_order'])))),
        group('For delivery', 'Delivery Note', 'from', () => byName('Delivery Note', unique(items.map((i) => i['delivery_note'])))),
        group('Payments received', 'Payment Entry', 'to', () => docsWhere(c, 'Payment Entry', [['Payment Entry Reference', 'reference_name', '=', name]], signal)),
      ])
    case 'Payment Entry': {
      const refs = Array.isArray(doc['references']) ? (doc['references'] as Row[]) : []
      const against = (dt: string) => unique(refs.filter((r) => r['reference_doctype'] === dt).map((r) => r['reference_name']))
      return Promise.all(doc['party_type'] === 'Supplier'
        ? [group('Paid against', 'Purchase Invoice', 'from', () => byName('Purchase Invoice', against('Purchase Invoice')))]
        : [group('Paid against', 'Sales Invoice', 'from', () => byName('Sales Invoice', against('Sales Invoice')))])
    }
    case 'Purchase Order':
      return Promise.all([
        group('From requirement', 'Material Request', 'from', () => byName('Material Request', unique(items.map((i) => i['material_request'])))),
        group('Goods receipts', 'Purchase Receipt', 'to', () => docsWhere(c, 'Purchase Receipt', [['Purchase Receipt Item', 'purchase_order', '=', name]], signal)),
        group('Supplier invoices', 'Purchase Invoice', 'to', () => docsWhere(c, 'Purchase Invoice', [['Purchase Invoice Item', 'purchase_order', '=', name]], signal)),
      ])
    case 'Purchase Receipt':
      return Promise.all([
        group('For purchase order', 'Purchase Order', 'from', () => byName('Purchase Order', unique(items.map((i) => i['purchase_order'])))),
        group('Supplier invoices', 'Purchase Invoice', 'to', () => docsWhere(c, 'Purchase Invoice', [['Purchase Invoice Item', 'purchase_receipt', '=', name]], signal)),
      ])
    case 'Purchase Invoice':
      return Promise.all([
        group('For purchase order', 'Purchase Order', 'from', () => byName('Purchase Order', unique(items.map((i) => i['purchase_order'])))),
        group('For goods receipt', 'Purchase Receipt', 'from', () => byName('Purchase Receipt', unique(items.map((i) => i['purchase_receipt'])))),
        group('Payments made', 'Payment Entry', 'to', () => docsWhere(c, 'Payment Entry', [['Payment Entry Reference', 'reference_name', '=', name]], signal)),
      ])
    case 'Material Request':
      return Promise.all([group('Purchase orders', 'Purchase Order', 'to', () => docsWhere(c, 'Purchase Order', [['Purchase Order Item', 'material_request', '=', name]], signal))])
    case 'Supplier':
      return Promise.all([
        group('Purchase orders', 'Purchase Order', 'to', () => docsWhere(c, 'Purchase Order', [['supplier', '=', name]], signal)),
        group('Goods receipts', 'Purchase Receipt', 'to', () => docsWhere(c, 'Purchase Receipt', [['supplier', '=', name]], signal)),
        group('Supplier invoices', 'Purchase Invoice', 'to', () => docsWhere(c, 'Purchase Invoice', [['supplier', '=', name]], signal)),
        group('Payments made', 'Payment Entry', 'to', () => docsWhere(c, 'Payment Entry', [['party_type', '=', 'Supplier'], ['party', '=', name]], signal)),
      ])
    default:
      return []
  }
}

export interface WarehouseStock {
  warehouse: string
  onHand: number
  reserved: number
  ordered: number
  projected: number
}

export interface ItemActivity {
  stock: Metric<WarehouseStock[]>
  openOrders: Metric<LinkRow[]>
  serials: Metric<{ status: string; count: number }[]>
}

/**
 * Where an item's stock is, and what is committed against it. "Reserved" is ERPNext's reserved quantity:
 * the amount on submitted sales orders not yet delivered. Projected = on hand + ordered from suppliers − reserved.
 */
export async function itemActivity(c: FrappeClient, itemCode: string, signal?: AbortSignal): Promise<ItemActivity> {
  const [stock, openOrders, serials] = await Promise.all([
    metric(async () => {
      const rows = await c.list<Row>('Bin', { fields: ['warehouse', 'actual_qty', 'reserved_qty', 'ordered_qty', 'projected_qty'], filters: [['item_code', '=', itemCode]], pageLength: 100 }, signal)
      return rows.map((r) => ({ warehouse: s(r['warehouse']), onHand: n(r['actual_qty']) ?? 0, reserved: n(r['reserved_qty']) ?? 0, ordered: n(r['ordered_qty']) ?? 0, projected: n(r['projected_qty']) ?? 0 }))
    }),
    metric(() => docsWhere(c, 'Sales Order', [['docstatus', '=', 1], ['status', 'in', ['To Deliver and Bill', 'To Deliver']], ['Sales Order Item', 'item_code', '=', itemCode]], signal)),
    metric(async () => {
      const rows = await c.list<Row>('Serial No', { fields: ['status', { COUNT: 'name', as: 'n' }], filters: [['item_code', '=', itemCode]], groupBy: 'status', pageLength: 20 }, signal)
      return rows.map((r) => ({ status: s(r['status']) || '—', count: n(r['n']) ?? 0 }))
    }),
  ])
  return { stock, openOrders, serials }
}
