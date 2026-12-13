// @vitest-environment node
/**
 * Runs the shared code against the REAL local backend (skipped unless MONIKA_LIVE_URL is set), because mocks cannot
 * tell us what Frappe v16 accepts. Needs the dev user from backend/dev-user.env and the client id from .env.local:
 *   set -a; . backend/dev-user.env; set +a
 *   MONIKA_LIVE_URL=http://127.0.0.1:8000 MONIKA_OAUTH_CLIENT_ID=... npm test --workspace @monika/desktop -- live
 */
import { describe, expect, it } from 'vitest'
import { updateWork, readWork } from '@monika/domain'
import { FrappeClient, PasswordSession, createFetchCredentials, type SecureStore } from '@monika/api-client'
import { insertAllowingDuplicate, isDuplicateRefusal, openRequestsFor, createEnquiry, findDuplicates, getQuotation, heartbeat, leaveRecord, possibleDuplicates, recentChanges, addPerson, generatePassword, listPeople, listWorkingGroups, setEnabled, setGroups, applyTaxTemplate, createRequirement, getPurchaseOrder, ledgerEntries, loadFinanceOverview, loadPurchasingOverview, paymentFor, purchaseInvoiceFrom, purchaseOrderFromRequirement, runReport, salesInvoiceFrom, savePurchaseOrder, saveSupplier, submitDoc, createStockDraft, openLines, serialHistory, serialsInStock, submitStockDocument, addInteraction, amendQuotation, availabilityFor, cancelQuotation, listInteractions, makeSalesOrder, saveQuotation, submitQuotation, itemActivity, linkedRecords, listCustomers, listDeals, listItems, listLeads, listDeliveryNotes, listSalesInvoices, listSalesOrders, loadDashboard, loadOwnerDashboard, lookupScanned, periodFor, stockForItems } from '@monika/domain'

const BASE = process.env['MONIKA_LIVE_URL']
const USER = process.env['MONIKA_DEV_USER'] ?? ''
const PASSWORD = process.env['MONIKA_DEV_PASSWORD'] ?? ''

const memory = (): SecureStore & { data: Map<string, string> } => {
  const data = new Map<string, string>()
  return { data, get: async (k) => data.get(k) ?? null, set: async (k, v) => void data.set(k, v), delete: async (k) => void data.delete(k) }
}

/**
 * This uses the shared fetch-based sign-in layer, the code the Android and iOS apps will run, against the real
 * server. (The Windows app does the same job in Rust.)
 */
describe.skipIf(!BASE)('live backend (Frappe v16)', () => {
  const sidKey = `sid::${BASE}`

  function platform() {
    const store = memory()
    return { store, ...createFetchCredentials({ fetch, store }) }
  }

  async function signedIn() {
    const p = platform()
    const session = new PasswordSession({ baseUrl: BASE!, auth: p.auth, transport: p.transport })
    await session.signIn(USER, PASSWORD)
    return { session, ...p, client: new FrappeClient({ baseUrl: BASE!, transport: p.transport, tokens: session }) }
  }

  it('signs in with username and password, restores, and sign-out ends the session on the server', async () => {
    const { session, store, auth, transport } = await signedIn()
    expect(session.getState()).toMatchObject({ status: 'signed-in', user: { email: USER } })
    const sid = store.data.get(sidKey)!
    expect([...store.data.keys()]).toEqual([sidKey]) // only the session id is kept, no password
    const again = new PasswordSession({ baseUrl: BASE!, auth, transport })
    expect(await again.restore()).toBe('restored')
    await again.signOut()
    expect(store.data.size).toBe(0)
    const afterwards = await fetch(`${BASE}/api/method/frappe.auth.get_logged_user`, { headers: { cookie: `sid=${sid}` } })
    expect(afterwards.status).toBe(401) // the old session id no longer works anywhere
  })

  it('tracks a synthetic enquiry on hold without losing the PO stage or accepting stale updates', async () => {
    const { client, session } = await signedIn()
    try {
      const email = 'synthetic-label-' + Date.now() + '@example.test'
      const name = await createEnquiry(client, { first_name: 'Synthetic Label Test', email, lead_owner: USER })
      const load = () => client.get<Record<string, unknown>>('CRM Lead', name)
      const before = await load()
      const work = { kind: 'Business enquiry', request: 'Synthetic panel', stage: 'PO received - delivery pending',
        hold: true, reason: 'Synthetic component delay', review: '2030-01-05' }
      await updateWork(client, name, String(before['modified']), work)
      const held = await load()
      expect(readWork(held)).toEqual(work)
      expect(held['status']).toEqual(before['status'])
      const filtered = await listLeads(client, { search: email, filters: [['custom_me_hold', '=', 1]], page: 1, pageSize: 5 })
      expect(filtered.rows[0]?.name).toBe(name)
      await expect(updateWork(client, name, String(before['modified']), { ...work, hold: false })).rejects.toMatchObject({ code: 'conflict' })
      expect(readWork(await load())).toEqual(work)
      await updateWork(client, name, String(held['modified']), { ...work, hold: false })
      expect(readWork(await load())).toEqual({ ...work, hold: false, reason: '', review: '' })
    } finally { await session.signOut() }
  }, 30000)

  it('refuses a wrong password', async () => {
    const p = platform()
    const session = new PasswordSession({ baseUrl: BASE!, auth: p.auth, transport: p.transport })
    await expect(session.signIn(USER, 'wrong-password')).rejects.toMatchObject({ code: 'unauthenticated', message: 'Incorrect username or password.' })
    expect(session.getState()).toEqual({ status: 'signed-out' })
    expect(p.store.data.size).toBe(0)
  })

  it('a session the server has ended is reported as expired', async () => {
    const { session, store, client } = await signedIn()
    await fetch(`${BASE}/api/method/logout`, { method: 'POST', headers: { cookie: `sid=${store.data.get(sidKey)}` } }) // revoked server-side
    await expect(client.list('Customer', { fields: ['name'] })).rejects.toMatchObject({ code: 'unauthenticated' })
    expect(session.getState()).toEqual({ status: 'signed-out', reason: 'expired' })
    expect(store.data.size).toBe(0)
  })

  it('writes work on this session without a CSRF token (Frappe issues none to API sessions) and respect permissions', async () => {
    const { client } = await signedIn()
    const made = await client.request<{ data: { name: string } }>('POST', '/api/resource/ToDo', { body: { description: 'auth-test (deleted again)' } })
    expect(made.data.name).toBeTruthy()
    await client.request('DELETE', `/api/resource/ToDo/${made.data.name}`)
    await expect(client.request('POST', '/api/resource/GL Entry', { body: {} })).rejects.toMatchObject({ code: 'forbidden' })
  })

  it('every list screen query is accepted by the server, with a total, and search works', async () => {
    const { client } = await signedIn()
    for (const list of [listCustomers, listLeads, listDeals, listItems]) {
      const page = await list(client, { page: 1, pageSize: 25 })
      expect(page.total).toBeGreaterThanOrEqual(page.rows.length)
    }
    const all = await listItems(client, { page: 1, pageSize: 25 })
    const first = all.rows[0]!
    const found = await listItems(client, { search: first.item_code.slice(0, 6), page: 1, pageSize: 25 })
    expect(found.rows.map((r) => r.item_code)).toContain(first.item_code)
    expect(found.total).toBeGreaterThan(0)
  })

  it('units on hand equals the sum of the individual stock rows (no double counting)', async () => {
    const { client } = await signedIn()
    const bins = await client.list<{ item_code: string; warehouse: string; actual_qty: number }>('Bin', { fields: ['item_code', 'warehouse', 'actual_qty'], pageLength: 1000 })
    expect(new Set(bins.map((b) => `${b.item_code}|${b.warehouse}`)).size).toBe(bins.length) // one row per item+warehouse
    const expected = bins.reduce((s, b) => s + b.actual_qty, 0)
    const d = await loadDashboard(client)
    expect(d.unitsOnHand).toEqual({ ok: true, value: expected })
    const perItem = await stockForItems(client, [...new Set(bins.map((b) => b.item_code))])
    expect(Object.values(perItem).reduce((s, l) => s + l.onHand, 0)).toBe(expected)
  })

  it('a role without access gets forbidden on that figure only', async () => {
    const { client } = await signedIn()
    const d = await loadDashboard(client)
    expect(d.customers.ok).toBe(true)
    if (!d.receivables.ok) expect(d.receivables.error.code).toBe('forbidden')
  })
})

