// @vitest-environment node
/**
 * Runs the shared code against the REAL local backend (skipped unless MONIKA_LIVE_URL is set), because mocks cannot
 * tell us what Frappe v16 accepts. Needs the dev user from backend/dev-user.env and the client id from .env.local:
 *   set -a; . backend/dev-user.env; set +a
 *   MONIKA_LIVE_URL=http://127.0.0.1:8000 MONIKA_OAUTH_CLIENT_ID=... npm test --workspace @monika/desktop -- live
 */
import { describe, expect, it } from 'vitest'
import { ApiError, FrappeClient, PasswordSession, type CredentialAuth, type Transport } from '@monika/api-client'
import { listCustomers, listDeals, listItems, listLeads, loadDashboard, stockForItems } from '@monika/domain'

const BASE = process.env['MONIKA_LIVE_URL']
const USER = process.env['MONIKA_DEV_USER'] ?? ''
const PASSWORD = process.env['MONIKA_DEV_PASSWORD'] ?? ''

/** The same job the Windows layer does in Rust: post the credentials, keep the session id, attach it to requests. */
function liveAuth() {
  let sid: string | undefined
  const auth: CredentialAuth = {
    async login(req) {
      const form: Record<string, string> = req.tmpId ? { tmp_id: req.tmpId, otp: req.otp ?? '' } : { usr: req.username ?? '', pwd: req.password ?? '' }
      const res = await fetch(`${req.baseUrl}/api/method/login`, { method: 'POST', body: new URLSearchParams(form), redirect: 'manual' })
      if (res.status === 401 || res.status === 403) throw new ApiError('unauthenticated', 'Incorrect username or password.')
      const found = res.headers.getSetCookie().map((c) => /^sid=([A-Za-z0-9]+)/.exec(c)?.[1]).find((v) => v && v !== 'Guest')
      if (!found) throw new ApiError('server', 'no session')
      sid = found
      return { status: 'ok' }
    },
    restore: async () => sid !== undefined,
    async end(baseUrl, o) {
      if (o.revoke && sid) await fetch(`${baseUrl}/api/method/logout`, { method: 'POST', headers: { cookie: `sid=${sid}` } })
      sid = undefined
    },
  }
  const transport: Transport = (url, init) => fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), ...(sid ? { cookie: `sid=${sid}` } : {}) } })
  return { auth, transport, get sid() { return sid }, forget: () => (sid = undefined) }
}

describe.skipIf(!BASE)('live backend (Frappe v16)', () => {
  async function signedIn() {
    const live = liveAuth()
    const session = new PasswordSession({ baseUrl: BASE!, auth: live.auth, transport: live.transport })
    await session.signIn(USER, PASSWORD)
    return { session, live, client: new FrappeClient({ baseUrl: BASE!, transport: live.transport, tokens: session }) }
  }

  it('signs in with username and password, restores, and sign-out ends the session on the server', async () => {
    const { session, live } = await signedIn()
    expect(session.getState()).toMatchObject({ status: 'signed-in', user: { email: USER } })
    const sid = live.sid!
    const again = new PasswordSession({ baseUrl: BASE!, auth: live.auth, transport: live.transport })
    expect(await again.restore()).toBe('restored')
    await again.signOut()
    expect(live.sid).toBeUndefined()
    const afterwards = await fetch(`${BASE}/api/method/frappe.auth.get_logged_user`, { headers: { cookie: `sid=${sid}` } })
    expect(afterwards.status).toBe(401) // the old session id no longer works anywhere
  })

  it('refuses a wrong password', async () => {
    const live = liveAuth()
    const session = new PasswordSession({ baseUrl: BASE!, auth: live.auth, transport: live.transport })
    await expect(session.signIn(USER, 'wrong-password')).rejects.toMatchObject({ code: 'unauthenticated' })
    expect(session.getState()).toEqual({ status: 'signed-out' })
  })

  it('a session the server has ended is reported as expired', async () => {
    const { session, live, client } = await signedIn()
    await fetch(`${BASE}/api/method/logout`, { method: 'POST', headers: { cookie: `sid=${live.sid}` } }) // revoked server-side
    await expect(client.list('Customer', { fields: ['name'] })).rejects.toMatchObject({ code: 'unauthenticated' })
    expect(session.getState()).toEqual({ status: 'signed-out', reason: 'expired' })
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
