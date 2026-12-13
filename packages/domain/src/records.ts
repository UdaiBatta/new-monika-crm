import { ApiError, type FilterTuple, type FrappeClient } from '@monika/api-client'
import { z } from 'zod'
import { listPage, parseRows, type ListQuery, type ListSpec, type Page } from './paging'

const text = z.string().nullable().optional()
const num = z.number().nullable().optional()
const flag = z.union([z.number(), z.boolean()]).nullable().optional()

// ------------------------------------------------------------------ customers (ERPNext)
export const customerRowSchema = z.object({
  name: z.string(),
  customer_name: z.string(),
  customer_type: text,
  customer_group: text,
  territory: text,
  mobile_no: text,
  email_id: text,
  disabled: flag,
  modified: z.string(),
})
export type CustomerRow = z.infer<typeof customerRowSchema>

export const customerSpec: ListSpec<CustomerRow> = {
  doctype: 'Customer',
  fields: ['name', 'customer_name', 'customer_type', 'customer_group', 'territory', 'mobile_no', 'email_id', 'disabled', 'modified'],
  schema: customerRowSchema,
  searchFields: ['name', 'customer_name', 'mobile_no', 'email_id'],
  sortable: ['customer_name', 'customer_group', 'territory', 'modified'],
  defaultSort: { field: 'modified', dir: 'desc' },
}
export const listCustomers = (c: FrappeClient, q: ListQuery, signal?: AbortSignal): Promise<Page<CustomerRow>> => listPage(c, customerSpec, q, signal)

export const customerDetailSchema = customerRowSchema.extend({
  default_currency: text,
  default_price_list: text,
  payment_terms: text,
  tax_id: text,
  gstin: text,
  gst_category: text,
  website: text,
  creation: text,
})
export type CustomerDetail = z.infer<typeof customerDetailSchema>

export async function getCustomer(c: FrappeClient, name: string, signal?: AbortSignal): Promise<CustomerDetail> {
  const raw = await c.get<unknown>('Customer', name, signal)
  const parsed = customerDetailSchema.safeParse(raw)
  if (!parsed.success) throw new ApiError('invalid_response', 'The customer record could not be read.', undefined, parsed.error.issues)
  return parsed.data
}

const linkedTo = (doctype: string, name: string): FilterTuple[] => [
  ['Dynamic Link', 'link_doctype', '=', doctype],
  ['Dynamic Link', 'link_name', '=', name],
]

export const addressSchema = z.object({
  name: z.string(),
  address_title: text,
  address_type: text,
  address_line1: text,
  city: text,
  state: text,
  pincode: text,
  gstin: text,
  gst_category: text,
})
export type AddressRow = z.infer<typeof addressSchema>

export async function listCustomerAddresses(c: FrappeClient, customer: string, signal?: AbortSignal): Promise<AddressRow[]> {
  const rows = await c.list<unknown>('Address', { fields: ['name', 'address_title', 'address_type', 'address_line1', 'city', 'state', 'pincode', 'gstin', 'gst_category'], filters: linkedTo('Customer', customer), pageLength: 50 }, signal)
  return parseRows(addressSchema, rows, 'address')
}

export const contactSchema = z.object({ name: z.string(), first_name: text, last_name: text, email_id: text, mobile_no: text, phone: text, designation: text })
export type ContactRow = z.infer<typeof contactSchema>

export async function listCustomerContacts(c: FrappeClient, customer: string, signal?: AbortSignal): Promise<ContactRow[]> {
  const rows = await c.list<unknown>('Contact', { fields: ['name', 'first_name', 'last_name', 'email_id', 'mobile_no', 'phone', 'designation'], filters: linkedTo('Customer', customer), pageLength: 50 }, signal)
  return parseRows(contactSchema, rows, 'contact')
}

export const salesOrderRowSchema = z.object({ name: z.string(), transaction_date: text, grand_total: num, status: text, per_delivered: num, per_billed: num })
export type SalesOrderRow = z.infer<typeof salesOrderRowSchema>

export async function listCustomerOrders(c: FrappeClient, customer: string, signal?: AbortSignal): Promise<SalesOrderRow[]> {
  const rows = await c.list<unknown>('Sales Order', { fields: ['name', 'transaction_date', 'grand_total', 'status', 'per_delivered', 'per_billed'], filters: [['customer', '=', customer], ['docstatus', '=', 1]], orderBy: 'transaction_date desc', pageLength: 20 }, signal)
  return parseRows(salesOrderRowSchema, rows, 'sales order')
}

export const salesInvoiceRowSchema = z.object({ name: z.string(), posting_date: text, grand_total: num, outstanding_amount: num, status: text })
export type SalesInvoiceRow = z.infer<typeof salesInvoiceRowSchema>

