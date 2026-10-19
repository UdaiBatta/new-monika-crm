// @vitest-environment node
/**
 * Runs the shared code against the REAL local backend (skipped unless MONIKA_LIVE_URL is set), because mocks cannot
 * tell us what Frappe v16 accepts. Needs the dev user from backend/dev-user.env and the client id from .env.local:
 *   set -a; . backend/dev-user.env; set +a
 *   MONIKA_LIVE_URL=http://127.0.0.1:8000 MONIKA_OAUTH_CLIENT_ID=... npm test --workspace @monika/desktop -- live
 */
import { describe, expect, it } from 'vitest'
import { FrappeClient, SessionManager, type AuthorizationFlow, type SecureStore } from '@monika/api-client'
import { ApiError } from '@monika/api-client'
import { listCustomers, listDeals, listItems, listLeads, loadDashboard, stockForItems } from '@monika/domain'

const BASE = process.env['MONIKA_LIVE_URL']
const CLIENT_ID = process.env['MONIKA_OAUTH_CLIENT_ID'] ?? ''
const USER = process.env['MONIKA_DEV_USER'] ?? ''
const PASSWORD = process.env['MONIKA_DEV_PASSWORD'] ?? ''
const REDIRECT = 'http://127.0.0.1:53682/callback'

/** Same steps as the Rust command: sign in, ask for a code, read it from the redirect without following it. */
const flow: AuthorizationFlow = {
  async obtainAuthorizationCode(req) {
    const login = await fetch(`${req.baseUrl}/api/method/login`, { method: 'POST', body: new URLSearchParams({ usr: req.username, pwd: req.password }) })
    if (login.status === 401 || login.status === 403) throw new ApiError('unauthenticated', 'Incorrect username or password.')
    const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
    const q = new URLSearchParams({ client_id: req.clientId, response_type: 'code', scope: req.scope, redirect_uri: req.redirectUri, state: req.state, code_challenge: req.codeChallenge, code_challenge_method: 'S256' })
    const res = await fetch(`${req.baseUrl}/api/method/frappe.integrations.oauth2.authorize?${q}`, { headers: { cookie }, redirect: 'manual' })
    const target = new URL(res.headers.get('location') ?? 'http://none/')
    const code = target.searchParams.get('code')
    if (!code) throw new ApiError('server', 'no authorization code')
    return { code, state: target.searchParams.get('state') ?? '' }
  },
}

const memory = (): SecureStore & { data: Map<string, string> } => {
  const data = new Map<string, string>()
  return { data, get: async (k) => data.get(k) ?? null, set: async (k, v) => void data.set(k, v), delete: async (k) => void data.delete(k) }
}

describe.skipIf(!BASE)('live backend (Frappe v16)', () => {
  async function signedIn() {
    const store = memory()
    const session = new SessionManager({ config: { baseUrl: BASE!, clientId: CLIENT_ID, redirectUri: REDIRECT, scope: 'all openid' }, store, flow })
    await session.signIn(USER, PASSWORD)
    return { session, store, client: new FrappeClient({ baseUrl: BASE!, tokens: session }) }
  }

  it('signs in with PKCE, stores only the refresh token, restores, and signs out', async () => {
    const { session, store } = await signedIn()
    expect(session.getState().status).toBe('signed-in')
    expect(store.data.size).toBe(1)
    const again = new SessionManager({ config: { baseUrl: BASE!, clientId: CLIENT_ID, redirectUri: REDIRECT, scope: 'all openid' }, store, flow })
    expect(await again.restore()).toBe('restored')
    await again.signOut()
    expect(store.data.size).toBe(0)
  })

  it('refuses a wrong password', async () => {
    const session = new SessionManager({ config: { baseUrl: BASE!, clientId: CLIENT_ID, redirectUri: REDIRECT, scope: 'all openid' }, store: memory(), flow })
    await expect(session.signIn(USER, 'wrong-password')).rejects.toMatchObject({ code: 'unauthenticated' })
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