describe.skipIf(!BASE || !process.env['MONIKA_STOCK_USER'])('live scan lookup (what the phone does)', () => {
  async function as(user: string, password: string) {
    const store = memory()
    const { auth, transport } = createFetchCredentials({ fetch, store })
    const session = new PasswordSession({ baseUrl: BASE!, auth, transport })
    await session.signIn(user, password)
    return new FrappeClient({ baseUrl: BASE!, transport, tokens: session })
  }

  it('resolves a real serial number, an item code and an unknown code for a stock user', async () => {
    const client = await as(process.env['MONIKA_STOCK_USER']!, process.env['MONIKA_STOCK_PASSWORD']!)
    const serial = await lookupScanned(client, 'SYN-VFD-00001')
    expect(serial).toMatchObject({ kind: 'serial', serial: { name: 'SYN-VFD-00001', item_code: 'SYN-VFD-7K5' }, item: { item_code: 'SYN-VFD-7K5' } })
    expect(await lookupScanned(client, 'SYN-VFD-7K5')).toMatchObject({ kind: 'item' })
    expect(await lookupScanned(client, 'no-such-code')).toEqual({ kind: 'none', code: 'no-such-code' })
  })

  it('a sales user, who may not read serial numbers, is told so by the server', async () => {
    const client = await as(USER, PASSWORD)
    await expect(lookupScanned(client, 'SYN-VFD-00001')).rejects.toMatchObject({ code: 'forbidden' })
  })
})

describe.skipIf(!BASE || !process.env['MONIKA_OWNER_USER'])('live owner dashboard (company-wide figures)', () => {
  async function owner() {
    const store = memory()
    const { auth, transport } = createFetchCredentials({ fetch, store })
    const session = new PasswordSession({ baseUrl: BASE!, auth, transport })
    await session.signIn(process.env['MONIKA_OWNER_USER']!, process.env['MONIKA_OWNER_PASSWORD']!)
    return new FrappeClient({ baseUrl: BASE!, transport, tokens: session })
  }

  it('every section loads for the owner, and the headline figures equal what the raw records add up to', async () => {
    const client = await owner()
    const d = await loadOwnerDashboard(client, periodFor('year'))
    for (const [name, m] of Object.entries(d)) {
      if (typeof m === 'object' && m !== null && 'ok' in m) expect(m, name).toMatchObject({ ok: true })
    }
    // receivables: independent sum of the raw open invoices
    const raw = await client.list<{ outstanding_amount: number }>('Sales Invoice', { fields: ['outstanding_amount'], filters: [['docstatus', '=', 1], ['outstanding_amount', '>', 0]], pageLength: 1000 })
    const expected = raw.reduce((s, r) => s + r.outstanding_amount, 0)
    expect(d.receivables.ok && d.receivables.value.total).toBe(expected)
    expect(d.receivables.ok && d.receivables.value.ageing.reduce((s, b) => s + b.amount, 0)).toBe(expected)
    // stock: dashboard value equals the sum of the stock rows
    const bins = await client.list<{ stock_value: number; actual_qty: number }>('Bin', { fields: ['stock_value', 'actual_qty'], pageLength: 1000 })
    expect(d.inventory.ok && d.inventory.value.value).toBe(bins.reduce((s, b) => s + b.stock_value, 0))
    expect(d.inventory.ok && d.inventory.value.units).toBe(bins.reduce((s, b) => s + b.actual_qty, 0))
    // orders: count equals the server's own count
    const openOrders = await client.count('Sales Order', [['docstatus', '=', 1], ['status', 'in', ['To Deliver and Bill', 'To Deliver']]])
    expect(d.orders.ok && d.orders.value.count).toBe(openOrders)
    // the drill-down lists show exactly the records the figures were built from
    const openInvoices = await listSalesInvoices(client, { page: 1, pageSize: 1, filters: [['docstatus', '=', 1], ['outstanding_amount', '>', 0]] })
    expect(d.receivables.ok && d.receivables.value.invoices).toBe(openInvoices.total)
    const openOrdersList = await listSalesOrders(client, { page: 1, pageSize: 1, filters: [['docstatus', '=', 1], ['status', 'in', ['To Deliver and Bill', 'To Deliver']]] })
    expect(d.orders.ok && d.orders.value.count).toBe(openOrdersList.total)
    const drafts = await listDeliveryNotes(client, { page: 1, pageSize: 1, filters: [['docstatus', '=', 0]] })
    expect(d.deliveries.ok && d.deliveries.value.draftNotes).toBe(drafts.total)
    const recent = d.recent.ok ? d.recent.value : []
    expect(new Set(recent.map((r) => r.doctype)).size).toBeGreaterThan(2) // a mix of record types, newest first
    console.log(JSON.stringify({ receivables: d.receivables, sales: d.sales.ok && { total: d.sales.value.total, invoices: d.sales.value.invoices }, orders: d.orders.ok && d.orders.value.count, inventory: d.inventory, team: d.team }, null, 1).slice(0, 2500))
  })

  it('a sales user gets "no access" on the financial sections but keeps the sections the role may read', async () => {
    const store = memory()
    const { auth, transport } = createFetchCredentials({ fetch, store })
    const session = new PasswordSession({ baseUrl: BASE!, auth, transport })
    await session.signIn(USER, PASSWORD)
    const client = new FrappeClient({ baseUrl: BASE!, transport, tokens: session })
    const d = await loadOwnerDashboard(client, periodFor('year'))
    expect(d.payables).toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(d.receivables).toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(d.enquiries.ok || d.pipeline.ok || d.quotations.ok || d.orders.ok).toBe(true)
  })
})

