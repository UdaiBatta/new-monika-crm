import { describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  FrappeClient,
  PasswordSession,
  createFetchCredentials,
  sidFromSetCookie,
  SessionManager,
  base64UrlEncode,
  codeChallengeS256,
  errorFromResponse,
  generateCodeVerifier,
  normalizeServerUrl,
  serverMessage,
  type AuthorizationFlow,
  type CredentialAuth,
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
  it('accepts plain http only for this device, normalising path and case', () => {
    expect(normalizeServerUrl('http://127.0.0.1:8000/')).toBe('http://127.0.0.1:8000')
    expect(normalizeServerUrl('HTTP://LOCALHOST:8000/desk')).toBe('http://localhost:8000')
    expect(normalizeServerUrl('monika.localhost:8000')).toBe('https://monika.localhost:8000')
  })
  it('requires https for every other machine, including a laptop on the local network (passwords travel to it)', () => {
    expect(() => normalizeServerUrl('http://192.168.29.250:8000')).toThrow(/https/)
    expect(normalizeServerUrl('https://192.168.29.250:8443')).toBe('https://192.168.29.250:8443')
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
    expect(errorFromResponse(500, { exc_type: 'QueryDeadlockError' }).code).toBe('conflict')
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
    await s.signIn()
    expect(s.getState()).toEqual({ status: 'signed-in', user: { email: 'sales@example.test', fullName: 'Sales Test' } })
    expect(store.data['refresh_token::http://x']).toBe('R1')
    expect(Object.values(store.data).join()).not.toContain('pw')
    expect(await s.getAccessToken()).toBe('A1')
    const req = vi.mocked(flowOk.obtainAuthorizationCode).mock.calls.at(-1)![0]
    expect(req.codeChallenge).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(Object.keys(req).sort()).toEqual(['baseUrl', 'clientId', 'codeChallenge', 'redirectUri', 'scope', 'state']) // no credentials reach the platform step
  })

  it('lets the user abandon a sign-in that is waiting for the browser', async () => {
    const { transport } = fakeServer()
    let abandon: (e: Error) => void = () => undefined
    let started = false
    const flow: AuthorizationFlow = {
      obtainAuthorizationCode: () => new Promise((_, reject) => ((started = true), (abandon = reject))),
      cancel: () => abandon(new ApiError('cancelled', 'Sign-in was cancelled.')),
    }
    const s = new SessionManager({ config: cfg, store: memoryStore(), flow, transport })
    const pending = s.signIn()
    expect(s.getState().status).toBe('signing-in')
    await vi.waitFor(() => expect(started).toBe(true)) // let the flow start
    await s.cancelSignIn()
    await expect(pending).rejects.toMatchObject({ code: 'cancelled' })
    expect(s.getState()).toEqual({ status: 'signed-out' })
  })

  it('rejects a response whose state does not match', async () => {
    const { transport } = fakeServer()
    const bad: AuthorizationFlow = { obtainAuthorizationCode: async () => ({ code: 'C', state: 'forged' }) }
    const s = new SessionManager({ config: cfg, store: memoryStore(), flow: bad, transport })
    await expect(s.signIn()).rejects.toBeInstanceOf(ApiError)
    expect(s.getState().status).toBe('signed-out')
  })

  it('refreshes shortly before expiry, and only once for concurrent callers', async () => {
    const { transport, seen } = fakeServer()
    let t = 1_000_000
    const s = new SessionManager({ config: cfg, store: memoryStore(), flow: flowOk, transport, now: () => t })
    await s.signIn()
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
    await s.signIn()
    expect(await s.refreshAfterUnauthorized()).toBe(false)
    expect(s.getState()).toEqual({ status: 'signed-out', reason: 'expired' })
  })

  it('signs out: clears the secure store, forgets tokens and tells the server', async () => {
    const { transport, seen } = fakeServer()
    const store = memoryStore()
    const s = new SessionManager({ config: cfg, store, flow: flowOk, transport })
    await s.signIn()
    await s.signOut()
    expect(store.data['refresh_token::http://x']).toBeUndefined()
    expect(await s.getAccessToken()).toBeNull()
    expect(s.getState()).toEqual({ status: 'signed-out', reason: 'user' })
    expect(seen.some((x) => x.endsWith('revoke_token'))).toBe(true)
  })
})

