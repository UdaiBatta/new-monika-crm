import { ApiError, type FrappeClient } from '@monika/api-client'

/**
 * Document lifecycle shared by every ERPNext transaction (quotation, orders, receipts, invoices, payments):
 * draft → submit (final) → cancel → amend (a new draft named …-1, linked by `amended_from`). ERPNext enforces every
 * rule (permissions, stock, accounting); the app only calls its methods and shows what it answers.
 */

type Row = Record<string, unknown>
const s = (v: unknown) => (typeof v === 'string' ? v : '')

export async function submitDoc(c: FrappeClient, doctype: string, name: string): Promise<Row> {
  const doc = await c.get<Row>(doctype, name)
  return c.call<Row>('frappe.client.submit', { doc }, 'POST')
}

export async function cancelDoc(c: FrappeClient, doctype: string, name: string): Promise<void> {
  await c.call('frappe.client.cancel', { doctype, name }, 'POST')
}

const SYSTEM = ['name', 'docstatus', 'creation', 'modified', 'owner', 'modified_by', 'idx', 'status', 'amended_from', 'parent', 'parentfield', 'parenttype']
const strip = (r: Row) => Object.fromEntries(Object.entries(r).filter(([k]) => !SYSTEM.includes(k)))

/** ERPNext's amend: a copy of the cancelled document, as a new draft linked to it. Returns the new draft. */
export async function amendDoc(c: FrappeClient, doctype: string, cancelledName: string): Promise<Row> {
  const old = await c.get<Row>(doctype, cancelledName)
  if (old['docstatus'] !== 2) throw new ApiError('validation', 'Only a cancelled document can be amended. Cancel it first.')
  const copy: Row = { ...strip(old), amended_from: cancelledName }
  for (const [k, v] of Object.entries(old)) if (Array.isArray(v)) copy[k] = (v as Row[]).map(strip)
  return (await c.request<{ data: Row }>('POST', `/api/resource/${encodeURIComponent(doctype)}`, { body: copy })).data
}

/**
 * Creates (no name) or updates a draft and returns ERPNext's version of it. `opened` is the record's `modified`
 * stamp when the user opened it: ERPNext then refuses the save (TimestampMismatchError → a "conflict" error) if anyone
 * saved in between, so nobody silently overwrites someone else's change. Updates must pass it.
 */
export async function saveDraft(c: FrappeClient, doctype: string, name: string | undefined, body: Row, opened?: string, allowDuplicate = false): Promise<Row> {
  const path = `/api/resource/${encodeURIComponent(doctype)}`
  if (!name && allowDuplicate) return insertAllowingDuplicate(c, doctype, body)
  if (!name) return (await c.request<{ data: Row }>('POST', path, { body })).data
  return (await c.request<{ data: Row }>('PUT', `${path}/${encodeURIComponent(name)}`, { body: opened ? { ...body, modified: opened } : body })).data
}

/**
 * The server refuses a second enquiry, customer or supplier with the same email, phone or GSTIN, and a repeated
 * purchase request (backend/apps/monika_erp/duplicates.py). Only the owner (System Manager) may create one on purpose.
 */
/** The server refused this because the same record already exists (the owner may still create it on purpose). */
export const isDuplicateRefusal = (e: unknown) => e instanceof ApiError && JSON.stringify(e.details ?? '').includes('DuplicateRecordError')

export async function insertAllowingDuplicate(c: FrappeClient, doctype: string, body: Row): Promise<Row> {
  try {
    return await c.call<Row>('monika_erp.duplicates.insert_allowing_duplicate', { doc: JSON.stringify({ ...body, doctype }) }, 'POST')
  } catch (e) {
    if (e instanceof ApiError && e.code === 'forbidden') throw new ApiError('forbidden', 'Only the owner can create a second record with the same details. Open the existing one instead.', e.status, e.details)
    throw e
  }
}

/**
 * ERPNext picks a GST template for the place of supply but does not add its rows over the API; add the template's
 * rows (or clear them when no template is wanted) so that ERPNext itself calculates the tax amounts and totals.
 */
export async function applyTaxTemplate(c: FrappeClient, doctype: string, doc: Row, templateDoctype: string, wanted?: string): Promise<Row> {
  const template = wanted ?? s(doc['taxes_and_charges'])
  const hasRows = Array.isArray(doc['taxes']) && (doc['taxes'] as unknown[]).length > 0
  const name = encodeURIComponent(s(doc['name']))
  const stamp = { modified: s(doc['modified']) } // the version this save just produced
  if (!template) return hasRows && wanted === '' ? (await c.request<{ data: Row }>('PUT', `/api/resource/${encodeURIComponent(doctype)}/${name}`, { body: { taxes_and_charges: '', taxes: [], ...stamp } })).data : doc
  if (hasRows && template === s(doc['taxes_and_charges'])) return doc
  const rows = await c.call<Row[]>('erpnext.controllers.accounts_controller.get_taxes_and_charges', { master_doctype: templateDoctype, master_name: template }, 'POST')
  return (await c.request<{ data: Row }>('PUT', `/api/resource/${encodeURIComponent(doctype)}/${name}`, { body: { taxes_and_charges: template, taxes: Array.isArray(rows) ? rows : [], ...stamp } })).data
}

export interface LedgerRow {
  account: string
  party: string
  debit: number
  credit: number
  posting_date: string
}

/** The accounting entries a submitted document posted (read-only, from ERPNext's general ledger). */
export async function ledgerEntries(c: FrappeClient, voucherType: string, voucherNo: string, signal?: AbortSignal): Promise<LedgerRow[]> {
  const rows = await c.list<Row>('GL Entry', { fields: ['account', 'party', 'debit', 'credit', 'posting_date'], filters: [['voucher_type', '=', voucherType], ['voucher_no', '=', voucherNo], ['is_cancelled', '=', 0]], orderBy: 'creation asc', pageLength: 200 }, signal)
  return rows.map((r) => ({ account: s(r['account']), party: s(r['party']), debit: Number(r['debit'] ?? 0), credit: Number(r['credit'] ?? 0), posting_date: s(r['posting_date']) }))
}