describe.skipIf(!BASE || !process.env['MONIKA_OWNER_USER'])('live record links (enquiry-to-payment chain)', () => {
  it('a sales order shows the quotation it came from, its deliveries and its invoices; an item shows where its stock is', async () => {
    const store = memory()
    const { auth, transport } = createFetchCredentials({ fetch, store })
    const session = new PasswordSession({ baseUrl: BASE!, auth, transport })
    await session.signIn(process.env['MONIKA_OWNER_USER']!, process.env['MONIKA_OWNER_PASSWORD']!)
    const client = new FrappeClient({ baseUrl: BASE!, transport, tokens: session })
    const so = await client.get<Record<string, unknown>>('Sales Order', 'SAL-ORD-2026-00002')
    const groups = await linkedRecords(client, 'Sales Order', so)
    const names = (label: string) => { const g = groups.find((x) => x.label === label)!; return g.rows.ok ? g.rows.value.map((r) => r.name) : [] }
    expect(names('From quotation').length).toBeGreaterThan(0)
    expect(names('Deliveries').length).toBeGreaterThan(0)
    expect(names('Invoices')).toContain('ACC-SINV-2026-00001')
    // and back: the invoice points to the same order
    const inv = await client.get<Record<string, unknown>>('Sales Invoice', 'ACC-SINV-2026-00001')
    const back = await linkedRecords(client, 'Sales Invoice', inv)
    const fromOrder = back.find((g) => g.label === 'For sales order')!
    expect(fromOrder.rows.ok && fromOrder.rows.value.map((r) => r.name)).toContain('SAL-ORD-2026-00002')
    const item = await itemActivity(client, 'SYN-VFD-7K5')
    const bins = await client.list<{ projected_qty: number }>('Bin', { fields: ['projected_qty'], filters: [['item_code', '=', 'SYN-VFD-7K5']] })
    expect(item.stock.ok && item.stock.value.reduce((s, w) => s + w.projected, 0)).toBe(bins.reduce((s, b) => s + b.projected_qty, 0))
    expect(item.openOrders.ok && item.openOrders.value.length).toBeGreaterThan(0)
  })
})

describe.skipIf(!BASE)('live sales workflow (as the Sales User)', () => {
  async function sales() {
    const store = memory()
    const { auth, transport } = createFetchCredentials({ fetch, store })
    const session = new PasswordSession({ baseUrl: BASE!, auth, transport })
    await session.signIn(USER, PASSWORD)
    return new FrappeClient({ baseUrl: BASE!, transport, tokens: session })
  }

  it('draft → edit → server totals with GST → submit → no edits → cancel-and-amend → sales order linked to the quotation', async () => {
    const c = await sales()
    const draft = await saveQuotation(c, { party_name: 'Test Customer A Pvt Ltd', items: [{ item_code: 'SYN-MCB-2P20', qty: 3 }] })
    expect(draft.docstatus).toBe(0)
    expect(draft.items[0]!.rate).toBeGreaterThan(0) // price came from ERPNext's price list
    expect(draft.taxes.length).toBeGreaterThan(0) // GST rows from the template ERPNext chose
    expect(draft.grand_total).toBeCloseTo(draft.net_total + draft.total_taxes_and_charges, 2)

    const edited = await saveQuotation(c, { name: draft.name, party_name: 'Test Customer A Pvt Ltd', items: [{ item_code: 'SYN-MCB-2P20', qty: 4, rate: 450 }, { item_code: 'SYN-PLC-40', qty: 1 }] })
    expect(edited.name).toBe(draft.name)
    expect(edited.items).toHaveLength(2)
    expect(edited.net_total).toBe(4 * 450 + edited.items[1]!.amount)
    expect(edited.grand_total).toBeCloseTo(edited.net_total + edited.total_taxes_and_charges, 2)

    await expect(saveQuotation(c, { party_name: 'Test Customer A Pvt Ltd', items: [{ item_code: 'SYN-MCB-2P20', qty: 0 }] })).rejects.toMatchObject({ code: 'validation' })

    const submitted = await submitQuotation(c, draft.name)
    expect(submitted.docstatus).toBe(1)
    expect(submitted.status).toBe('Open')
    await expect(saveQuotation(c, { name: draft.name, party_name: 'Test Customer A Pvt Ltd', items: [{ item_code: 'SYN-MCB-2P20', qty: 9 }] })).rejects.toBeTruthy() // submitted = final

    await cancelQuotation(c, draft.name)
    const amended = await amendQuotation(c, draft.name)
    expect(amended.name).toBe(`${draft.name}-1`)
    expect(amended.amended_from).toBe(draft.name)
    expect(amended.docstatus).toBe(0)
    expect(amended.items).toHaveLength(2)

    await submitQuotation(c, amended.name)
    const so = await makeSalesOrder(c, amended.name, '2026-12-31', `TEST-PO-${Date.now()}`) // ERPNext refuses a second order on the same customer PO
    const soDoc = await c.get<Record<string, unknown>>('Sales Order', so)
    expect((soDoc['items'] as Record<string, unknown>[])[0]!['prevdoc_docname']).toBe(amended.name)
    const links = await linkedRecords(c, 'Quotation', await c.get<Record<string, unknown>>('Quotation', amended.name))
    expect(links[0]!.rows.ok && links[0]!.rows.value.map((r) => r.name)).toContain(so)
  }, 90_000)

  it('shows availability from the stock balances and records an interaction on the customer', async () => {
    const c = await sales().catch(() => null)
    if (!c) return
    // sales users may not read stock balances; availability then reports no access instead of zero
    const a = await availabilityFor(c, ['SYN-VFD-7K5']).then((v) => ({ ok: true as const, v }), (e) => ({ ok: false as const, e }))
    if (a.ok) expect(a.v['SYN-VFD-7K5']!.available).toBe(Math.max(0, a.v['SYN-VFD-7K5']!.actual - a.v['SYN-VFD-7K5']!.reserved))
    else expect(a.e).toMatchObject({ code: 'forbidden' })
    await addInteraction(c, 'Customer', 'Test Customer A Pvt Ltd', 'Live test: called about panel quotation', USER)
    const list = await listInteractions(c, 'Customer', 'Test Customer A Pvt Ltd')
    expect(list[0]!.content).toContain('Live test')
  })
})

