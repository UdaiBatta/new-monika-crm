import { ApiError, type FilterTuple, type FrappeClient } from '@monika/api-client'
import { metric, type Metric } from './dashboard'
import { localDay } from './owner'
import { applyTaxTemplate, saveDraft } from './transactions'

/**
 * Purchasing on ERPNext v16's own documents (verified on 16.51.1):
 *  - a requirement is a Material Request (type Purchase); a purchase order is created from it with ERPNext's mapping
 *    (make_purchase_order), which keeps the link per line. Nothing is ordered automatically.
 *  - a purchase order is a draft until submitted; GST rows come from the Purchase Taxes and Charges Template the
 *    user picks. India Compliance refuses GST from a supplier without a GSTIN ("Cannot charge GST…").
 *  - goods are received on the shared receiving screen (Purchase Receipt, serials mandatory), see inventory.ts
 *  - the supplier's invoice is a Purchase Invoice mapped from the order or the receipt
 * Totals are always ERPNext's; the app never computes an authoritative amount.
 */

type Row = Record<string, unknown>
const s = (v: unknown) => (typeof v === 'string' ? v : '')
const n = (v: unknown) => (typeof v === 'number' ? v : Number(v) || 0)

// ------------------------------------------------------------------ purchase order drafts

export interface PurchaseLine {
  item_code: string
  qty: number
  rate?: number // omitted = ERPNext's buying price (price list or last purchase rate)
  uom?: string
}

export interface PurchaseOrderDraft {
  name?: string
  modified?: string // version the user opened (see saveDraft)
  supplier: string
  transaction_date?: string
  schedule_date: string
  taxes_and_charges?: string // '' = no tax template
  items: PurchaseLine[]
}

export interface PurchaseOrderDoc {
  name: string
  docstatus: number
  status: string
  supplier: string
  supplier_name: string
  transaction_date: string
  schedule_date: string
  amended_from: string
  taxes_and_charges: string
  items: { item_code: string; item_name: string; qty: number; received_qty: number; uom: string; rate: number; amount: number; material_request: string }[]
  taxes: { description: string; rate: number; tax_amount: number }[]
  net_total: number
  total_taxes_and_charges: number
  grand_total: number
  per_received: number
  per_billed: number
  gst_category: string
  place_of_supply: string
  modified: string
}

export function toPurchaseOrder(d: Row): PurchaseOrderDoc {
  const rows = (k: string) => (Array.isArray(d[k]) ? (d[k] as Row[]) : [])
  return {
    name: s(d['name']), docstatus: n(d['docstatus']), status: s(d['status']), supplier: s(d['supplier']), supplier_name: s(d['supplier_name']),
    transaction_date: s(d['transaction_date']), schedule_date: s(d['schedule_date']), amended_from: s(d['amended_from']), taxes_and_charges: s(d['taxes_and_charges']),
    items: rows('items').map((i) => ({ item_code: s(i['item_code']), item_name: s(i['item_name']), qty: n(i['qty']), received_qty: n(i['received_qty']), uom: s(i['uom']), rate: n(i['rate']), amount: n(i['amount']), material_request: s(i['material_request']) })),
    taxes: rows('taxes').map((t) => ({ description: s(t['description']), rate: n(t['rate']), tax_amount: n(t['tax_amount']) })),
    net_total: n(d['net_total']), total_taxes_and_charges: n(d['total_taxes_and_charges']), grand_total: n(d['grand_total']),
    per_received: n(d['per_received']), per_billed: n(d['per_billed']), gst_category: s(d['gst_category']), place_of_supply: s(d['place_of_supply']), modified: s(d['modified']),
  }
}

