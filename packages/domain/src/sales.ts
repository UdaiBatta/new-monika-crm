import { ApiError, type FilterTuple, type FrappeClient } from '@monika/api-client'
import { metric, type Metric } from './dashboard'

/**
 * The sales workflow on ERPNext v16's own documents and rules (verified on 16.51.1 as a Sales User):
 *  - a quotation is saved as a draft; ERPNext fills prices from the price list and picks the GST template
 *    for the place of supply; the template's tax rows are then applied and ERPNext computes every total
 *  - submitting makes it final; a submitted quotation cannot be edited
 *  - a revision is ERPNext's cancel-and-amend: cancel, then a copy with `amended_from` (named …-1, …-2)
 *  - a sales order is created with ERPNext's own mapping (make_sales_order), keeping the link to the quotation
 * The app never computes authoritative totals itself; every figure shown after saving comes from the server.
 */

type Row = Record<string, unknown>
const s = (v: unknown) => (typeof v === 'string' ? v : '')
const n = (v: unknown) => (typeof v === 'number' ? v : 0)

export interface QuotationLine {
  item_code: string
  qty: number
  rate?: number // omitted = price list rate
  discount_percentage?: number
  uom?: string
}

export interface QuotationDraft {
  name?: string
  party_name: string
  contact_person?: string
  customer_address?: string
  transaction_date?: string
  valid_till?: string
  items: QuotationLine[]
}

export interface QuotationDoc {
  name: string
  docstatus: number
  status: string
  party_name: string
  customer_name: string
  contact_person: string
  customer_address: string
  transaction_date: string
  valid_till: string
  amended_from: string
  taxes_and_charges: string
  currency: string
  items: { item_code: string; item_name: string; description: string; qty: number; uom: string; rate: number; price_list_rate: number; discount_percentage: number; amount: number }[]
  taxes: { description: string; rate: number; tax_amount: number; total: number }[]
  net_total: number
  total_taxes_and_charges: number
  grand_total: number
  rounded_total: number
  modified: string
}

function toDoc(d: Row): QuotationDoc {
  const items = Array.isArray(d['items']) ? (d['items'] as Row[]) : []
  const taxes = Array.isArray(d['taxes']) ? (d['taxes'] as Row[]) : []
  return {
    name: s(d['name']),
    docstatus: n(d['docstatus']),
    status: s(d['status']),
    party_name: s(d['party_name']),
    customer_name: s(d['customer_name']),
    contact_person: s(d['contact_person']),
    customer_address: s(d['customer_address']),
    transaction_date: s(d['transaction_date']),
    valid_till: s(d['valid_till']),
    amended_from: s(d['amended_from']),
    taxes_and_charges: s(d['taxes_and_charges']),
    currency: s(d['currency']),
    items: items.map((i) => ({ item_code: s(i['item_code']), item_name: s(i['item_name']), description: s(i['description']), qty: n(i['qty']), uom: s(i['uom']), rate: n(i['rate']), price_list_rate: n(i['price_list_rate']), discount_percentage: n(i['discount_percentage']), amount: n(i['amount']) })),
    taxes: taxes.map((t) => ({ description: s(t['description']), rate: n(t['rate']), tax_amount: n(t['tax_amount']), total: n(t['total']) })),
    net_total: n(d['net_total']),
    total_taxes_and_charges: n(d['total_taxes_and_charges']),
    grand_total: n(d['grand_total']),
    rounded_total: n(d['rounded_total']),
    modified: s(d['modified']),
  }
}

/** Checks the app can make before sending; the server validates everything again. */
export function validateDraft(d: QuotationDraft): string[] {
  const problems: string[] = []
  if (!d.party_name) problems.push('Choose a customer.')
  if (d.items.length === 0) problems.push('Add at least one product.')
  d.items.forEach((i, k) => {
    if (!i.item_code) problems.push(`Line ${k + 1}: choose a product.`)
    if (!(i.qty > 0)) problems.push(`Line ${k + 1}: quantity must be more than zero.`)
    if (i.rate !== undefined && i.rate < 0) problems.push(`Line ${k + 1}: price cannot be negative.`)
    if (i.discount_percentage !== undefined && (i.discount_percentage < 0 || i.discount_percentage > 100)) problems.push(`Line ${k + 1}: discount must be between 0 and 100%.`)
  })
  if (d.valid_till && d.transaction_date && d.valid_till < d.transaction_date) problems.push('"Valid till" cannot be before the quotation date.')
  return problems
}

const lineOut = (i: QuotationLine) => ({
  item_code: i.item_code,
  qty: i.qty,
  ...(i.rate !== undefined ? { rate: i.rate } : {}),
  ...(i.discount_percentage !== undefined ? { discount_percentage: i.discount_percentage } : {}),
  ...(i.uom ? { uom: i.uom } : {}),
})

