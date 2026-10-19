import { ApiError, serverMessage } from './errors'
import { isLoopbackHost } from './config'
import type { Transport } from './client'
import type { CredentialAuth, LoginResult } from './password-session'
import type { SecureStore } from './session'

/**
 * Standard Frappe session sign-in for platforms whose HTTP layer lets JavaScript see Set-Cookie and send a Cookie
 * header (React Native on Android and iOS). Same behaviour as the Windows app's Rust layer: post the credentials
 * once, keep only the session id (in the platform's secure store), attach it to requests for that server only, and
 * never use the OS cookie jar (requests go out with credentials omitted).
 */

/** Finds the session id in Set-Cookie values. iOS may merge several headers into one comma-separated string. */
export function sidFromSetCookie(values: readonly string[]): string | undefined {
  for (const value of values) {
    const m = /(?:^|[,;\s])sid=([A-Za-z0-9]{16,})(?=[;,\s]|$)/.exec(value)
    if (m && m[1] !== 'Guest') return m[1]
  }
  return undefined
}

function setCookieValues(h: Headers): string[] {
  const withList = h as Headers & { getSetCookie?: () => string[] }
  const list = withList.getSetCookie?.() ?? []
  if (list.length) return list
  const single = h.get('set-cookie')
  return single ? [single] : []
}

const originOf = (url: string): string => new URL(url).origin
const keyFor = (origin: string): string => `sid::${origin}`

function requireSafeScheme(url: string): void {
  const u = new URL(url)
  if (u.protocol === 'https:' || (u.protocol === 'http:' && isLoopbackHost(u.hostname))) return
  throw new ApiError('validation', 'Passwords and data are only sent over https (plain http is allowed only on this device).')
}

export function createFetchCredentials(opts: { fetch: typeof fetch; store: SecureStore }): { auth: CredentialAuth; transport: Transport } {
  let current: { origin: string; sid: string } | undefined

  const send: Transport = (url, init) => {
    requireSafeScheme(url)
    const headers = new Headers(init.headers)
    headers.delete('cookie')
    if (current && originOf(url) === current.origin) headers.set('Cookie', `sid=${current.sid}`)
    return opts.fetch(url, { ...init, headers, credentials: 'omit', redirect: 'manual' as RequestRedirect })
  }

  const auth: CredentialAuth = {
    async login(req): Promise<LoginResult> {
      const origin = originOf(req.baseUrl)
      const form: Record<string, string> = req.tmpId ? { tmp_id: req.tmpId, otp: req.otp ?? '' } : { usr: req.username ?? '', pwd: req.password ?? '' }
      if (!req.tmpId && (!req.username || !req.password)) throw new ApiError('validation', 'Enter your username and password.')
      let res: Response
      try {
        res = await send(`${origin}/api/method/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
          body: new URLSearchParams(form).toString(),
        })
      } catch (e) {
        if (e instanceof ApiError) throw e
        throw new ApiError('network', 'Cannot reach the server. Check your connection and the server address.', undefined, e)
      }
      const text = await res.text()
      let body: Record<string, unknown> = {}
      try {
        body = text ? (JSON.parse(text) as Record<string, unknown>) : {}
      } catch {
        /* not JSON */
      }
      if (res.status === 200) {
        const sid = sidFromSetCookie(setCookieValues(res.headers))
        if (sid) {
          current = { origin, sid }
          await opts.store.set(keyFor(origin), sid).catch(() => undefined) // not persisted: the user signs in again next start
          return { status: 'ok' }
        }
        if (typeof body['tmp_id'] === 'string') {
          const method = (body['verification'] as { method?: unknown } | undefined)?.method
          return { status: 'verification', tmpId: body['tmp_id'], ...(typeof method === 'string' ? { method } : {}) }
        }
        throw new ApiError('server', 'The server accepted the sign-in but did not start a session.')
      }
      if (res.status === 401 || res.status === 403) {
        const message = serverMessage(body)
        throw new ApiError('unauthenticated', !message || message === 'Invalid login credentials' ? 'Incorrect username or password.' : message, res.status)
      }
      if (res.status >= 500) throw new ApiError('server', 'The server had a problem. Try again in a moment.', res.status)
      throw new ApiError('server', `Sign-in was refused (HTTP ${res.status}).`, res.status)
    },

    async restore(baseUrl) {
      const origin = originOf(baseUrl)
      const sid = await opts.store.get(keyFor(origin))
      if (!sid) return false
      current = { origin, sid }
      return true
    },

    async end(baseUrl, o) {
      const origin = originOf(baseUrl)
      if (o.revoke && current?.origin === origin) await send(`${origin}/api/method/logout`, { method: 'POST' }).catch(() => undefined)
      current = undefined
      await opts.store.delete(keyFor(origin)).catch(() => undefined)
    },
  }

  return { auth, transport: send }
}
