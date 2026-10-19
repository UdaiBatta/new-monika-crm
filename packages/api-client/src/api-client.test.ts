import { describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  FrappeClient,
  SessionManager,
  base64UrlEncode,
  codeChallengeS256,
  errorFromResponse,
  generateCodeVerifier,
  normalizeServerUrl,
  serverMessage,
  type AuthorizationFlow,
  type OAuthConfig,
  type SecureStore,
  type Transport,
} from './index'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('PKCE', () => {
  it('matches the RFC 7636 appendix B test vector', async () => {
    const challenge = await codeChallengeS256('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')
    expect(challenge).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
  })
  it('generates URL-safe verifiers of valid length', () => {
    const v = generateCodeVerifier()
    expect(v).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(generateCodeVerifier()).not.toBe(v)
  })
  it('encodes base64url without padding', () => {
    expect(base64UrlEncode(new Uint8Array([251, 255, 254]))).toBe('-__-')
  })
})

describe('server address', () => {
  it('accepts loopback and private http, normalising path and case', () => {
    expect(normalizeServerUrl('http://127.0.0.1:8000/')).toBe('http://127.0.0.1:8000')
    expect(normalizeServerUrl('HTTP://192.168.29.250:8000/desk')).toBe('http://192.168.29.250:8000')
    expect(normalizeServerUrl('monika.localhost:8000')).toBe('https://monika.localhost:8000')
  })
  it('requires https for public hosts', () => {
    expect(() => normalizeServerUrl('http://erp.example.com')).toThrow(/https/)
    expect(normalizeServerUrl('erp.example.com')).toBe('https://erp.example.com')
  })
  it('rejects junk, credentials and other schemes', () => {
    expect(() => normalizeServerUrl('')).toThrow()
    expect(() => normalizeServerUrl('ftp://x')).toThrow()
    expect(() => normalizeServerUrl('https://user:pw@x.com')).toThrow()
  })
  it('can forbid plain http entirely (production builds)', () => {
    expect(() => normalizeServerUrl('http://127.0.0.1:8000', { allowInsecureLocal: false })).toThrow()
  })
})

