import { z } from 'zod'
import type { FrappeClient } from '@monika/api-client'
import { listPage, type ListQuery, type ListSpec, type Page } from './paging'

const text = z.string().nullable().optional()
const num = z.number().nullable().optional()

/** Sales and purchasing documents the owner drills into from the dashboard. Names are the ERPNext document names. */

export const quotationRowSchema = z.object({ name: z.string(), party_name: text, customer_name: text, transaction_date: text, valid_till: text, grand_total: num, status: text, docstatus: num, owner: text, modified: z.string() })
export type QuotationRow = z.infer<typeof quotationRowSchema>
export const quotationSpec: ListSpec<QuotationRow> = {
  doctype: 'Quotation',
  fields: ['name', 'party_name', 'customer_name', 'transaction_date', 'valid_till', 'grand_total', 'status', 'docstatus', 'owner', 'modified'],
  schema: quotationRowSchema,
  searchFields: ['name', 'party_name', 'customer_name'],
  sortable: ['name', 'transaction_date', 'grand_total', 'status', 'modified'],
  defaultSort: { field: 'transaction_date', dir: 'desc' },
}
export const listQuotations = (c: FrappeClient, q: ListQuery, signal?: AbortSignal): Promise<Page<QuotationRow>> => listPage(c, quotationSpec, q, signal)

export const salesOrderListSchema = z.object({ name: z.string(), customer: text, customer_name: text, transaction_date: text, delivery_date: text, grand_total: num, status: text, per_delivered: num, per_billed: num, modified: z.string() })
export type SalesOrderListRow = z.infer<typeof salesOrderListSchema>
export const salesOrderSpec: ListSpec<SalesOrderListRow> = {
  doctype: 'Sales Order',
  fields: ['name', 'customer', 'customer_name', 'transaction_date', 'delivery_date', 'grand_total', 'status', 'per_delivered', 'per_billed', 'modified'],
  schema: salesOrderListSchema,
  searchFields: ['name', 'customer', 'customer_name'],
  sortable: ['name', 'transaction_date', 'delivery_date', 'grand_total', 'status', 'modified'],
  defaultSort: { field: 'delivery_date', dir: 'asc' },
}
export const listSalesOrders = (c: FrappeClient, q: ListQuery, signal?: AbortSignal): Promise<Page<SalesOrderListRow>> => listPage(c, salesOrderSpec, q, signal)

export const invoiceListSchema = z.object({ name: z.string(), customer: text, customer_name: text, posting_date: text, due_date: text, grand_total: num, outstanding_amount: num, status: text, modified: z.string() })
export type InvoiceListRow = z.infer<typeof invoiceListSchema>
export const salesInvoiceSpec: ListSpec<InvoiceListRow> = {
  doctype: 'Sales Invoice',
  fields: ['name', 'customer', 'customer_name', 'posting_date', 'due_date', 'grand_total', 'outstanding_amount', 'status', 'modified'],
  schema: invoiceListSchema,
  searchFields: ['name', 'customer', 'customer_name'],
  sortable: ['name', 'posting_date', 'due_date', 'grand_total', 'outstanding_amount', 'status', 'modified'],
  defaultSort: { field: 'due_date', dir: 'asc' },
}
export const listSalesInvoices = (c: FrappeClient, q: ListQuery, signal?: AbortSignal): Promise<Page<InvoiceListRow>> => listPage(c, salesInvoiceSpec, q, signal)

export const purchaseOrderListSchema = z.object({ name: z.string(), supplier: text, supplier_name: text, transaction_date: text, schedule_date: text, grand_total: num, status: text, per_received: num, per_billed: num, modified: z.string() })
export type PurchaseOrderListRow = z.infer<typeof purchaseOrderListSchema>
export const purchaseOrderSpec: ListSpec<PurchaseOrderListRow> = {
  doctype: 'Purchase Order',
  fields: ['name', 'supplier', 'supplier_name', 'transaction_date', 'schedule_date', 'grand_total', 'status', 'per_received', 'per_billed', 'modified'],
  schema: purchaseOrderListSchema,
  searchFields: ['name', 'supplier', 'supplier_name'],
  sortable: ['name', 'transaction_date', 'schedule_date', 'grand_total', 'status', 'modified'],
  defaultSort: { field: 'schedule_date', dir: 'asc' },
}
export const listPurchaseOrders = (c: FrappeClient, q: ListQuery, signal?: AbortSignal): Promise<Page<PurchaseOrderListRow>> => listPage(c, purchaseOrderSpec, q, signal)

export const deliveryNoteRowSchema = z.object({ name: z.string(), customer: text, customer_name: text, posting_date: text, grand_total: num, status: text, docstatus: num, modified: z.string() })
export type DeliveryNoteRow = z.infer<typeof deliveryNoteRowSchema>
export const deliveryNoteSpec: ListSpec<DeliveryNoteRow> = {
  doctype: 'Delivery Note',
  fields: ['name', 'customer', 'customer_name', 'posting_date', 'grand_total', 'status', 'docstatus', 'modified'],
  schema: deliveryNoteRowSchema,
  searchFields: ['name', 'customer', 'customer_name'],
  sortable: ['name', 'posting_date', 'grand_total', 'status', 'modified'],
  defaultSort: { field: 'modified', dir: 'desc' },
}
export const listDeliveryNotes = (c: FrappeClient, q: ListQuery, signal?: AbortSignal): Promise<Page<DeliveryNoteRow>> => listPage(c, deliveryNoteSpec, q, signal)