describe('PasswordSession', () => {
  const BASE = 'http://x'
  /** A fake platform: the "server" knows one user, one session id, and optionally wants a code. */
  function fake(opts: { twoFactor?: boolean; reachable?: boolean } = {}) {
    const log: string[] = []
    let sessionAlive = false
    let stored = false
    const auth: CredentialAuth = {
      async login(req) {
        log.push(`login ${req.tmpId ? 'step2' : 'step1'}`)
        if (req.tmpId) {
          if (req.otp !== '123456') throw new ApiError('unauthenticated', 'Incorrect verification code.')
          sessionAlive = stored = true
          return { status: 'ok' }
        }
        if (req.username !== 'sales@example.test' || req.password !== 'right') throw new ApiError('unauthenticated', 'Incorrect username or password.')
        if (opts.twoFactor) return { status: 'verification', tmpId: 'T1', method: 'OTP App' }
        sessionAlive = stored = true
        return { status: 'ok' }
      },
      async restore() {
        return stored
      },
      async end(_b, o) {
        log.push(`end revoke=${o.revoke}`)
        stored = false
        if (o.revoke) sessionAlive = false
      },
    }
    const transport: Transport = async (url) => {
      if (opts.reachable === false) throw new TypeError('offline')
      if (!sessionAlive) return json(401, {})
      if (url.endsWith('get_logged_user')) return json(200, { message: 'sales@example.test' })
      return json(200, { data: { full_name: 'Sales Test' } })
    }
    return { auth, transport, log, kill: () => (sessionAlive = false), get stored() { return stored } }
  }
  const make = (f: ReturnType<typeof fake>) => new PasswordSession({ baseUrl: BASE, auth: f.auth, transport: f.transport })

  it('signs in with valid credentials and shows who the user is', async () => {
    const f = fake()
    const s = make(f)
    await s.signIn('sales@example.test', 'right')
    expect(s.getState()).toEqual({ status: 'signed-in', user: { email: 'sales@example.test', fullName: 'Sales Test' } })
  })

  it('refuses invalid credentials and stays signed out', async () => {
    const s = make(fake())
    await expect(s.signIn('sales@example.test', 'wrong')).rejects.toMatchObject({ code: 'unauthenticated' })
    expect(s.getState()).toEqual({ status: 'signed-out' })
  })

  it('asks for the verification code when the server wants one, and lets a wrong code be retried', async () => {
    const s = make(fake({ twoFactor: true }))
    await s.signIn('sales@example.test', 'right')
    expect(s.getState()).toEqual({ status: 'verification', method: 'OTP App' })
    await expect(s.submitVerification('000000')).rejects.toMatchObject({ code: 'unauthenticated' })
    expect(s.getState().status).toBe('verification')
    await s.submitVerification(' 123456 ')
    expect(s.getState().status).toBe('signed-in')
  })

  it('keeps no trace of the password: only the username and password reach login(), nothing else does', async () => {
    const seen: unknown[] = []
    const f = fake()
    const spy: CredentialAuth = { ...f.auth, login: async (r) => (seen.push(r), f.auth.login(r)) }
    const s = new PasswordSession({ baseUrl: BASE, auth: spy, transport: f.transport })
    await s.signIn('sales@example.test', 'right')
    expect(JSON.stringify(s)).not.toContain('right')
    expect(JSON.stringify(s.getState())).not.toContain('right')
    expect(seen).toHaveLength(1)
  })

  it('restores a stored session silently, and reports one the server has since ended', async () => {
    const f = fake()
    await make(f).signIn('sales@example.test', 'right')
    expect(await make(f).restore()).toBe('restored')
    f.kill() // timeout or revocation on the server while the app was closed
    const s = make(f)
    expect(await s.restore()).toBe('expired')
    expect(s.getState()).toEqual({ status: 'signed-out', reason: 'expired' })
    expect(f.stored).toBe(false)
  })

  it('treats a 401 on a later request as the end of the session', async () => {
    const f = fake()
    const s = make(f)
    await s.signIn('sales@example.test', 'right')
    f.kill()
    expect(await s.refreshAfterUnauthorized()).toBe(false)
    expect(s.getState()).toEqual({ status: 'signed-out', reason: 'expired' })
    expect(f.stored).toBe(false)
  })

  it('keeps the stored session when the server is merely unreachable at start-up', async () => {
    const f = fake()
    await make(f).signIn('sales@example.test', 'right')
    const offline = fake({ reachable: false })
    offline.auth.restore = async () => true
    const s = new PasswordSession({ baseUrl: BASE, auth: offline.auth, transport: offline.transport })
    expect(await s.restore()).toBe('unreachable')
    expect(offline.log).not.toContain('end revoke=false')
  })

  it('signs out by ending the session on the server', async () => {
    const f = fake()
    const s = make(f)
    await s.signIn('sales@example.test', 'right')
    await s.signOut()
    expect(s.getState()).toEqual({ status: 'signed-out', reason: 'user' })
    expect(f.log).toContain('end revoke=true')
  })
})