describe('error mapping', () => {
  it('reads Frappe server messages and strips HTML', () => {
    const body = { _server_messages: JSON.stringify([JSON.stringify({ message: 'Serial No <strong>X1</strong> is already present' })]) }
    expect(serverMessage(body)).toBe('Serial No X1 is already present')
  })
  it.each([
    [401, 'unauthenticated'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [409, 'conflict'],
    [417, 'validation'],
    [500, 'server'],
    [503, 'server'],
  ])('maps HTTP %i to %s', (status, code) => {
    expect(errorFromResponse(status, {}).code).toBe(code)
  })
  it('treats a PermissionError body as forbidden', () => {
    expect(errorFromResponse(500, { exc_type: 'PermissionError' }).code).toBe('forbidden')
  })
})

describe('FrappeClient', () => {
  it('sends the bearer token and builds list queries', async () => {
    const transport = vi.fn<Transport>(async () => json(200, { data: [{ name: 'A' }] }))
    const client = new FrappeClient({ baseUrl: 'http://x/', transport, tokens: { getAccessToken: async () => 'T', refreshAfterUnauthorized: async () => false } })
    const rows = await client.list('CRM Lead', { fields: ['name'], filters: [['status', '=', 'New']], orderBy: 'modified desc', pageLength: 5 })
    expect(rows).toEqual([{ name: 'A' }])
    const [url, init] = transport.mock.calls[0]!
    expect(url).toContain('http://x/api/resource/CRM%20Lead?')
    expect(decodeURIComponent(url)).toContain('"status","=","New"')
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer T')
  })

  it('refreshes once after a 401 and retries the request', async () => {
    let calls = 0
    const transport: Transport = async () => (++calls === 1 ? json(401, {}) : json(200, { data: [] }))
    const refresh = vi.fn(async () => true)
    const client = new FrappeClient({ baseUrl: 'http://x', transport, tokens: { getAccessToken: async () => 'T', refreshAfterUnauthorized: refresh } })
    await expect(client.list('Item', { fields: ['name'] })).resolves.toEqual([])
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(calls).toBe(2)
  })

  it('does not loop when the retry is also unauthorised', async () => {
    const transport: Transport = async () => json(401, {})
    const client = new FrappeClient({ baseUrl: 'http://x', transport, tokens: { getAccessToken: async () => 'T', refreshAfterUnauthorized: async () => true } })
    await expect(client.list('Item', { fields: ['name'] })).rejects.toMatchObject({ code: 'unauthenticated' })
  })

  it('reports an unreachable server as a network error, never as success', async () => {
    const transport: Transport = async () => {
      throw new TypeError('fetch failed')
    }
    const client = new FrappeClient({ baseUrl: 'http://x', transport })
    await expect(client.get('Customer', 'A')).rejects.toMatchObject({ code: 'network' })
  })

  it('times out slow servers', async () => {
    const transport: Transport = (_u, init) =>
      new Promise((_res, rej) => init.signal?.addEventListener('abort', () => rej(new Error('aborted'))))
    const client = new FrappeClient({ baseUrl: 'http://x', transport, timeoutMs: 20 })
    await expect(client.get('Customer', 'A')).rejects.toMatchObject({ code: 'timeout' })
  })

  it('maps 403 to a permission error with the server text', async () => {
    const transport: Transport = async () => json(403, { _server_messages: JSON.stringify([JSON.stringify({ message: 'No permission for GL Entry' })]) })
    const client = new FrappeClient({ baseUrl: 'http://x', transport })
    await expect(client.list('GL Entry', { fields: ['name'] })).rejects.toMatchObject({ code: 'forbidden', message: 'No permission for GL Entry' })
  })

  it('counts with or-filters through an aggregate list query', async () => {
    const transport = vi.fn<Transport>(async () => json(200, { data: [{ total: 7 }] }))
    const client = new FrappeClient({ baseUrl: 'http://x', transport })
    expect(await client.count('Customer', [], [['customer_name', 'like', '%a%']])).toBe(7)
    expect(decodeURIComponent(transport.mock.calls[0]![0])).toContain('"COUNT":"name","as":"total"')
  })
})

// ---------------------------------------------------------------- session manager

const cfg: OAuthConfig = { baseUrl: 'http://x', clientId: 'cid', redirectUri: 'monika://cb', scope: 'all openid' }

function memoryStore(initial: Record<string, string> = {}): SecureStore & { data: Record<string, string> } {
  const data = { ...initial }
  return {
    data,
    get: async (k) => data[k] ?? null,
    set: async (k, v) => void (data[k] = v),
    delete: async (k) => void delete data[k],
  }
}

const tokenBody = (access: string, refresh?: string) => ({ access_token: access, ...(refresh ? { refresh_token: refresh } : {}), expires_in: 3600, token_type: 'Bearer' })

function fakeServer(opts: { refreshOk?: boolean } = {}) {
  const seen: string[] = []
  const transport: Transport = async (url, init) => {
    seen.push(`${init.method} ${url.replace('http://x', '')}`)
    if (url.endsWith('get_token')) {
      const form = new URLSearchParams(String(init.body))
      if (form.get('grant_type') === 'authorization_code') return json(200, tokenBody('A1', 'R1'))
      if (opts.refreshOk === false) return json(400, { error: 'invalid_grant' })
      return json(200, tokenBody('A2'))
    }
    if (url.endsWith('openid_profile')) return json(200, { email: 'sales@example.test', name: 'Sales Test' })
    if (url.endsWith('revoke_token')) return json(200, {})
    return json(404, {})
  }
  return { transport, seen }
}

const flowOk: AuthorizationFlow = { obtainAuthorizationCode: vi.fn(async (r) => ({ code: 'CODE', state: r.state })) }

describe('SessionManager', () => {
  it('signs in with PKCE, keeps only the refresh token in the secure store and exposes the user', async () => {
    const { transport } = fakeServer()
    const store = memoryStore()
    const s = new SessionManager({ config: cfg, store, flow: flowOk, transport })
    await s.signIn('sales@example.test', 'pw')
    expect(s.getState()).toEqual({ status: 'signed-in', user: { email: 'sales@example.test', fullName: 'Sales Test' } })
    expect(store.data['refresh_token::http://x']).toBe('R1')
    expect(Object.values(store.data).join()).not.toContain('pw')
    expect(await s.getAccessToken()).toBe('A1')
    const req = vi.mocked(flowOk.obtainAuthorizationCode).mock.calls.at(-1)![0]
    expect(req.codeChallenge).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })

  it('rejects a response whose state does not match', async () => {
    const { transport } = fakeServer()
    const bad: AuthorizationFlow = { obtainAuthorizationCode: async () => ({ code: 'C', state: 'forged' }) }
    const s = new SessionManager({ config: cfg, store: memoryStore(), flow: bad, transport })
    await expect(s.signIn('u', 'p')).rejects.toBeInstanceOf(ApiError)
    expect(s.getState().status).toBe('signed-out')
  })

  it('refreshes shortly before expiry, and only once for concurrent callers', async () => {
    const { transport, seen } = fakeServer()
    let t = 1_000_000
    const s = new SessionManager({ config: cfg, store: memoryStore(), flow: flowOk, transport, now: () => t })
    await s.signIn('u', 'p')
    t += 3_600_000 - 30_000 // inside the 60 s skew window
    const tokens = await Promise.all([s.getAccessToken(), s.getAccessToken(), s.getAccessToken()])
    expect(tokens).toEqual(['A2', 'A2', 'A2'])
    expect(seen.filter((x) => x.endsWith('get_token')).length).toBe(2) // one sign-in exchange + one refresh
  })

  it('restores a stored session silently on start-up', async () => {
    const { transport } = fakeServer()
    const s = new SessionManager({ config: cfg, store: memoryStore({ 'refresh_token::http://x': 'R1' }), flow: flowOk, transport })
    expect(await s.restore()).toBe('restored')
    expect(s.getState().status).toBe('signed-in')
  })

  it('discards a refresh token the server no longer accepts', async () => {
    const { transport } = fakeServer({ refreshOk: false })
    const store = memoryStore({ 'refresh_token::http://x': 'OLD' })
    const s = new SessionManager({ config: cfg, store, flow: flowOk, transport })
    expect(await s.restore()).toBe('expired')
    expect(store.data['refresh_token::http://x']).toBeUndefined()
    expect(s.getState()).toEqual({ status: 'signed-out', reason: 'expired' })
  })

  it.each([400, 403])('treats HTTP %i from the token endpoint (what Frappe v16 sends for a revoked refresh token) as an ended session', async (status) => {
    const transport: Transport = async () => new Response(JSON.stringify({ exc_type: 'PermissionError' }), { status })
    const store = memoryStore({ 'refresh_token::http://x': 'REVOKED' })
    const s = new SessionManager({ config: cfg, store, flow: flowOk, transport })
    expect(await s.restore()).toBe('expired')
    expect(store.data['refresh_token::http://x']).toBeUndefined()
  })

  it('keeps the stored token when the server is merely unreachable', async () => {
    const transport: Transport = async () => {
      throw new TypeError('offline')
    }
    const store = memoryStore({ 'refresh_token::http://x': 'R1' })
    const s = new SessionManager({ config: cfg, store, flow: flowOk, transport })
    expect(await s.restore()).toBe('unreachable')
    expect(store.data['refresh_token::http://x']).toBe('R1')
  })

  it('expires the session when a refresh after a 401 is refused', async () => {
    const { transport } = fakeServer({ refreshOk: false })
    const s = new SessionManager({ config: cfg, store: memoryStore(), flow: flowOk, transport })
    await s.signIn('u', 'p')
    expect(await s.refreshAfterUnauthorized()).toBe(false)
    expect(s.getState()).toEqual({ status: 'signed-out', reason: 'expired' })
  })

  it('signs out: clears the secure store, forgets tokens and tells the server', async () => {
    const { transport, seen } = fakeServer()
    const store = memoryStore()
    const s = new SessionManager({ config: cfg, store, flow: flowOk, transport })
    await s.signIn('u', 'p')
    await s.signOut()
    expect(store.data['refresh_token::http://x']).toBeUndefined()
    expect(await s.getAccessToken()).toBeNull()
    expect(s.getState()).toEqual({ status: 'signed-out', reason: 'user' })
    expect(seen.some((x) => x.endsWith('revoke_token'))).toBe(true)
  })
})