export function validatePurchaseOrder(d: PurchaseOrderDraft): string[] {
  const p: string[] = []
  if (!d.supplier) p.push('Choose a supplier.')
  if (!d.schedule_date) p.push('Choose the expected delivery date.')
  if (d.schedule_date && d.transaction_date && d.schedule_date < d.transaction_date) p.push('The expected delivery date cannot be before the order date.')
  if (d.items.length === 0) p.push('Add at least one item.')
  d.items.forEach((i, k) => {
    if (!i.item_code) p.push(`Line ${k + 1}: choose an item.`)
    if (!(i.qty > 0)) p.push(`Line ${k + 1}: quantity must be more than zero.`)
    if (i.rate !== undefined && i.rate < 0) p.push(`Line ${k + 1}: price cannot be negative.`)
  })
  return p
}

export const getPurchaseOrder = async (c: FrappeClient, name: string, signal?: AbortSignal) => toPurchaseOrder(await c.get<Row>('Purchase Order', name, signal))

/** Creates or updates a draft purchase order; ERPNext prices it, applies the chosen GST template and totals it. */
export async function savePurchaseOrder(c: FrappeClient, d: PurchaseOrderDraft): Promise<PurchaseOrderDoc> {
  const problems = validatePurchaseOrder(d)
  if (problems.length) throw new ApiError('validation', problems.join(' '))
  const existing = d.name ? await c.get<Row>('Purchase Order', d.name) : undefined
  const oldItems = existing && Array.isArray(existing['items']) ? (existing['items'] as Row[]) : []
  const body: Row = {
    supplier: d.supplier,
    ...(d.transaction_date ? { transaction_date: d.transaction_date } : {}),
    schedule_date: d.schedule_date,
    items: d.items.map((i, k) => {
      // keep the row as ERPNext has it (with its link to the requirement) when the same item stays on the same line
      const old = oldItems[k] && s(oldItems[k]!['item_code']) === i.item_code ? oldItems[k]! : {}
      return { ...old, item_code: i.item_code, qty: i.qty, schedule_date: d.schedule_date, ...(i.rate !== undefined ? { rate: i.rate } : {}), ...(i.uom ? { uom: i.uom } : {}) }
    }),
  }
  const doc = await saveDraft(c, 'Purchase Order', d.name, body, d.modified)
  return toPurchaseOrder(await applyTaxTemplate(c, 'Purchase Order', doc, 'Purchase Taxes and Charges Template', d.taxes_and_charges))
}

export async function purchaseTaxTemplates(c: FrappeClient, signal?: AbortSignal): Promise<{ name: string; category: string }[]> {
  const rows = await c.list<Row>('Purchase Taxes and Charges Template', { fields: ['name', 'tax_category'], filters: [['disabled', '=', 0]], orderBy: 'name asc', pageLength: 50 }, signal)
  return rows.map((r) => ({ name: s(r['name']), category: s(r['tax_category']) }))
}

export async function searchSuppliers(c: FrappeClient, term: string, signal?: AbortSignal): Promise<{ name: string; label: string; gstin: string }[]> {
  const like = `%${term.trim()}%`
  const rows = await c.list<Row>('Supplier', { fields: ['name', 'supplier_name', 'gstin'], filters: [['disabled', '=', 0]], orFilters: [['name', 'like', like], ['supplier_name', 'like', like], ['gstin', 'like', like]], pageLength: 10 }, signal)
  return rows.map((r) => ({ name: s(r['name']), label: s(r['supplier_name']) || s(r['name']), gstin: s(r['gstin']) }))
}

export async function searchPurchaseItems(c: FrappeClient, term: string, signal?: AbortSignal): Promise<{ item_code: string; item_name: string; stock_uom: string; has_serial_no: boolean }[]> {
  const like = `%${term.trim()}%`
  const rows = await c.list<Row>('Item', { fields: ['item_code', 'item_name', 'stock_uom', 'has_serial_no'], filters: [['disabled', '=', 0], ['is_purchase_item', '=', 1]], orFilters: [['item_code', 'like', like], ['item_name', 'like', like], ['brand', 'like', like]], orderBy: 'item_code asc', pageLength: 12 }, signal)
  return rows.map((r) => ({ item_code: s(r['item_code']), item_name: s(r['item_name']), stock_uom: s(r['stock_uom']), has_serial_no: !!r['has_serial_no'] }))
}

// ------------------------------------------------------------------ requirements (Material Request)

