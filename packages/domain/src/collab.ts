import { ApiError, type FilterTuple, type FrappeClient } from '@monika/api-client'
import { saveDraft } from './transactions'

/**
 * Working on the same records as colleagues:
 *  - presence: who else has a record open right now (and whether they are editing), and who saved it last.
 *    Served by the project's own Frappe app (backend/apps/monika_erp, heartbeats kept only in Redis).
 *  - recent changes: Frappe's version history of the record (who changed which field, from what to what).
 *  - duplicates: existing enquiries, customers or suppliers that look like the one being created.
 */

type Row = Record<string, unknown>
const s = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v))

export interface Viewer {
  user: string
  name: string
  editing: boolean
  seconds: number
}

export interface Presence {
  viewers: Viewer[]
  modified: string
  modified_by: string
  modified_by_name: string
}

export const heartbeat = (c: FrappeClient, doctype: string, name: string, editing: boolean) => c.call<Presence>('monika_erp.api.presence', { doctype, name, editing: editing ? 1 : 0 }, 'POST')
export const leaveRecord = (c: FrappeClient, doctype: string, name: string) => c.call<void>('monika_erp.api.leave', { doctype, name }, 'POST')

/** Frappe stores `modified` with microseconds; the API may return it with or without them. */
export const sameVersion = (a: string, b: string) => a.slice(0, 19) === b.slice(0, 19) && (a.length < 20 || b.length < 20 || a === b)

export interface Change {
  by: string
  when: string
  lines: string[] // "Organisation: Alpha → Beta", "Items: 1 row added"
}

const label = (field: string) => field.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase())
const short = (v: unknown) => {
  const t = s(v).replace(/<[^>]*>/g, '').trim()
  return t === '' ? '(empty)' : t.length > 40 ? `${t.slice(0, 40)}…` : t
}

/** The record's last changes from Frappe's version history (readable by whoever may read the record). */
export async function recentChanges(c: FrappeClient, doctype: string, name: string, signal?: AbortSignal): Promise<Change[]> {
  const res = await c.request<{ docinfo?: { versions?: Row[] } }>('GET', '/api/method/frappe.desk.form.load.get_docinfo', { query: { doctype, name }, ...(signal ? { signal } : {}) })
  return (res.docinfo?.versions ?? []).slice(0, 10).map((v) => {
    let data: Row = {}
    try {
      data = JSON.parse(s(v['data'])) as Row
    } catch {
      /* unreadable entry: shown without detail */
    }
    const list = (k: string) => (Array.isArray(data[k]) ? (data[k] as unknown[][]) : [])
    const lines = [
      ...list('changed').filter(([f]) => f !== 'modified').map(([f, a, b]) => `${label(s(f))}: ${short(a)} → ${short(b)}`),
      ...Object.entries(list('added').reduce<Record<string, number>>((m, [t]) => ((m[s(t)] = (m[s(t)] ?? 0) + 1), m), {})).map(([t, n]) => `${label(t)}: ${n} row${n > 1 ? 's' : ''} added`),
      ...Object.entries(list('removed').reduce<Record<string, number>>((m, [t]) => ((m[s(t)] = (m[s(t)] ?? 0) + 1), m), {})).map(([t, n]) => `${label(t)}: ${n} row${n > 1 ? 's' : ''} removed`),
      ...list('row_changed').map(([t, idx, , fields]) => `${label(s(t))} row ${s(idx)}: ${(Array.isArray(fields) ? (fields as unknown[][]) : []).map(([f, a, b]) => `${label(s(f))} ${short(a)} → ${short(b)}`).join(', ')}`),
    ]
    return { by: s(v['owner']), when: s(v['creation']), lines: lines.length ? lines : ['Saved'] }
  })
}

// ------------------------------------------------------------------ duplicates

export interface DuplicateHit {
  doctype: string
  name: string
  title: string
  detail: string
  reason: string
}

export interface PartyHints {
  name?: string // person or organisation name
  organization?: string
  email?: string
  phone?: string
  gstin?: string
}

const digits = (p: string) => p.replace(/\D/g, '').slice(-10)
/** LIKE pattern for the digits with anything (spaces, dashes) in between: '+91 98765-43210' still matches. */
const phoneLike = (d: string) => `%${d.split('').join('%')}`