export async function getQuotation(c: FrappeClient, name: string, signal?: AbortSignal): Promise<QuotationDoc> {
  return toDoc(await c.get<Row>('Quotation', name, signal))
}

/** Creates or updates a draft and returns ERPNext's version of it, with its own prices, taxes and totals. */
export async function saveQuotation(c: FrappeClient, d: QuotationDraft): Promise<QuotationDoc> {
  const problems = validateDraft(d)
  if (problems.length) throw new ApiError('validation', problems.join(' '))
  const body: Row = {
    quotation_to: 'Customer',
    party_name: d.party_name,
    contact_person: d.contact_person || null,
    customer_address: d.customer_address || null,
    ...(d.transaction_date ? { transaction_date: d.transaction_date } : {}),
    valid_till: d.valid_till || null,
    items: d.items.map(lineOut),
  }
  let doc: Row = d.name
    ? (await c.request<{ data: Row }>('PUT', `/api/resource/Quotation/${encodeURIComponent(d.name)}`, { body })).data
    : (await c.request<{ data: Row }>('POST', '/api/resource/Quotation', { body })).data
  // ERPNext chose the GST template for the place of supply but does not add its rows over the API: add them so
  // that ERPNext itself calculates the tax amounts and totals.
  const template = s(doc['taxes_and_charges'])
  if (template && !(Array.isArray(doc['taxes']) && (doc['taxes'] as unknown[]).length)) {
    const rows = await c.call<Row[]>('erpnext.controllers.accounts_controller.get_taxes_and_charges', { master_doctype: 'Sales Taxes and Charges Template', master_name: template }, 'POST')
    if (Array.isArray(rows) && rows.length) doc = (await c.request<{ data: Row }>('PUT', `/api/resource/Quotation/${encodeURIComponent(s(doc['name']))}`, { body: { taxes: rows } })).data
  }
  return toDoc(doc)
}

async function submit(c: FrappeClient, doctype: string, name: string): Promise<Row> {
  const doc = await c.get<Row>(doctype, name)
  return c.call<Row>('frappe.client.submit', { doc }, 'POST')
}

export const submitQuotation = async (c: FrappeClient, name: string) => toDoc(await submit(c, 'Quotation', name))

/** ERPNext's cancel-and-amend, in two explicit steps the user confirms separately. */
export async function cancelQuotation(c: FrappeClient, name: string): Promise<void> {
  await c.call('frappe.client.cancel', { doctype: 'Quotation', name }, 'POST')
}

const SYSTEM = ['name', 'docstatus', 'creation', 'modified', 'owner', 'modified_by', 'idx', 'status', 'amended_from', 'parent', 'parentfield', 'parenttype']
const strip = (r: Row) => Object.fromEntries(Object.entries(r).filter(([k]) => !SYSTEM.includes(k)))

/** Creates the amendment (a new draft named after the cancelled one) and returns it. */
export async function amendQuotation(c: FrappeClient, cancelledName: string): Promise<QuotationDoc> {
  const old = await c.get<Row>('Quotation', cancelledName)
  if (n(old['docstatus']) !== 2) throw new ApiError('validation', 'Only a cancelled quotation can be amended. Cancel it first.')
  const copy = { ...strip(old), amended_from: cancelledName, items: ((old['items'] as Row[]) ?? []).map(strip), taxes: ((old['taxes'] as Row[]) ?? []).map(strip) }
  return toDoc((await c.request<{ data: Row }>('POST', '/api/resource/Quotation', { body: copy })).data)
}

/** Creates a draft sales order from a submitted quotation using ERPNext's own mapping. */
export async function makeSalesOrder(c: FrappeClient, quotation: string, deliveryDate: string, customerPo?: string): Promise<string> {
  if (!deliveryDate) throw new ApiError('validation', 'Choose the promised delivery date.')
  const mapped = await c.call<Row>('erpnext.selling.doctype.quotation.quotation.make_sales_order', { source_name: quotation }, 'POST')
  const items = ((mapped['items'] as Row[]) ?? []).map((i) => ({ ...i, delivery_date: deliveryDate }))
  const body = { ...mapped, delivery_date: deliveryDate, items, ...(customerPo ? { po_no: customerPo } : {}) }
  const saved = await c.request<{ data: Row }>('POST', '/api/resource/Sales Order', { body })
  return s(saved.data['name'])
}

export const submitSalesOrder = async (c: FrappeClient, name: string) => s((await submit(c, 'Sales Order', name))['status'])

// ------------------------------------------------------------------ products and availability