describe.skipIf(!BASE || !process.env['MONIKA_OWNER_USER'])('live receiving and dispatch with serial numbers', () => {
  async function as(who: 'OWNER' | 'STOCK') {
    const store = memory()
    const { auth, transport } = createFetchCredentials({ fetch, store })
    const session = new PasswordSession({ baseUrl: BASE!, auth, transport })
    await session.signIn(process.env[`MONIKA_${who}_USER`]!, process.env[`MONIKA_${who}_PASSWORD`]!)
    return new FrappeClient({ baseUrl: BASE!, transport, tokens: session })
  }

  it('purchase order → goods receipt with serials → sales order → delivery of a received serial → full serial history', async () => {
    const c = await as('OWNER')
    const tag = Date.now().toString(36).toUpperCase()
    const supplier = (await c.list<{ name: string }>('Supplier', { fields: ['name'], pageLength: 1 }))[0]!.name
    const po = await c.request<{ data: Record<string, unknown> }>('POST', '/api/resource/Purchase Order', { body: { supplier, schedule_date: '2026-12-31', items: [{ item_code: 'SYN-PLC-40', qty: 2, rate: 9000, schedule_date: '2026-12-31' }] } })
    await c.call('frappe.client.submit', { doc: po.data }, 'POST')
    const poName = String(po.data['name'])

    const lines = await openLines(c, 'receive', poName)
    expect(lines).toMatchObject([{ item_code: 'SYN-PLC-40', pending: 2, serialized: true }])
    await expect(createStockDraft(c, 'receive', poName, [{ idx: 0, qty: 2, serials: [`LT-${tag}-1`] }])).rejects.toMatchObject({ code: 'validation' }) // 1 serial for 2 units
    const pr = await createStockDraft(c, 'receive', poName, [{ idx: 0, qty: 2, serials: [`LT-${tag}-1`, `LT-${tag}-2`] }])
    await submitStockDocument(c, 'Purchase Receipt', pr)
    const sn = await c.get<Record<string, unknown>>('Serial No', `LT-${tag}-1`)
    expect(sn['status']).toBe('Active')
    expect(await openLines(c, 'receive', poName)).toHaveLength(0) // fully received

    const so = await c.request<{ data: Record<string, unknown> }>('POST', '/api/resource/Sales Order', { body: { customer: 'Test Customer A Pvt Ltd', delivery_date: '2026-12-31', items: [{ item_code: 'SYN-PLC-40', qty: 1, delivery_date: '2026-12-31' }] } })
    await c.call('frappe.client.submit', { doc: so.data }, 'POST')
    const soName = String(so.data['name'])
    const out = await openLines(c, 'dispatch', soName)
    expect(await serialsInStock(c, 'SYN-PLC-40', out[0]!.warehouse)).toContain(`LT-${tag}-1`)
    const dn = await createStockDraft(c, 'dispatch', soName, [{ idx: 0, qty: 1, serials: [`LT-${tag}-1`] }])
    await submitStockDocument(c, 'Delivery Note', dn)
    expect((await c.get<Record<string, unknown>>('Serial No', `LT-${tag}-1`))['status']).toBe('Delivered')
    const history = await serialHistory(c, `LT-${tag}-1`)
    expect(history.map((h) => `${h.voucher_type}:${h.voucher_no}:${h.direction}`)).toEqual([`Purchase Receipt:${pr}:Inward`, `Delivery Note:${dn}:Outward`])
  }, 120_000)

  it('stock accuracy: every balance equals its ledger, reserved equals open order lines, projected follows ERPNext’s formula, serialized stock equals active serials', async () => {
    const c = await as('OWNER')
    type Bin = Record<string, number | string> & { item_code: string; warehouse: string }
    const bins = await c.list<Bin>('Bin', { fields: ['item_code', 'warehouse', 'actual_qty', 'reserved_qty', 'ordered_qty', 'indented_qty', 'planned_qty', 'reserved_qty_for_production', 'reserved_qty_for_sub_contract', 'reserved_qty_for_production_plan', 'projected_qty'], pageLength: 0 })
    const ledger = await c.list<{ item_code: string; warehouse: string; q: number }>('Stock Ledger Entry', { fields: ['item_code', 'warehouse', { SUM: 'actual_qty', as: 'q' }], filters: [['is_cancelled', '=', 0]], groupBy: 'item_code, warehouse', pageLength: 0 })
    const soLines = await c.list<{ item_code: string; warehouse: string; stock_qty: number; delivered_qty: number; conversion_factor: number }>('Sales Order', { fields: ['items.item_code as item_code', 'items.warehouse as warehouse', 'items.stock_qty as stock_qty', 'items.delivered_qty as delivered_qty', 'items.conversion_factor as conversion_factor'], filters: [['docstatus', '=', 1], ['status', 'not in', ['Closed', 'On Hold', 'Completed']]], pageLength: 0 })
    const serials = await c.list<{ item_code: string; warehouse: string; n: number }>('Serial No', { fields: ['item_code', 'warehouse', { COUNT: 'name', as: 'n' }], filters: [['status', '=', 'Active']], groupBy: 'item_code, warehouse', pageLength: 0 })
    const key = (r: { item_code: unknown; warehouse: unknown }) => `${r.item_code}|${r.warehouse}`
    const led = new Map(ledger.map((r) => [key(r), Number(r.q)]))
    const ser = new Map(serials.map((r) => [key(r), Number(r.n)]))
    const res = new Map<string, number>()
    for (const l of soLines) res.set(key(l), (res.get(key(l)) ?? 0) + Math.max(0, l.stock_qty - l.delivered_qty * l.conversion_factor))
    const n = (b: Bin, f: string) => Number(b[f] ?? 0)
    expect(bins.length).toBeGreaterThan(0)
    for (const b of bins) {
      const k = key(b)
      expect(n(b, 'actual_qty'), `on hand ${k}`).toBeCloseTo(led.get(k) ?? 0, 3)
      expect(n(b, 'reserved_qty'), `reserved ${k}`).toBeCloseTo(res.get(k) ?? 0, 3)
      const projected = n(b, 'actual_qty') + n(b, 'ordered_qty') + n(b, 'indented_qty') + n(b, 'planned_qty') - n(b, 'reserved_qty') - n(b, 'reserved_qty_for_production') - n(b, 'reserved_qty_for_sub_contract') - n(b, 'reserved_qty_for_production_plan')
      expect(n(b, 'projected_qty'), `projected ${k}`).toBeCloseTo(projected, 3)
      if (ser.has(k)) expect(n(b, 'actual_qty'), `serials ${k}`).toBe(ser.get(k))
    }
  }, 60_000)

  it('records the current gap: the Stock User role cannot create a receipt from a purchase order (no access to the company address)', async () => {
    const c = await as('STOCK')
    const po = (await c.list<{ name: string }>('Purchase Order', { fields: ['name'], filters: [['docstatus', '=', 1], ['per_received', '<', 100]], pageLength: 1 }))[0]
    if (!po) return
    await expect(openLines(c, 'receive', po.name)).rejects.toMatchObject({ code: 'forbidden' })
  })
})