export interface RequirementDraft {
  schedule_date: string
  items: { item_code: string; qty: number }[]
  allowDuplicate?: boolean // owner only: create although the same request was raised in the last 24 hours
}

export interface OpenRequestLine {
  name: string
  status: string
  schedule_date: string
  item_code: string
  qty: number
  owner_name: string
}

/** Open purchase requests (draft, pending, partly ordered) that already include any of these items. */
export async function openRequestsFor(c: FrappeClient, itemCodes: string[]): Promise<OpenRequestLine[]> {
  if (!itemCodes.length) return []
  return c.call<OpenRequestLine[]>('monika_erp.duplicates.open_requests', { item_codes: JSON.stringify(itemCodes) }, 'POST')
}

/** A purchase requirement as a draft Material Request (type Purchase). Submitting it is a separate, explicit step. */
export async function createRequirement(c: FrappeClient, d: RequirementDraft): Promise<string> {
  if (!d.schedule_date) throw new ApiError('validation', 'Choose the date the items are needed by.')
  if (!d.items.length || d.items.some((i) => !i.item_code || !(i.qty > 0))) throw new ApiError('validation', 'Add at least one item with a quantity above zero.')
  const doc = await saveDraft(c, 'Material Request', undefined, { material_request_type: 'Purchase', schedule_date: d.schedule_date, items: d.items.map((i) => ({ ...i, schedule_date: d.schedule_date })) }, undefined, d.allowDuplicate)
  return s(doc['name'])
}

/** A draft purchase order for a submitted requirement, by ERPNext's mapping (keeps the per-line link). */
export async function purchaseOrderFromRequirement(c: FrappeClient, requirement: string, supplier: string, scheduleDate?: string): Promise<string> {
  if (!supplier) throw new ApiError('validation', 'Choose the supplier to order from.')
  const mapped = await c.call<Row>('erpnext.stock.doctype.material_request.material_request.make_purchase_order', { source_name: requirement }, 'POST')
  const items = ((mapped['items'] as Row[]) ?? []).map((i) => (scheduleDate ? { ...i, schedule_date: scheduleDate } : i))
  const doc = await saveDraft(c, 'Purchase Order', undefined, { ...mapped, supplier, items, ...(scheduleDate ? { schedule_date: scheduleDate } : {}) })
  return s(doc['name'])
}

// ------------------------------------------------------------------ suppliers

export interface SupplierDraft {
  name?: string
  modified?: string // version the user opened (see saveDraft)
  supplier_name: string
  supplier_group?: string
  gst_category: string // e.g. Registered Regular, Unregistered (India Compliance validates the GSTIN against it)
  gstin?: string
  pan?: string
  allowDuplicate?: boolean // owner only: create although one with the same GSTIN exists
}

export async function saveSupplier(c: FrappeClient, d: SupplierDraft): Promise<string> {
  if (!d.supplier_name.trim()) throw new ApiError('validation', 'Enter the supplier name.')
  if (d.gst_category === 'Registered Regular' && !d.gstin) throw new ApiError('validation', 'A registered supplier needs a GSTIN.')
  const body: Row = { supplier_name: d.supplier_name.trim(), gst_category: d.gst_category, gstin: d.gstin?.trim().toUpperCase() || null, pan: d.pan?.trim().toUpperCase() || null, ...(d.supplier_group ? { supplier_group: d.supplier_group } : {}) }
  return s((await saveDraft(c, 'Supplier', d.name, body, d.modified, d.allowDuplicate))['name'])
}

export interface AddressDraft {
  address_line1: string
  city: string
  state: string
  pincode: string
  gstin?: string
  country?: string
}

export async function addPartyAddress(c: FrappeClient, doctype: 'Supplier' | 'Customer', party: string, a: AddressDraft): Promise<string> {
  if (!a.address_line1 || !a.city || !a.state) throw new ApiError('validation', 'Address line, city and state are required.')
  const doc = await saveDraft(c, 'Address', undefined, { address_title: party, address_type: 'Billing', address_line1: a.address_line1, city: a.city, state: a.state, pincode: a.pincode, country: a.country ?? 'India', gstin: a.gstin || null, is_primary_address: 1, links: [{ link_doctype: doctype, link_name: party }] })
  return s(doc['name'])
}