export async function listCustomerInvoices(c: FrappeClient, customer: string, signal?: AbortSignal): Promise<SalesInvoiceRow[]> {
  const rows = await c.list<unknown>('Sales Invoice', { fields: ['name', 'posting_date', 'grand_total', 'outstanding_amount', 'status'], filters: [['customer', '=', customer], ['docstatus', '=', 1]], orderBy: 'posting_date desc', pageLength: 20 }, signal)
  return parseRows(salesInvoiceRowSchema, rows, 'sales invoice')
}

// ------------------------------------------------------------------ enquiries = Frappe CRM leads
export const leadRowSchema = z.object({
  custom_me_kind: text,
  custom_me_stage: text,
  custom_me_hold: flag,
  custom_me_review: text,
  custom_me_request: text,
  name: z.string(),
  lead_name: text,
  organization: text,
  email: text,
  mobile_no: text,
  status: text,
  lead_owner: text,
  source: text,
  territory: text,
  converted: flag,
  modified: z.string(),
})
export type LeadRow = z.infer<typeof leadRowSchema>

export const leadSpec: ListSpec<LeadRow> = {
  doctype: 'CRM Lead',
  fields: ['name', 'lead_name', 'organization', 'email', 'mobile_no', 'status', 'lead_owner', 'source', 'territory', 'converted', 'modified',
    'custom_me_kind', 'custom_me_stage', 'custom_me_hold', 'custom_me_review', 'custom_me_request'],
  schema: leadRowSchema,
  searchFields: ['name', 'lead_name', 'organization', 'email', 'mobile_no', 'custom_me_request'],
  sortable: ['lead_name', 'organization', 'status', 'modified'],
  defaultSort: { field: 'modified', dir: 'desc' },
}
export const listLeads = (c: FrappeClient, q: ListQuery, signal?: AbortSignal): Promise<Page<LeadRow>> => listPage(c, leadSpec, q, signal)

// ------------------------------------------------------------------ opportunities = Frappe CRM deals
export const dealRowSchema = z.object({
  name: z.string(),
  organization: text,
  lead_name: text,
  status: text,
  deal_value: num,
  currency: text,
  probability: num,
  expected_closure_date: text,
  deal_owner: text,
  modified: z.string(),
})
export type DealRow = z.infer<typeof dealRowSchema>

export const dealSpec: ListSpec<DealRow> = {
  doctype: 'CRM Deal',
  fields: ['name', 'organization', 'lead_name', 'status', 'deal_value', 'currency', 'probability', 'expected_closure_date', 'deal_owner', 'modified'],
  schema: dealRowSchema,
  searchFields: ['name', 'organization', 'lead_name', 'status'],
  sortable: ['organization', 'status', 'deal_value', 'expected_closure_date', 'modified'],
  defaultSort: { field: 'modified', dir: 'desc' },
}
export const listDeals = (c: FrappeClient, q: ListQuery, signal?: AbortSignal): Promise<Page<DealRow>> => listPage(c, dealSpec, q, signal)

// ------------------------------------------------------------------ products and stock
export const itemRowSchema = z.object({
  name: z.string(),
  item_code: z.string(),
  item_name: text,
  item_group: text,
  brand: text,
  stock_uom: text,
  has_serial_no: flag,
  disabled: flag,
  standard_rate: num,
  modified: z.string(),
})
export type ItemRow = z.infer<typeof itemRowSchema>

export const itemSpec: ListSpec<ItemRow> = {
  doctype: 'Item',
  fields: ['name', 'item_code', 'item_name', 'item_group', 'brand', 'stock_uom', 'has_serial_no', 'disabled', 'standard_rate', 'modified'],
  schema: itemRowSchema,
  searchFields: ['name', 'item_code', 'item_name', 'brand', 'item_group'],
  sortable: ['item_code', 'item_name', 'item_group', 'brand', 'modified'],
  defaultSort: { field: 'item_code', dir: 'asc' },
}
export const listItems = (c: FrappeClient, q: ListQuery, signal?: AbortSignal): Promise<Page<ItemRow>> => listPage(c, itemSpec, q, signal)

export interface StockLevel {
  onHand: number
  reserved: number
}

const binSchema = z.object({ item_code: z.string(), actual_qty: num, reserved_qty: num })

/** Stock per item across warehouses, computed from the Bin table for just the items on screen. */
export async function stockForItems(c: FrappeClient, itemCodes: readonly string[], signal?: AbortSignal): Promise<Record<string, StockLevel>> {
  const out: Record<string, StockLevel> = {}
  for (const code of itemCodes) out[code] = { onHand: 0, reserved: 0 }
  if (!itemCodes.length) return out
  const rows = parseRows(binSchema, await c.list<unknown>('Bin', { fields: ['item_code', 'actual_qty', 'reserved_qty'], filters: [['item_code', 'in', itemCodes]], pageLength: 5000 }, signal), 'stock')
  for (const r of rows) {
    const level = (out[r.item_code] ??= { onHand: 0, reserved: 0 })
    level.onHand += r.actual_qty ?? 0
    level.reserved += r.reserved_qty ?? 0
  }
  return out
}