describe.skipIf(!BASE || !process.env['MONIKA_PURCHASE_USER'] || !process.env['MONIKA_FINANCE_USER'])('live purchasing and finance (M4/M5 acceptance)', () => {
  async function as(who: 'OWNER' | 'PURCHASE' | 'FINANCE' | 'DEV') {
    const store = memory()
    const { auth, transport } = createFetchCredentials({ fetch, store })
    const session = new PasswordSession({ baseUrl: BASE!, auth, transport })
    await session.signIn(process.env[`MONIKA_${who}_USER`]!, process.env[`MONIKA_${who}_PASSWORD`]!)
    return new FrappeClient({ baseUrl: BASE!, transport, tokens: session })
  }
  const SUPPLIER = 'Synthetic GST Supplier Punjab'
  const n = (v: unknown) => Number(v ?? 0)
  const binTotal = async (c: FrappeClient) => Number((await c.list<{ q: number }>('Bin', { fields: [{ SUM: 'actual_qty', as: 'q' }], filters: [['item_code', '=', 'SYN-PLC-40']], pageLength: 1 }))[0]?.q ?? 0)

  async function gstSupplier(c: FrappeClient) {
    const found = await c.list<{ name: string }>('Supplier', { fields: ['name'], filters: [['supplier_name', '=', SUPPLIER]], pageLength: 1 })
    if (!found[0]) throw new Error(`Run scripts/provision-dev-user.sh first: it creates ${SUPPLIER}.`)
    return found[0].name
  }

  it('requirement → supplier → purchase order with GST → submit → receipt with serials → stock → history → supplier invoice → payment → ledger', async () => {
    const buyer = await as('PURCHASE')
    const owner = await as('OWNER')
    const tag = Date.now().toString(36).toUpperCase()
    await expect(saveSupplier(buyer, { supplier_name: 'Never Created', gst_category: 'Unregistered' })).rejects.toMatchObject({ code: 'forbidden' }) // supplier masters: Purchase Master Manager
    const supplier = await gstSupplier(owner) // the fixture from scripts/provision_dev_user.py

    const mr = await createRequirement(buyer, { schedule_date: '2026-12-31', items: [{ item_code: 'SYN-PLC-40', qty: 2 }] })
    await submitDoc(buyer, 'Material Request', mr)
    const poName = await purchaseOrderFromRequirement(buyer, mr, supplier, '2026-12-31')
    const po = await savePurchaseOrder(buyer, { name: poName, supplier, schedule_date: '2026-12-31', taxes_and_charges: 'Input GST In-state - MTC', items: [{ item_code: 'SYN-PLC-40', qty: 2, rate: 9000 }] })
    expect(po.net_total).toBe(18000)
    expect(po.taxes.map((t) => [t.rate, t.tax_amount])).toEqual([[9, 1620], [9, 1620]]) // CGST + SGST, computed by ERPNext
    expect(po.grand_total).toBe(21240)
    expect(po.items[0]!.material_request).toBe(mr)
    await submitDoc(buyer, 'Purchase Order', poName)
    expect((await buyer.get<Record<string, unknown>>('Material Request', mr))['status']).toBe('Ordered')
    await expect(savePurchaseOrder(buyer, { name: poName, supplier, schedule_date: '2026-12-31', items: [{ item_code: 'SYN-PLC-40', qty: 3 }] })).rejects.toBeTruthy() // submitted = final

    const before = await binTotal(owner)
    let receiver = buyer
    try {
      await openLines(buyer, 'receive', poName)
    } catch (e) {
      expect(e).toMatchObject({ code: 'forbidden' }) // receiving is the store's job; the Purchase User role may not do it
      receiver = owner
    }
    const pr = await createStockDraft(receiver, 'receive', poName, [{ idx: 0, qty: 2, serials: [`M4-${tag}-1`, `M4-${tag}-2`] }])
    await submitStockDocument(receiver, 'Purchase Receipt', pr)
    expect((await binTotal(owner)) - before).toBe(2)
    expect(await openLines(owner, 'receive', poName)).toHaveLength(0) // nothing left: a second receipt cannot be made
    const done = await getPurchaseOrder(buyer, poName)
    expect([done.per_received, done.status]).toEqual([100, 'To Bill'])
    expect((await serialHistory(owner, `M4-${tag}-1`)).map((h) => `${h.voucher_type}:${h.voucher_no}`)).toEqual([`Purchase Receipt:${pr}`])
    const links = await linkedRecords(buyer, 'Purchase Order', await buyer.get('Purchase Order', poName))
    expect(links.find((g) => g.doctype === 'Material Request')!.rows).toMatchObject({ ok: true, value: [{ name: mr }] })
    expect(links.find((g) => g.doctype === 'Purchase Receipt')!.rows).toMatchObject({ ok: true, value: [{ name: pr }] })

    const overview = await loadPurchasingOverview(buyer)
    expect([overview.orders.ok, overview.awaiting.ok, overview.incoming.ok, overview.requirements.ok, overview.receipts.ok, overview.shortages.ok, overview.invoices.ok]).toEqual([true, true, true, true, true, true, true])
    await expect(buyer.list('Sales Invoice', { fields: ['name'], pageLength: 1 })).rejects.toMatchObject({ code: 'forbidden' }) // no sales finance
    await expect(buyer.list('GL Entry', { fields: ['name'], pageLength: 1 })).rejects.toMatchObject({ code: 'forbidden' }) // no ledger

    // purchase side of finance: receipt → supplier invoice → duplicate refused → submit → supplier payment → zero → ledger
    const fin = await as('FINANCE')
    const bill = `SYN-BILL-${tag}`
    const pi = await purchaseInvoiceFrom(fin, 'Purchase Receipt', pr, bill, '2026-10-20')
    await expect(purchaseInvoiceFrom(fin, 'Purchase Receipt', pr, bill, '2026-10-20')).rejects.toMatchObject({ code: 'conflict' })
    const piDoc = await submitDoc(fin, 'Purchase Invoice', pi)
    expect([n(piDoc['grand_total']), n(piDoc['outstanding_amount'])]).toEqual([21240, 21240])
    const pay = await paymentFor(fin, { doctype: 'Purchase Invoice', invoice: pi, amount: 21240, mode_of_payment: 'Wire Transfer', reference_no: `SYN-UTR-${tag}`, reference_date: '2026-10-20' })
    await submitDoc(fin, 'Payment Entry', pay)
    const paid = await fin.get<Record<string, unknown>>('Purchase Invoice', pi)
    expect([n(paid['outstanding_amount']), paid['status']]).toEqual([0, 'Paid'])
    const gl = await ledgerEntries(fin, 'Purchase Invoice', pi)
    expect(gl.reduce((t, r) => t + r.debit - r.credit, 0)).toBeCloseTo(0, 2) // balanced
    expect(gl.find((r) => r.account.startsWith('Creditors'))?.credit).toBe(21240)
    expect(gl.filter((r) => r.account.startsWith('Input Tax')).reduce((t, r) => t + r.debit, 0)).toBe(3240)
  }, 180_000)

  it('sales order → delivery → invoice with GST → submit → partial payment → balance → zero → ledger → finance overview; sales user kept out of finance', async () => {
    const owner = await as('OWNER')
    const fin = await as('FINANCE')
    const tag = Date.now().toString(36).toUpperCase()
    // one synthetic unit to deliver
    const supplier = (await owner.list<{ name: string }>('Supplier', { fields: ['name'], filters: [['supplier_name', 'like', 'Synthetic Supplier%']], pageLength: 1 }))[0]!.name
    const po = await owner.request<{ data: Record<string, unknown> }>('POST', '/api/resource/Purchase Order', { body: { supplier, schedule_date: '2026-12-31', items: [{ item_code: 'SYN-PLC-40', qty: 1, rate: 9000, schedule_date: '2026-12-31' }] } })
    await submitDoc(owner, 'Purchase Order', String(po.data['name']))
    const pr = await createStockDraft(owner, 'receive', String(po.data['name']), [{ idx: 0, qty: 1, serials: [`M5-${tag}-1`] }])
    await submitStockDocument(owner, 'Purchase Receipt', pr)

    const so = await owner.request<{ data: Record<string, unknown> }>('POST', '/api/resource/Sales Order', { body: { customer: 'Test Customer A Pvt Ltd', delivery_date: '2026-12-31', items: [{ item_code: 'SYN-PLC-40', qty: 1, rate: 12000, delivery_date: '2026-12-31' }] } })
    await applyTaxTemplate(owner, 'Sales Order', so.data, 'Sales Taxes and Charges Template')
    const soName = String(so.data['name'])
    await submitDoc(owner, 'Sales Order', soName)
    const dn = await createStockDraft(owner, 'dispatch', soName, [{ idx: 0, qty: 1, serials: [`M5-${tag}-1`] }])
    await submitStockDocument(owner, 'Delivery Note', dn)

    const si = await salesInvoiceFrom(fin, 'Delivery Note', dn)
    expect(((await fin.get<Record<string, unknown>>('Sales Invoice', si))['taxes'] as unknown[]).length).toBe(2) // in-state customer: CGST + SGST
    const doc = await submitDoc(fin, 'Sales Invoice', si)
    expect([n(doc['net_total']), n(doc['total_taxes_and_charges']), n(doc['grand_total'])]).toEqual([12000, 2160, 14160])
    const total = 14160
    await expect(salesInvoiceFrom(fin, 'Delivery Note', dn)).rejects.toBeTruthy() // already invoiced: no second invoice

    await expect(paymentFor(fin, { doctype: 'Sales Invoice', invoice: si, amount: total + 1, mode_of_payment: 'Cash' })).rejects.toMatchObject({ code: 'validation' })
    const p1 = await paymentFor(fin, { doctype: 'Sales Invoice', invoice: si, amount: 5000, mode_of_payment: 'Cash' })
    expect(n((await fin.get<Record<string, unknown>>('Sales Invoice', si))['outstanding_amount'])).toBe(total) // a draft payment changes nothing
    await submitDoc(fin, 'Payment Entry', p1)
    const partly = await fin.get<Record<string, unknown>>('Sales Invoice', si)
    expect([n(partly['outstanding_amount']), partly['status']]).toEqual([total - 5000, 'Partly Paid'])
    const p2 = await paymentFor(fin, { doctype: 'Sales Invoice', invoice: si, amount: total - 5000, mode_of_payment: 'Wire Transfer', reference_no: `SYN-UTR-${tag}`, reference_date: '2026-10-20' })
    await submitDoc(fin, 'Payment Entry', p2)
    const settled = await fin.get<Record<string, unknown>>('Sales Invoice', si)
    expect([n(settled['outstanding_amount']), settled['status']]).toEqual([0, 'Paid'])

    const gl = await ledgerEntries(fin, 'Sales Invoice', si)
    expect(gl.find((r) => r.account.startsWith('Debtors'))?.debit).toBe(total)
    expect(gl.filter((r) => r.account.startsWith('Output Tax')).map((r) => r.credit)).toEqual([1080, 1080])
    expect(gl.reduce((t, r) => t + r.debit - r.credit, 0)).toBeCloseTo(0, 2)
    const links = await linkedRecords(fin, 'Sales Invoice', await fin.get('Sales Invoice', si))
    expect(links.find((g) => g.doctype === 'Payment Entry')!.rows).toMatchObject({ ok: true, value: expect.arrayContaining([expect.objectContaining({ name: p1 }), expect.objectContaining({ name: p2 })]) })

    const today = new Date().toISOString().slice(0, 10)
    const fy = { from: '2026-04-01', to: '2027-03-31', label: 'FY' }
    const ov = await loadFinanceOverview(fin, fy, today)
    expect([ov.invoiced.ok, ov.collected.ok, ov.receivable.ok, ov.payable.ok, ov.gst.ok, ov.status.ok, ov.attention.ok]).toEqual([true, true, true, true, true, true, true])
    const raw = (await fin.list<{ v: number }>('Sales Invoice', { fields: [{ SUM: 'outstanding_amount', as: 'v' }], filters: [['docstatus', '=', 1], ['outstanding_amount', '>', 0]], pageLength: 1 }))[0]?.v ?? 0
    expect(ov.receivable.ok && ov.receivable.value.outstanding).toBe(raw)
    const report = await runReport(fin, 'Accounts Receivable Summary', { company: 'Monika Test Co', report_date: today, ageing_based_on: 'Due Date', range: '30, 60, 90, 120' })
    expect(report.columns.map((c) => c.field)).toContain('outstanding')

    const sales = await as('DEV')
    const salesView = await loadFinanceOverview(sales, fy, today)
    expect(salesView.gst).toMatchObject({ ok: false, error: { code: 'forbidden' } }) // no ledger for the sales role
    await expect(runReport(sales, 'Trial Balance', { company: 'Monika Test Co' })).rejects.toMatchObject({ code: 'forbidden' })
  }, 180_000)
})