export interface ProductHit {
  item_code: string
  item_name: string
  stock_uom: string
  has_serial_no: boolean
  standard_rate: number
}

export async function searchProducts(c: FrappeClient, term: string, signal?: AbortSignal): Promise<ProductHit[]> {
  const like = `%${term.trim()}%`
  const rows = await c.list<Row>('Item', { fields: ['item_code', 'item_name', 'stock_uom', 'has_serial_no', 'standard_rate'], filters: [['disabled', '=', 0], ['is_sales_item', '=', 1]], orFilters: [['item_code', 'like', like], ['item_name', 'like', like], ['brand', 'like', like]], orderBy: 'item_code asc', pageLength: 12 }, signal)
  return rows.map((r) => ({ item_code: s(r['item_code']), item_name: s(r['item_name']), stock_uom: s(r['stock_uom']), has_serial_no: !!r['has_serial_no'], standard_rate: n(r['standard_rate']) }))
}

export interface Availability {
  actual: number // physically in stock
  reserved: number // on submitted sales orders, not yet delivered
  available: number // actual − reserved (never below zero); indicative, not a reservation
  projected: number // actual + on order − reserved
  warehouses: { warehouse: string; actual: number; reserved: number }[]
}

/** Availability per item from ERPNext's stock balances (Bin). Display only: nothing is reserved by looking. */
export async function availabilityFor(c: FrappeClient, itemCodes: readonly string[], signal?: AbortSignal): Promise<Record<string, Availability>> {
  const out: Record<string, Availability> = {}
  for (const code of itemCodes) out[code] = { actual: 0, reserved: 0, available: 0, projected: 0, warehouses: [] }
  if (!itemCodes.length) return out
  const rows = await c.list<Row>('Bin', { fields: ['item_code', 'warehouse', 'actual_qty', 'reserved_qty', 'projected_qty'], filters: [['item_code', 'in', itemCodes]], pageLength: 2000 }, signal)
  for (const r of rows) {
    const a = (out[s(r['item_code'])] ??= { actual: 0, reserved: 0, available: 0, projected: 0, warehouses: [] })
    a.actual += n(r['actual_qty'])
    a.reserved += n(r['reserved_qty'])
    a.projected += n(r['projected_qty'])
    a.warehouses.push({ warehouse: s(r['warehouse']), actual: n(r['actual_qty']), reserved: n(r['reserved_qty']) })
  }
  for (const a of Object.values(out)) a.available = Math.max(0, a.actual - a.reserved)
  return out
}

// ------------------------------------------------------------------ interactions (Frappe comments)

export interface Interaction {
  name: string
  content: string
  by: string
  when: string
}

/** The record's own timeline (Frappe docinfo), so whoever may read the record may read its notes. */
export async function listInteractions(c: FrappeClient, doctype: string, name: string, signal?: AbortSignal): Promise<Interaction[]> {
  const res = await c.request<{ docinfo?: { comments?: Row[] } }>('GET', '/api/method/frappe.desk.form.load.get_docinfo', { query: { doctype, name }, ...(signal ? { signal } : {}) })
  const rows = (res.docinfo?.comments ?? []).filter((r) => r['comment_type'] === 'Comment')
  return rows
    .map((r) => ({ name: s(r['name']), content: s(r['content']).replace(/<[^>]*>/g, '').trim(), by: s(r['comment_email']) || s(r['owner']), when: s(r['creation']) }))
    .sort((a, b) => b.when.localeCompare(a.when))
}

/** Records a call, visit or note on the customer or enquiry, using Frappe's own comment timeline. */
export async function addInteraction(c: FrappeClient, doctype: string, name: string, text: string, user: string): Promise<void> {
  const content = text.trim()
  if (!content) throw new ApiError('validation', 'Write what happened first.')
  await c.call('frappe.desk.form.utils.add_comment', { reference_doctype: doctype, reference_name: name, content, comment_email: user, comment_by: user }, 'POST')
}

// ------------------------------------------------------------------ sales overview

export interface SalesOverview {
  enquiries: Metric<{ open: number; recent: { name: string; lead_name: string; organization: string; status: string; modified: string }[] }>
  deals: Metric<{ open: number; value: number }>
  quotations: Metric<{ drafts: { name: string; party: string; total: number; modified: string }[]; open: { name: string; party: string; total: number; date: string; valid_till: string }[]; openValue: number }>
  orders: Metric<{ name: string; customer: string; total: number; delivered: number; due: string }[]>
}

