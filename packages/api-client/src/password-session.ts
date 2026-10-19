import { ApiError, isApiError } from './errors'
import type { TokenProvider, Transport } from './client'
import type { SessionState, SessionUser } from './session'

/**
 * First-party sign-in with the user's Frappe username and password, entered inside the app.
 *
 * The password goes to the platform step once and is never stored or kept here. What the server issues is the
 * standard Frappe session (a `sid`); the platform keeps it out of the UI code (Rust on Windows) and attaches it to
 * requests, so the shared client never handles it. Frappe enforces expiry, lock-outs, roles and (when enabled)
 * two-factor verification, and "Sign out" deletes the session on the server.
 */
export interface CredentialAuth {
  /** First step: username + password. Second step (two-factor): `tmpId` + `otp` instead. */
  login(req: { baseUrl: string; username?: string; password?: string; tmpId?: string; otp?: string }): Promise<LoginResult>
  /** Loads a previously stored session into the platform layer. False if there is none. */
  restore(baseUrl: string): Promise<boolean>
  /** Forget the session locally; `revoke` also asks the server to end it. */
  end(baseUrl: string, opts: { revoke: boolean }): Promise<void>
}

export type LoginResult = { status: 'ok' } | { status: 'verification'; tmpId: string; method?: string }

export interface PasswordSessionOptions {
  baseUrl: string
  auth: CredentialAuth
  /** Must attach the platform's session to requests for `baseUrl`. */
  transport: Transport
}

export class PasswordSession implements TokenProvider {
  private state: SessionState = { status: 'signed-out' }
  private pendingTmpId: string | undefined
  private readonly listeners = new Set<(s: SessionState) => void>()

  constructor(private readonly opts: PasswordSessionOptions) {}

  getState = (): SessionState => this.state

  subscribe = (fn: (s: SessionState) => void): (() => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private set(next: SessionState) {
    this.state = next
    for (const l of this.listeners) l(next)
  }

  async signIn(username: string, password: string): Promise<void> {
    this.set({ status: 'signing-in' })
    await this.step(() => this.opts.auth.login({ baseUrl: this.opts.baseUrl, username, password }))
  }

  /** Second sign-in step when the server asks for a verification code. */
  async submitVerification(code: string): Promise<void> {
    const tmpId = this.pendingTmpId
    if (!tmpId) throw new ApiError('validation', 'There is no sign-in waiting for a verification code.')
    await this.step(() => this.opts.auth.login({ baseUrl: this.opts.baseUrl, tmpId, otp: code.trim() }), true)
  }

  private async step(run: () => Promise<LoginResult>, keepVerification = false): Promise<void> {
    try {
      const result = await run()
      if (result.status === 'verification') {
        this.pendingTmpId = result.tmpId
        this.set({ status: 'verification', ...(result.method ? { method: result.method } : {}) })
        return
      }
      this.pendingTmpId = undefined
      this.set({ status: 'signed-in', user: await this.fetchUser() })
    } catch (e) {
      if (keepVerification && isApiError(e) && e.code === 'unauthenticated') {
        // wrong code: the user may try again with the same pending sign-in
        this.set({ status: 'verification' })
      } else {
        this.pendingTmpId = undefined
        await this.opts.auth.end(this.opts.baseUrl, { revoke: false }).catch(() => undefined)
        this.set({ status: 'signed-out' })
      }
      throw e
    }
  }

  /** Called on start-up: silently continues a stored session if the server still accepts it. */
  async restore(): Promise<'restored' | 'no-session' | 'unreachable' | 'expired'> {
    this.set({ status: 'restoring' })
    let found = false
    try {
      found = await this.opts.auth.restore(this.opts.baseUrl)
    } catch {
      found = false
    }
    if (!found) {
      this.set({ status: 'signed-out' })
      return 'no-session'
    }
    try {
      this.set({ status: 'signed-in', user: await this.fetchUser() })
      return 'restored'
    } catch (e) {
      if (isApiError(e) && (e.code === 'unauthenticated' || e.code === 'forbidden')) {
        await this.opts.auth.end(this.opts.baseUrl, { revoke: false }).catch(() => undefined)
        this.set({ status: 'signed-out', reason: 'expired' })
        return 'expired'
      }
      this.set({ status: 'signed-out', reason: 'unreachable' }) // keep the stored session: the server may just be offline
      return 'unreachable'
    }
  }

  /** The server session is deleted, then the local copy; the screen changes first so it never looks stuck. */
  async signOut(): Promise<void> {
    this.pendingTmpId = undefined
    this.set({ status: 'signed-out', reason: 'user' })
    await this.opts.auth.end(this.opts.baseUrl, { revoke: true }).catch(() => undefined)
  }

  /** Abandon a pending verification-code step. */
  async cancelVerification(): Promise<void> {
    this.pendingTmpId = undefined
    this.set({ status: 'signed-out' })
  }

  // --- TokenProvider: nothing to add to requests (the platform attaches the session); a 401 means the session is gone.
  getAccessToken = async (): Promise<string | null> => null

  refreshAfterUnauthorized = async (): Promise<boolean> => {
    if (this.state.status === 'signed-in') {
      await this.opts.auth.end(this.opts.baseUrl, { revoke: false }).catch(() => undefined)
      this.set({ status: 'signed-out', reason: 'expired' })
    }
    return false
  }

  private validity: { at: number; ok: Promise<boolean> } | undefined

  /** One cheap check shared by simultaneous 403s (a dashboard has several), so a real "no access" costs one extra request. */
  sessionStillValid = (): Promise<boolean> => {
    if (this.state.status !== 'signed-in') return Promise.resolve(false)
    if (!this.validity || Date.now() - this.validity.at > 5_000) {
      const ok = this.fetchUser().then(
        () => true,
        (e) => !(isApiError(e) && e.code === 'unauthenticated'), // an unreachable server is not proof the session ended
      )
      this.validity = { at: Date.now(), ok }
    }
    return this.validity.ok
  }

  private async fetchUser(): Promise<SessionUser> {
    const base = this.opts.baseUrl
    const get = async (path: string): Promise<unknown> => {
      let res: Response
      try {
        res = await this.opts.transport(`${base}${path}`, { method: 'GET', headers: { Accept: 'application/json' } })
      } catch (e) {
        throw new ApiError('network', 'Cannot reach the server. Check your connection and the server address.', undefined, e)
      }
      if (res.status === 401) throw new ApiError('unauthenticated', 'Your session has ended. Please sign in again.', 401)
      if (res.status === 403) throw new ApiError('forbidden', 'This sign-in is not allowed to use the app.', 403)
      if (!res.ok) throw new ApiError('server', 'The server could not confirm your sign-in.', res.status)
      return (await res.json().catch(() => undefined)) as unknown
    }
    const who = (await get('/api/method/frappe.auth.get_logged_user')) as { message?: unknown } | undefined
    const email = typeof who?.message === 'string' ? who.message : ''
    if (!email || email === 'Guest') throw new ApiError('unauthenticated', 'Your session has ended. Please sign in again.', 401)
    let fullName = ''
    try {
      const doc = (await get(`/api/resource/User/${encodeURIComponent(email)}?fields=${encodeURIComponent('["full_name"]')}`)) as { data?: { full_name?: unknown } } | undefined
      if (typeof doc?.data?.full_name === 'string') fullName = doc.data.full_name
    } catch {
      /* the name is a nicety; the email is enough */
    }
    return { email, fullName }
  }
}