export async function addPartyContact(c: FrappeClient, doctype: 'Supplier' | 'Customer', party: string, p: { first_name: string; email?: string; phone?: string }): Promise<string> {
  if (!p.first_name.trim()) throw new ApiError('validation', 'Enter the contact name.')
  const doc = await saveDraft(c, 'Contact', undefined, {
    first_name: p.first_name.trim(),
    email_ids: p.email ? [{ email_id: p.email, is_primary: 1 }] : [],
    phone_nos: p.phone ? [{ phone: p.phone, is_primary_mobile_no: 1 }] : [],
    links: [{ link_doctype: doctype, link_name: party }],
  })
  return s(doc['name'])
}

// ------------------------------------------------------------------ supplier invoice

/**
 * A draft Purchase Invoice from a purchase order or a goods receipt, by ERPNext's mapping, with the supplier's own
 * invoice number and date. ERPNext's "check supplier invoice number uniqueness" setting is OFF on this company, so the
 * app refuses a number already recorded for the same supplier (not cancelled); enabling the setting in Accounts
 * Settings would make the server enforce it too (an accounting decision, not made here).
 */
export async function purchaseInvoiceFrom(c: FrappeClient, from: 'Purchase Order' | 'Purchase Receipt', source: string, billNo: string, billDate: string): Promise<string> {
  if (!billNo.trim() || !billDate) throw new ApiError('validation', "Enter the supplier's invoice number and date.")
  const method = from === 'Purchase Order' ? 'erpnext.buying.doctype.purchase_order.purchase_order.make_purchase_invoice' : 'erpnext.stock.doctype.purchase_receipt.purchase_receipt.make_purchase_invoice'
  const mapped = await c.call<Row>(method, { source_name: source }, 'POST')
  const dup = await c.list<Row>('Purchase Invoice', { fields: ['name'], filters: [['supplier', '=', s(mapped['supplier'])], ['bill_no', '=', billNo.trim()], ['docstatus', '<', 2]], pageLength: 1 })
  if (dup.length) throw new ApiError('conflict', `Supplier invoice ${billNo.trim()} is already recorded as ${s(dup[0]!['name'])}.`)
  return s((await saveDraft(c, 'Purchase Invoice', undefined, { ...mapped, bill_no: billNo.trim(), bill_date: billDate }))['name'])
}

// ------------------------------------------------------------------ purchasing overview

export interface PurchasingOverview {
  orders: Metric<{ open: number; openValue: number; drafts: { name: string; supplier: string; total: number; modified: string }[] }>
  awaiting: Metric<{ name: string; supplier: string; due: string; received: number; total: number; overdue: boolean }[]>
  incoming: Metric<{ value: number; lines: number }>
  requirements: Metric<{ name: string; due: string; status: string; ordered: number }[]>
  receipts: Metric<{ name: string; supplier: string; date: string; total: number; status: string }[]>
  shortages: Metric<{ item_code: string; warehouse: string; projected: number; ordered: number }[]>
  invoices: Metric<{ unpaid: number; outstanding: number; overdue: number }>
}

const OPEN_PO: FilterTuple[] = [['docstatus', '=', 1], ['status', 'in', ['To Receive and Bill', 'To Receive', 'To Bill']]]
const TO_RECEIVE: FilterTuple[] = [['docstatus', '=', 1], ['status', 'in', ['To Receive and Bill', 'To Receive']]]