describe.skipIf(!BASE || !process.env['MONIKA_OWNER_USER'])('live people and access (owner)', () => {
  async function signInAs(user: string, password: string) {
    const store = memory()
    const { auth, transport } = createFetchCredentials({ fetch, store })
    const session = new PasswordSession({ baseUrl: BASE!, auth, transport })
    await session.signIn(user, password)
    return new FrappeClient({ baseUrl: BASE!, transport, tokens: session })
  }

  it('owner adds a synthetic employee to a working group; they see only that area; access changes and disabling apply at once; the owner cannot lock themselves out', async () => {
    const ownerUser = process.env['MONIKA_OWNER_USER']!
    const owner = await signInAs(ownerUser, process.env['MONIKA_OWNER_PASSWORD']!)
    const groups = await listWorkingGroups(owner)
    expect(groups.map((g) => g.name)).toEqual(expect.arrayContaining(['Store', 'Purchasing', 'Owner']))

    const email = `employee.${Date.now().toString(36)}@example.test`
    const password = generatePassword()
    await addPerson(owner, { email, first_name: 'Synthetic', last_name: 'Employee', groups: ['Store'], password }, groups)
    const person = (await listPeople(owner)).find((p) => p.email === email)!
    expect([person.enabled, person.groups, person.roles]).toEqual([true, ['Store'], ['Stock User']])

    const employee = await signInAs(email, password)
    await expect(employee.list('Bin', { fields: ['name'], pageLength: 1 })).resolves.toBeTruthy() // store work
    await expect(employee.list('Sales Invoice', { fields: ['name'], pageLength: 1 })).rejects.toMatchObject({ code: 'forbidden' })
    await expect(listWorkingGroups(employee)).rejects.toMatchObject({ code: 'forbidden' }) // only administrators manage access
    await expect(setEnabled(employee, email, ownerUser, false)).rejects.toMatchObject({ code: 'forbidden' })

    await setGroups(owner, ownerUser, email, ['Purchasing'], groups) // moved: store roles removed, purchasing added
    expect((await listPeople(owner)).find((p) => p.email === email)!.roles).toEqual(['Purchase User'])
    await expect(employee.list('Purchase Order', { fields: ['name'], pageLength: 1 })).resolves.toBeTruthy()

    await setEnabled(owner, ownerUser, email, false)
    await expect(employee.list('Purchase Order', { fields: ['name'], pageLength: 1 })).rejects.toBeTruthy() // signed out at once
    await expect(signInAs(email, password)).rejects.toMatchObject({ code: 'unauthenticated' })

    await expect(setEnabled(owner, ownerUser, ownerUser, false)).rejects.toMatchObject({ code: 'validation' })
    await expect(setGroups(owner, ownerUser, ownerUser, ['Store'], groups)).rejects.toMatchObject({ code: 'validation' })
    expect((await listPeople(owner)).find((p) => p.email === ownerUser)!.enabled).toBe(true)
  }, 120_000)
})