/** Existing records that look like the one about to be created. Only what the user may read is searched. */
export async function findDuplicates(c: FrappeClient, doctype: 'CRM Lead' | 'Customer' | 'Supplier', h: PartyHints, signal?: AbortSignal): Promise<DuplicateHit[]> {
  const email = h.email?.trim().toLowerCase() ?? ''
  const phone = digits(h.phone ?? '')
  const gstin = h.gstin?.trim().toUpperCase() ?? ''
  const org = (h.organization ?? h.name ?? '').trim()
  const or: FilterTuple[] = []
  const add = (field: string, op: string, value: string) => or.push([field, op, value] as FilterTuple)
  if (doctype === 'CRM Lead') {
    if (email) add('email', '=', email)
    if (phone.length >= 8) add('mobile_no', 'like', phoneLike(phone))
    if (org.length >= 3) add('organization', 'like', `%${org}%`)
  } else {
    const nameField = doctype === 'Customer' ? 'customer_name' : 'supplier_name'
    if (org.length >= 3) add(nameField, 'like', `%${org}%`)
    if (gstin.length === 15) add('gstin', '=', gstin)
    if (email && doctype === 'Customer') add('email_id', '=', email)
    if (phone.length >= 8 && doctype === 'Customer') add('mobile_no', 'like', phoneLike(phone))
  }
  if (!or.length) return []
  const fields = doctype === 'CRM Lead' ? ['name', 'lead_name', 'organization', 'email', 'mobile_no', 'status'] : doctype === 'Customer' ? ['name', 'customer_name', 'gstin', 'email_id', 'mobile_no'] : ['name', 'supplier_name', 'gstin']
  const rows = await c.list<Row>(doctype, { fields, orFilters: or, pageLength: 10 }, signal)
  return rows.flatMap((r) => {
    const reasons = [
      email && s(r['email'] ?? r['email_id']).toLowerCase() === email ? 'same email' : '',
      phone.length >= 8 && digits(s(r['mobile_no'])) === phone ? 'same phone' : '',
      gstin && s(r['gstin']).toUpperCase() === gstin ? 'same GSTIN' : '',
      org.length >= 3 && s(r['organization'] ?? r['customer_name'] ?? r['supplier_name']).toLowerCase().includes(org.toLowerCase()) ? 'similar name' : '',
    ].filter(Boolean)
    const title = s(r['lead_name'] ?? r['customer_name'] ?? r['supplier_name']) || s(r['name'])
    const detail = [s(r['organization']), s(r['email'] ?? r['email_id']), s(r['mobile_no']), s(r['gstin']), s(r['status'])].filter(Boolean).join(' · ')
    // the loose LIKE may match more than the exact checks above; keep only real matches
    return reasons.length ? [{ doctype, name: s(r['name']), title, detail, reason: reasons.join(', ') }] : []
  })
}

export interface NewEnquiry {
  lead_owner?: string
  request?: string
  first_name: string
  last_name?: string
  organization?: string
  email?: string
  mobile_no?: string
}

export async function createEnquiry(c: FrappeClient, e: NewEnquiry, allowDuplicate = false): Promise<string> {
  if (!e.first_name.trim()) throw new ApiError('validation', "Enter the contact's first name.")
  if (!e.email?.trim() && !e.mobile_no?.trim()) throw new ApiError('validation', 'Enter an email or a phone number, so the enquiry can be followed up (and duplicates found).')
  const body = { first_name: e.first_name.trim(), last_name: e.last_name?.trim() || null, organization: e.organization?.trim() || null, email: e.email?.trim().toLowerCase() || null, mobile_no: e.mobile_no?.trim() || null }
  return s((await saveDraft(c, 'CRM Lead', undefined, {
    ...body, lead_owner: e.lead_owner, custom_me_request: e.request?.trim(),
  }, undefined, allowDuplicate))['name'])
}

export interface DuplicateGroup {
  doctype: string
  reason: string
  key: string
  names: string[]
}

/** Records already in the system that share an email, phone or GSTIN: for the owner to review and merge. */
export async function possibleDuplicates(c: FrappeClient, signal?: AbortSignal): Promise<DuplicateGroup[]> {
  const groups: DuplicateGroup[] = []
  const scan = async (doctype: string, field: string, reason: string, normalise: (v: string) => string) => {
    const rows = await c.list<Row>(doctype, { fields: ['name', field], filters: [[field, 'is', 'set']], pageLength: 0 }, signal).catch(() => [] as Row[])
    const map = new Map<string, string[]>()
    for (const r of rows) {
      const k = normalise(s(r[field]))
      if (k) map.set(k, [...(map.get(k) ?? []), s(r['name'])])
    }
    for (const [key, names] of map) if (names.length > 1) groups.push({ doctype, reason, key, names })
  }
  await Promise.all([
    scan('CRM Lead', 'email', 'same email', (v) => v.trim().toLowerCase()),
    scan('CRM Lead', 'mobile_no', 'same phone', (v) => (digits(v).length >= 8 ? digits(v) : '')),
    scan('Customer', 'gstin', 'same GSTIN', (v) => v.trim().toUpperCase()),
    scan('Supplier', 'gstin', 'same GSTIN', (v) => v.trim().toUpperCase()),
  ])
  return groups.sort((a, b) => a.doctype.localeCompare(b.doctype) || b.names.length - a.names.length)
}