/** Each section loads on its own: a section the role may not read says so without hiding the rest. */
export async function loadPurchasingOverview(c: FrappeClient, now: Date = new Date(), signal?: AbortSignal): Promise<PurchasingOverview> {
  const today = localDay(now)
  const [orders, awaiting, incoming, requirements, receipts, shortages, invoices] = await Promise.all([
    metric(async () => {
      const [agg, drafts] = await Promise.all([
        c.list<Row>('Purchase Order', { fields: [{ COUNT: 'name', as: 'n' }, { SUM: 'base_grand_total', as: 'v' }], filters: OPEN_PO, pageLength: 1 }, signal),
        c.list<Row>('Purchase Order', { fields: ['name', 'supplier', 'grand_total', 'modified'], filters: [['docstatus', '=', 0]], orderBy: 'modified desc', pageLength: 8 }, signal),
      ])
      return { open: n(agg[0]?.['n']), openValue: n(agg[0]?.['v']), drafts: drafts.map((r) => ({ name: s(r['name']), supplier: s(r['supplier']), total: n(r['grand_total']), modified: s(r['modified']) })) }
    }),
    metric(async () => {
      const rows = await c.list<Row>('Purchase Order', { fields: ['name', 'supplier', 'schedule_date', 'per_received', 'grand_total'], filters: TO_RECEIVE, orderBy: 'schedule_date asc', pageLength: 12 }, signal)
      return rows.map((r) => ({ name: s(r['name']), supplier: s(r['supplier']), due: s(r['schedule_date']), received: n(r['per_received']), total: n(r['grand_total']), overdue: s(r['schedule_date']) < today }))
    }),
    metric(async () => {
      // value of what is ordered but not yet received, at the order's net rate (excluding GST)
      const rows = await c.list<Row>('Purchase Order', { fields: ['items.qty as qty', 'items.received_qty as received', 'items.base_net_rate as rate'], filters: TO_RECEIVE, pageLength: 0 }, signal)
      const open = rows.filter((r) => n(r['qty']) > n(r['received']))
      return { value: open.reduce((t, r) => t + (n(r['qty']) - n(r['received'])) * n(r['rate']), 0), lines: open.length }
    }),
    metric(async () => {
      const rows = await c.list<Row>('Material Request', { fields: ['name', 'schedule_date', 'status', 'per_ordered'], filters: [['docstatus', '=', 1], ['material_request_type', '=', 'Purchase'], ['status', 'in', ['Pending', 'Partially Ordered']]], orderBy: 'schedule_date asc', pageLength: 12 }, signal)
      return rows.map((r) => ({ name: s(r['name']), due: s(r['schedule_date']), status: s(r['status']), ordered: n(r['per_ordered']) }))
    }),
    metric(async () => {
      const rows = await c.list<Row>('Purchase Receipt', { fields: ['name', 'supplier', 'posting_date', 'grand_total', 'status'], filters: [['docstatus', '=', 1]], orderBy: 'posting_date desc, creation desc', pageLength: 8 }, signal)
      return rows.map((r) => ({ name: s(r['name']), supplier: s(r['supplier']), date: s(r['posting_date']), total: n(r['grand_total']), status: s(r['status']) }))
    }),
    metric(async () => {
      const rows = await c.list<Row>('Bin', { fields: ['item_code', 'warehouse', 'projected_qty', 'ordered_qty'], filters: [['projected_qty', '<', 0]], orderBy: 'projected_qty asc', pageLength: 12 }, signal)
      return rows.map((r) => ({ item_code: s(r['item_code']), warehouse: s(r['warehouse']), projected: n(r['projected_qty']), ordered: n(r['ordered_qty']) }))
    }),
    metric(async () => {
      const unpaid: FilterTuple[] = [['docstatus', '=', 1], ['outstanding_amount', '>', 0]]
      const [agg, overdue] = await Promise.all([
        c.list<Row>('Purchase Invoice', { fields: [{ COUNT: 'name', as: 'n' }, { SUM: 'outstanding_amount', as: 'v' }], filters: unpaid, pageLength: 1 }, signal),
        c.count('Purchase Invoice', [...unpaid, ['due_date', '<', today]], [], signal),
      ])
      return { unpaid: n(agg[0]?.['n']), outstanding: n(agg[0]?.['v']), overdue }
    }),
  ])
  return { orders, awaiting, incoming, requirements, receipts, shortages, invoices }
}