describe.skipIf(!BASE || !process.env['MONIKA_FINANCE_USER'])('live: two people on the same record', () => {
  async function as(who: 'OWNER' | 'FINANCE' | 'DEV' | 'PURCHASE') {
    const store = memory()
    const { auth, transport } = createFetchCredentials({ fetch, store })
    const session = new PasswordSession({ baseUrl: BASE!, auth, transport })
    await session.signIn(process.env[`MONIKA_${who}_USER`]!, process.env[`MONIKA_${who}_PASSWORD`]!)
    return new FrappeClient({ baseUrl: BASE!, transport, tokens: session })
  }

  it('a save from an outdated screen is refused with a clear conflict, never silently overwriting; the winner is in the change history', async () => {
    const a = await as('DEV')
    const b = await as('DEV') // same quotation open in two windows / by two people with the same rights
    const q = await saveQuotation(a, { party_name: 'Test Customer A Pvt Ltd', items: [{ item_code: 'SYN-PLC-40', qty: 1 }] })
    const openedByB = (await getQuotation(b, q.name)).modified
    const savedByA = await saveQuotation(a, { name: q.name, modified: q.modified, party_name: 'Test Customer A Pvt Ltd', items: [{ item_code: 'SYN-PLC-40', qty: 3 }] })
    await expect(saveQuotation(b, { name: q.name, modified: openedByB, party_name: 'Test Customer A Pvt Ltd', items: [{ item_code: 'SYN-PLC-40', qty: 7 }] })).rejects.toMatchObject({ code: 'conflict' })
    expect((await getQuotation(a, q.name)).items[0]!.qty).toBe(3) // A's change kept, B's refused
    const fresh = await getQuotation(b, q.name)
    expect(fresh.modified).toBe(savedByA.modified)
    await saveQuotation(b, { name: q.name, modified: fresh.modified, party_name: 'Test Customer A Pvt Ltd', items: [{ item_code: 'SYN-PLC-40', qty: 7 }] }) // after reloading it works
    const history = await recentChanges(await as('OWNER'), 'Quotation', q.name) // quotations keep history since monika_erp switched it on
    expect(history.some((h) => h.lines.some((l) => /Qty.*3.*7|Items/.test(l)))).toBe(true)
  }, 60_000)

  it('shows who else has a record open and whether they are editing; nothing for people who may not read it', async () => {
    const owner = await as('OWNER')
    const fin = await as('FINANCE')
    const inv = (await owner.list<{ name: string }>('Sales Invoice', { fields: ['name'], filters: [['docstatus', '=', 1]], pageLength: 1 }))[0]!.name
    await heartbeat(owner, 'Sales Invoice', inv, false)
    const seenByFinance = await heartbeat(fin, 'Sales Invoice', inv, true)
    expect(seenByFinance.viewers.map((v) => [v.user, v.editing])).toEqual([[process.env['MONIKA_OWNER_USER'], false]])
    expect((await heartbeat(owner, 'Sales Invoice', inv, false)).viewers.map((v) => [v.user, v.editing])).toEqual([[process.env['MONIKA_FINANCE_USER'], true]])
    await leaveRecord(fin, 'Sales Invoice', inv)
    expect((await heartbeat(owner, 'Sales Invoice', inv, false)).viewers).toEqual([])
    await expect(heartbeat(await as('PURCHASE'), 'Sales Invoice', inv, false)).rejects.toMatchObject({ code: 'forbidden' })
  }, 60_000)

  it('finds an existing enquiry by email, phone or organisation before a second one is created', async () => {
    const c = await as('OWNER')
    const tag = Date.now().toString(36)
    const phone = `9${String(Date.now()).slice(-9)}` // unique: the server refuses a second enquiry with the same phone
    const first = await createEnquiry(c, { first_name: 'Duplicate', last_name: 'Check', organization: `Synthetic Dup ${tag} Pvt Ltd`, email: `dup.${tag}@example.test`, mobile_no: `+91 ${phone.slice(0, 5)} ${phone.slice(5)}` })
    const byEmail = await findDuplicates(c, 'CRM Lead', { email: `DUP.${tag}@example.test` })
    expect(byEmail.map((h) => [h.name, h.reason])).toEqual([[first, expect.stringContaining('same email')]])
    expect((await findDuplicates(c, 'CRM Lead', { phone })).map((h) => h.name)).toContain(first)
    expect((await findDuplicates(c, 'CRM Lead', { organization: `Dup ${tag}` })).map((h) => h.name)).toContain(first)
    expect(await findDuplicates(c, 'CRM Lead', { email: `someone.else.${tag}@example.test` })).toEqual([])
    await expect(createEnquiry(c, { first_name: 'No contact' })).rejects.toMatchObject({ code: 'validation' })
    const groups = await possibleDuplicates(c)
    expect(groups.some((g) => g.doctype === 'CRM Lead' && g.reason === 'same email' && g.names.length > 1)).toBe(true) // the earlier synthetic "Concurrency Probe" pair
  }, 60_000)

  it('the server refuses a second enquiry with the same email or phone, even when 8 are created in the same instant; only the owner can override', async () => {
    const owner = await as('OWNER')
    const sales = await as('DEV')
    const tag = Date.now().toString(36)
    const email = `same.instant.${tag}@example.test`
    const tries = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => createEnquiry(i % 2 ? sales : owner, { first_name: 'Same', last_name: `Instant ${i}`, email })))
    const made = tries.filter((r) => r.status === 'fulfilled')
    expect(made).toHaveLength(1)
    expect(tries.filter((r) => r.status === 'rejected' && isDuplicateRefusal(r.reason))).toHaveLength(7)
    const first = (made[0] as PromiseFulfilledResult<string>).value
    // the same email typed differently is still the same person
    const again = await createEnquiry(sales, { first_name: 'Same', email: email.toUpperCase() }).catch((e: unknown) => e)
    expect(isDuplicateRefusal(again)).toBe(true)
    expect((again as Error).message).toContain(first)
    // only the owner may create it on purpose
    await expect(createEnquiry(sales, { first_name: 'Same', email }, true)).rejects.toMatchObject({ code: 'forbidden' })
    const second = await insertAllowingDuplicate(owner, 'CRM Lead', { first_name: 'Same', last_name: 'On purpose', email })
    expect(second['name']).not.toBe(first)
  }, 60_000)

  it('a purchase request repeated within a day is refused, and open requests for the same item are listed', async () => {
    const buyer = await as('PURCHASE')
    const qty = 100 + (Date.now() % 800) // unique per run
    const draft = { schedule_date: '2027-01-15', items: [{ item_code: 'SYN-PLC-40', qty }] }
    const mr = await createRequirement(buyer, draft)
    const again = await createRequirement(buyer, draft).catch((e: unknown) => e)
    expect(isDuplicateRefusal(again)).toBe(true)
    expect((again as Error).message).toContain(mr)
    expect(await createRequirement(buyer, { ...draft, items: [{ item_code: 'SYN-PLC-40', qty: qty + 1 }] })).not.toBe(mr) // a different quantity is a different request
    expect((await openRequestsFor(buyer, ['SYN-PLC-40'])).map((r) => r.name)).toContain(mr)
  }, 60_000)
})
