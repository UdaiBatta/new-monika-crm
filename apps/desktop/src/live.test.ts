// @vitest-environment node
/**
 * Runs the shared code against the REAL local backend (skipped unless MONIKA_LIVE_URL is set), because mocks cannot
 * tell us what Frappe v16 accepts. Needs the dev user from backend/dev-user.env and the client id from .env.local:
 *   set -a; . backend/dev-user.env; set +a
 *   MONIKA_LIVE_URL=http://127.0.0.1:8000 MONIKA_OAUTH_CLIENT_ID=... npm test --workspace @monika/desktop -- live
 */
import { describe, expect, it } from 'vitest'
import { FrappeClient, PasswordSession, createFetchCredentials, type SecureStore } from '@monika/api-client'
import { createStockDraft, openLines, serialHistory, serialsInStock, submitStockDocument, addInteraction, amendQuotation, availabilityFor, cancelQuotation, listInteractions, makeSalesOrder, saveQuotation, submitQuotation, itemActivity, linkedRecords, listCustomers, listDeals, listItems, listLeads, listDeliveryNotes, listSalesInvoices, listSalesOrders, loadDashboard, loadOwnerDashboard, lookupScanned, periodFor, stockForItems } from '@monika/domain'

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

  it('records the current gap: the Stock User role cannot create a receipt from a purchase order (no access to the company address)', async () => {
    const c = await as('STOCK')
    const po = (await c.list<{ name: string }>('Purchase Order', { fields: ['name'], filters: [['docstatus', '=', 1], ['per_received', '<', 100]], pageLength: 1 }))[0]
    if (!po) return
    await expect(openLines(c, 'receive', po.name)).rejects.toMatchObject({ code: 'forbidden' })
  })
})