/** "Mine" = assigned to or created by the signed-in user; otherwise everything the role may read. */
export async function loadSalesOverview(c: FrappeClient, user: string, mine: boolean, signal?: AbortSignal): Promise<SalesOverview> {
  const own = (field: string): FilterTuple[] => (mine ? [[field, '=', user]] : [])
  const [enquiries, deals, quotations, orders] = await Promise.all([
    metric(async () => {
      const filters: FilterTuple[] = [['converted', '=', 0], ...own('lead_owner')]
      const [open, recent] = await Promise.all([
        c.count('CRM Lead', filters, [], signal),
        c.list<Row>('CRM Lead', { fields: ['name', 'lead_name', 'organization', 'status', 'modified'], filters, orderBy: 'modified desc', pageLength: 6 }, signal),
      ])
      return { open, recent: recent.map((r) => ({ name: s(r['name']), lead_name: s(r['lead_name']), organization: s(r['organization']), status: s(r['status']), modified: s(r['modified']) })) }
    }),
    metric(async () => {
      const rows = await c.list<Row>('CRM Deal', { fields: [{ SUM: 'deal_value', as: 'v' }, { COUNT: 'name', as: 'n' }], filters: [['status', 'not in', ['Won', 'Lost']], ...own('deal_owner')], pageLength: 1 }, signal)
      return { open: n(rows[0]?.['n']), value: n(rows[0]?.['v']) }
    }),
    metric(async () => {
      const [drafts, open] = await Promise.all([
        c.list<Row>('Quotation', { fields: ['name', 'party_name', 'grand_total', 'modified'], filters: [['docstatus', '=', 0], ...own('owner')], orderBy: 'modified desc', pageLength: 8 }, signal),
        c.list<Row>('Quotation', { fields: ['name', 'party_name', 'grand_total', 'transaction_date', 'valid_till'], filters: [['docstatus', '=', 1], ['status', '=', 'Open'], ...own('owner')], orderBy: 'valid_till asc', pageLength: 8 }, signal),
      ])
      return {
        drafts: drafts.map((r) => ({ name: s(r['name']), party: s(r['party_name']), total: n(r['grand_total']), modified: s(r['modified']) })),
        open: open.map((r) => ({ name: s(r['name']), party: s(r['party_name']), total: n(r['grand_total']), date: s(r['transaction_date']), valid_till: s(r['valid_till']) })),
        openValue: open.reduce((t, r) => t + n(r['grand_total']), 0),
      }
    }),
    metric(async () => {
      const rows = await c.list<Row>('Sales Order', { fields: ['name', 'customer', 'grand_total', 'per_delivered', 'delivery_date'], filters: [['docstatus', '=', 1], ['status', 'in', ['To Deliver and Bill', 'To Deliver']], ...own('owner')], orderBy: 'delivery_date asc', pageLength: 8 }, signal)
      return rows.map((r) => ({ name: s(r['name']), customer: s(r['customer']), total: n(r['grand_total']), delivered: n(r['per_delivered']), due: s(r['delivery_date']) }))
    }),
  ])
  return { enquiries, deals, quotations, orders }
}

export interface PartyOption {
  name: string
  label: string
}

export async function contactsAndAddresses(c: FrappeClient, customer: string, signal?: AbortSignal): Promise<{ contacts: PartyOption[]; addresses: PartyOption[] }> {
  const linked: FilterTuple[] = [['Dynamic Link', 'link_doctype', '=', 'Customer'], ['Dynamic Link', 'link_name', '=', customer]]
  const [contacts, addresses] = await Promise.all([
    c.list<Row>('Contact', { fields: ['name', 'first_name', 'last_name', 'email_id'], filters: linked, pageLength: 50 }, signal).catch(() => [] as Row[]),
    c.list<Row>('Address', { fields: ['name', 'address_title', 'city', 'state'], filters: linked, pageLength: 50 }, signal).catch(() => [] as Row[]),
  ])
  return {
    contacts: contacts.map((r) => ({ name: s(r['name']), label: [s(r['first_name']), s(r['last_name'])].filter(Boolean).join(' ') || s(r['name']) })),
    addresses: addresses.map((r) => ({ name: s(r['name']), label: [s(r['address_title']), s(r['city']), s(r['state'])].filter(Boolean).join(', ') || s(r['name']) })),
  }
}

export async function searchCustomers(c: FrappeClient, term: string, signal?: AbortSignal): Promise<PartyOption[]> {
  const like = `%${term.trim()}%`
  const rows = await c.list<Row>('Customer', { fields: ['name', 'customer_name'], filters: [['disabled', '=', 0]], orFilters: [['name', 'like', like], ['customer_name', 'like', like]], pageLength: 10 }, signal)
  return rows.map((r) => ({ name: s(r['name']), label: s(r['customer_name']) || s(r['name']) }))
}