describe('ended sessions look like 403 to Frappe', () => {
  it('turns a 403 into "session ended" only when the session check fails; a genuine refusal stays a 403', async () => {
    let sessionAlive = true
    const transport: Transport = async (url) => {
      if (url.endsWith('get_logged_user')) return sessionAlive ? json(200, { message: 'u@example.test' }) : json(401, {})
      if (url.includes('/api/resource/User/')) return json(200, { data: { full_name: 'U' } })
      return json(403, { exc_type: 'PermissionError' }) // what both "no role" and "ended session" look like
    }
    const auth: CredentialAuth = { login: async () => ({ status: 'ok' }), restore: async () => false, end: async () => undefined }
    const s = new PasswordSession({ baseUrl: 'http://x', auth, transport })
    const c = new FrappeClient({ baseUrl: 'http://x', transport, tokens: s })
    await s.signIn('u', 'p')
    await expect(c.list('GL Entry', { fields: ['name'] })).rejects.toMatchObject({ code: 'forbidden' })
    expect(s.getState().status).toBe('signed-in')
    sessionAlive = false
    await new Promise((r) => setTimeout(r, 5_100)) // the shared check is reused for a few seconds
    await expect(c.list('GL Entry', { fields: ['name'] })).rejects.toMatchObject({ code: 'unauthenticated' })
    expect(s.getState()).toEqual({ status: 'signed-out', reason: 'expired' })
  }, 15_000)
})

describe('createFetchCredentials (the mobile sign-in layer)', () => {
  const BASE = 'https://erp.example.com'
  const SID = '0123456789abcdef0123456789abcdef'
  function setup(handler: (url: string, init: RequestInit) => Response) {
    const calls: { url: string; init: RequestInit }[] = []
    const f = (async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return handler(url, init)
    }) as unknown as typeof fetch
    const store = memoryStore()
    return { ...createFetchCredentials({ fetch: f, store }), store, calls }
  }
  const loginOk = () => new Response('{"message":"Logged In"}', { status: 200, headers: { 'set-cookie': `system_user=yes; Path=/, sid=${SID}; HttpOnly; Path=/` } })

  it('reads the session id even when iOS merges Set-Cookie headers, and ignores the guest id', () => {
    expect(sidFromSetCookie([`system_user=yes; Path=/, sid=${SID}; HttpOnly`])).toBe(SID)
    expect(sidFromSetCookie(['sid=Guest; Path=/'])).toBeUndefined()
    expect(sidFromSetCookie(['full_name=Sid%20Test; Path=/'])).toBeUndefined()
  })

  it('signs in, stores only the session id, and attaches it to that server only, with the OS cookie jar off', async () => {
    const { auth, transport, store, calls } = setup((url) => (url.endsWith('/login') ? loginOk() : new Response('{}', { status: 200 })))
    expect(await auth.login({ baseUrl: BASE, username: 'u', password: 'secret-pw' })).toEqual({ status: 'ok' })
    expect(store.data[`sid::${BASE}`]).toBe(SID)
    expect(Object.values(store.data).join()).not.toContain('secret-pw')
    await transport(`${BASE}/api/resource/Customer`, { method: 'GET' })
    await transport('https://other.example.com/x', { method: 'GET' })
    const [, own, other] = calls
    expect(new Headers(own!.init.headers).get('cookie')).toBe(`sid=${SID}`)
    expect(new Headers(other!.init.headers).get('cookie')).toBeNull()
    expect(own!.init.credentials).toBe('omit')
  })

  it('maps a refusal and a two-factor request', async () => {
    const bad = setup(() => new Response('{"message":"Invalid login credentials"}', { status: 401 }))
    await expect(bad.auth.login({ baseUrl: BASE, username: 'u', password: 'x' })).rejects.toMatchObject({ code: 'unauthenticated', message: 'Incorrect username or password.' })
    const mfa = setup(() => new Response('{"tmp_id":"T9","verification":{"method":"OTP App"}}', { status: 200 }))
    expect(await mfa.auth.login({ baseUrl: BASE, username: 'u', password: 'x' })).toEqual({ status: 'verification', tmpId: 'T9', method: 'OTP App' })
    await mfa.auth.login({ baseUrl: BASE, tmpId: 'T9', otp: '123456' })
    expect(String(new URLSearchParams(String(mfa.calls[1]!.init.body)))).toBe('tmp_id=T9&otp=123456') // second step sends no password
  })

  it('refuses to send anything over plain http to another machine', async () => {
    const { auth } = setup(() => loginOk())
    await expect(auth.login({ baseUrl: 'http://192.168.1.20:8000', username: 'u', password: 'x' })).rejects.toMatchObject({ code: 'validation' })
  })

  it('restores from the secure store and signs out by deleting the session on the server', async () => {
    const { auth, store, calls } = setup(() => new Response('{}', { status: 200 }))
    store.data[`sid::${BASE}`] = SID
    expect(await auth.restore(BASE)).toBe(true)
    await auth.end(BASE, { revoke: true })
    expect(calls[0]!.url).toBe(`${BASE}/api/method/logout`)
    expect(new Headers(calls[0]!.init.headers).get('cookie')).toBe(`sid=${SID}`)
    expect(store.data[`sid::${BASE}`]).toBeUndefined()
  })
})
