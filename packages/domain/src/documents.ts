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

// ---- more lists used by the workspace modules
const flag = z.union([z.number(), z.boolean()]).nullable().optional()

function spec<T>(doctype: string, schema: z.ZodType<T>, fields: string[], searchFields: string[], sortable: string[], defaultSort: { field: string; dir: 'asc' | 'desc' }): ListSpec<T> {
  return { doctype, schema, fields, searchFields, sortable, defaultSort }
}

export const supplierRowSchema = z.object({ name: z.string(), supplier_name: text, supplier_group: text, country: text, disabled: flag, modified: z.string() })
export type SupplierRow = z.infer<typeof supplierRowSchema>
export const supplierSpec = spec('Supplier', supplierRowSchema, ['name', 'supplier_name', 'supplier_group', 'country', 'disabled', 'modified'], ['name', 'supplier_name'], ['supplier_name', 'supplier_group', 'modified'], { field: 'supplier_name', dir: 'asc' })

export const purchaseReceiptRowSchema = z.object({ name: z.string(), supplier: text, supplier_name: text, posting_date: text, grand_total: num, status: text, docstatus: num, modified: z.string() })
export type PurchaseReceiptRow = z.infer<typeof purchaseReceiptRowSchema>
export const purchaseReceiptSpec = spec('Purchase Receipt', purchaseReceiptRowSchema, ['name', 'supplier', 'supplier_name', 'posting_date', 'grand_total', 'status', 'docstatus', 'modified'], ['name', 'supplier', 'supplier_name'], ['name', 'posting_date', 'grand_total', 'status', 'modified'], { field: 'posting_date', dir: 'desc' })

export const purchaseInvoiceRowSchema = z.object({ name: z.string(), supplier: text, supplier_name: text, posting_date: text, due_date: text, grand_total: num, outstanding_amount: num, status: text, modified: z.string() })
export type PurchaseInvoiceRow = z.infer<typeof purchaseInvoiceRowSchema>
export const purchaseInvoiceSpec = spec('Purchase Invoice', purchaseInvoiceRowSchema, ['name', 'supplier', 'supplier_name', 'posting_date', 'due_date', 'grand_total', 'outstanding_amount', 'status', 'modified'], ['name', 'supplier', 'supplier_name'], ['name', 'posting_date', 'due_date', 'grand_total', 'outstanding_amount', 'status', 'modified'], { field: 'due_date', dir: 'asc' })

export const paymentRowSchema = z.object({ name: z.string(), payment_type: text, party_type: text, party: text, party_name: text, posting_date: text, paid_amount: num, mode_of_payment: text, status: text, docstatus: num, modified: z.string() })
export type PaymentRow = z.infer<typeof paymentRowSchema>
export const paymentSpec = spec('Payment Entry', paymentRowSchema, ['name', 'payment_type', 'party_type', 'party', 'party_name', 'posting_date', 'paid_amount', 'mode_of_payment', 'status', 'docstatus', 'modified'], ['name', 'party', 'party_name'], ['name', 'posting_date', 'paid_amount', 'status', 'modified'], { field: 'posting_date', dir: 'desc' })

export const serialRowSchema = z.object({ name: z.string(), item_code: text, item_name: text, warehouse: text, status: text, modified: z.string() })
export type SerialRow = z.infer<typeof serialRowSchema>
export const serialSpec = spec('Serial No', serialRowSchema, ['name', 'item_code', 'item_name', 'warehouse', 'status', 'modified'], ['name', 'item_code', 'item_name', 'warehouse'], ['name', 'item_code', 'status', 'modified'], { field: 'modified', dir: 'desc' })

export const stockMoveRowSchema = z.object({ name: z.string(), posting_date: text, posting_time: text, item_code: text, warehouse: text, actual_qty: num, qty_after_transaction: num, voucher_type: text, voucher_no: text, modified: z.string() })
export type StockMoveRow = z.infer<typeof stockMoveRowSchema>
export const stockMoveSpec = spec('Stock Ledger Entry', stockMoveRowSchema, ['name', 'posting_date', 'posting_time', 'item_code', 'warehouse', 'actual_qty', 'qty_after_transaction', 'voucher_type', 'voucher_no', 'modified'], ['item_code', 'warehouse', 'voucher_no'], ['posting_date', 'item_code', 'warehouse', 'modified'], { field: 'posting_date', dir: 'desc' })

export const todoRowSchema = z.object({ name: z.string(), description: text, status: text, date: text, priority: text, reference_type: text, reference_name: text, allocated_to: text, modified: z.string() })
export type TodoRow = z.infer<typeof todoRowSchema>
export const todoSpec = spec('ToDo', todoRowSchema, ['name', 'description', 'status', 'date', 'priority', 'reference_type', 'reference_name', 'allocated_to', 'modified'], ['description', 'reference_name'], ['date', 'priority', 'status', 'modified'], { field: 'date', dir: 'asc' })

export const notificationRowSchema = z.object({ name: z.string(), subject: text, type: text, document_type: text, document_name: text, read: flag, creation: text, modified: z.string() })
export type NotificationRow = z.infer<typeof notificationRowSchema>
export const notificationSpec = spec('Notification Log', notificationRowSchema, ['name', 'subject', 'type', 'document_type', 'document_name', 'read', 'creation', 'modified'], ['subject', 'document_name'], ['creation', 'modified'], { field: 'creation', dir: 'desc' })

export const listWith = <T>(s: ListSpec<T>) => (c: FrappeClient, q: ListQuery, signal?: AbortSignal): Promise<Page<T>> => listPage(c, s, q, signal)

export const materialRequestRowSchema = z.object({ name: z.string(), material_request_type: text, transaction_date: text, schedule_date: text, per_ordered: num, status: text, docstatus: num, modified: z.string() })
export type MaterialRequestRow = z.infer<typeof materialRequestRowSchema>
export const materialRequestSpec = spec('Material Request', materialRequestRowSchema, ['name', 'material_request_type', 'transaction_date', 'schedule_date', 'per_ordered', 'status', 'docstatus', 'modified'], ['name'], ['name', 'transaction_date', 'schedule_date', 'status', 'modified'], { field: 'schedule_date', dir: 'asc' })
