import { ApiError, isApiError } from './errors'
import type { TokenProvider, Transport } from './client'
import { exchangeAuthorizationCode, refreshTokens, revokeToken, type OAuthConfig, type TokenSet } from './oauth'
import { codeChallengeS256, generateCodeVerifier, generateState } from './pkce'

/** Where the long-lived refresh token lives. Desktop: Windows Credential Manager. Mobile: Keychain / Keystore. */
export interface SecureStore {
  get(key: string): Promise<string | null>
  set(key: string, value: string): Promise<void>
  delete(key: string): Promise<void>
}

export interface AuthorizationRequest {
  baseUrl: string
  clientId: string
  redirectUri: string
  scope: string
  state: string
  codeChallenge: string
}

/**
 * Platform specific step: the user proves who they are to the server in the system browser (never inside the app,
 * so the app never sees a password and the server's own login page, including two-factor, is used) and the server
 * hands back a one-time code on a redirect the platform captures.
 * The code verifier never leaves the shared code, so a platform implementation cannot weaken PKCE.
 */
export interface AuthorizationFlow {
  obtainAuthorizationCode(req: AuthorizationRequest): Promise<{ code: string; state: string }>
  /** Abandon a pending obtainAuthorizationCode (the user closed the browser); it then rejects with a `cancelled` ApiError. */
  cancel?(): void | Promise<void>
}

export interface SessionUser {
  email: string
  fullName: string
}

export type SessionState =
  | { status: 'restoring' }
  | { status: 'signed-out'; reason?: 'user' | 'expired' | 'unreachable' }
  | { status: 'signing-in' }
  | { status: 'verification'; method?: string } // the server wants a two-factor code
  | { status: 'signed-in'; user: SessionUser }

export interface SessionOptions {
  config: OAuthConfig
  store: SecureStore
  flow: AuthorizationFlow
  transport?: Transport
  now?: () => number
  /** refresh this long before the access token really expires */
  skewMs?: number
}

const storeKey = (baseUrl: string) => `refresh_token::${baseUrl}`

export class SessionManager implements TokenProvider {
  private state: SessionState = { status: 'signed-out' }
  private tokens: TokenSet | undefined
  private refreshing: Promise<boolean> | undefined
  private readonly listeners = new Set<(s: SessionState) => void>()
  private readonly now: () => number
  private readonly skew: number

  constructor(private readonly opts: SessionOptions) {
    this.now = opts.now ?? Date.now
    this.skew = opts.skewMs ?? 60_000
  }

  getState = (): SessionState => this.state

  subscribe = (fn: (s: SessionState) => void): (() => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private set(next: SessionState) {
    this.state = next
    for (const l of this.listeners) l(next)
  }

  /** Opens the platform sign-in flow; only the resulting tokens are kept. */
  async signIn(): Promise<void> {
    this.set({ status: 'signing-in' })
    try {
      const verifier = generateCodeVerifier()
      const state = generateState()
      const { config } = this.opts
      const granted = await this.opts.flow.obtainAuthorizationCode({
        baseUrl: config.baseUrl,
        clientId: config.clientId,
        redirectUri: config.redirectUri,
        scope: config.scope,
        state,
        codeChallenge: await codeChallengeS256(verifier),
      })
      if (granted.state !== state) throw new ApiError('invalid_response', 'The sign-in response did not match this request. Try again.')
      const tokens = await exchangeAuthorizationCode(config, granted.code, verifier, this.opts.transport, this.now())
      await this.adopt(tokens)
    } catch (e) {
      this.set({ status: 'signed-out' })
      throw e
    }
  }

  /** Called on start-up: silently signs in again if a refresh token was stored. */
  async restore(): Promise<'restored' | 'no-session' | 'unreachable' | 'expired'> {
    this.set({ status: 'restoring' })
    const stored = await this.opts.store.get(storeKey(this.opts.config.baseUrl))
    if (!stored) {
      this.set({ status: 'signed-out' })
      return 'no-session'
    }
    try {
      await this.adopt(await refreshTokens(this.opts.config, stored, this.opts.transport, this.now()))
      return 'restored'
    } catch (e) {
      if (isApiError(e) && e.code === 'unauthenticated') {
        await this.opts.store.delete(storeKey(this.opts.config.baseUrl))
        this.set({ status: 'signed-out', reason: 'expired' })
        return 'expired'
      }
      // keep the stored token: the server may just be offline
      this.set({ status: 'signed-out', reason: 'unreachable' })
      return 'unreachable'
    }
  }

  /** The user gave up waiting for the browser. */
  async cancelSignIn(): Promise<void> {
    await this.opts.flow.cancel?.()
  }

  async signOut(): Promise<void> {
    const t = this.tokens
    this.tokens = undefined
    await this.opts.store.delete(storeKey(this.opts.config.baseUrl)).catch(() => undefined)
    this.set({ status: 'signed-out', reason: 'user' })
    if (t) {
      await revokeToken(this.opts.config, t.refreshToken ?? t.accessToken, this.opts.transport)
      if (t.refreshToken) await revokeToken(this.opts.config, t.accessToken, this.opts.transport)
    }
  }

  async getAccessToken(): Promise<string | null> {
    if (!this.tokens) return null
    if (this.tokens.expiresAt - this.now() <= this.skew) await this.refreshOnce()
    return this.tokens?.accessToken ?? null
  }

  refreshAfterUnauthorized = (): Promise<boolean> => this.refreshOnce()

  /** Many requests failing at once must trigger exactly one refresh. */
  private refreshOnce(): Promise<boolean> {
    if (!this.refreshing) {
      this.refreshing = this.doRefresh().finally(() => {
        this.refreshing = undefined
      })
    }
    return this.refreshing
  }

  private async doRefresh(): Promise<boolean> {
    const refresh = this.tokens?.refreshToken ?? (await this.opts.store.get(storeKey(this.opts.config.baseUrl)))
    if (!refresh) {
      await this.expire()
      return false
    }
    try {
      const next = await refreshTokens(this.opts.config, refresh, this.opts.transport, this.now())
      this.tokens = next
      if (next.refreshToken && next.refreshToken !== refresh) await this.opts.store.set(storeKey(this.opts.config.baseUrl), next.refreshToken)
      return true
    } catch (e) {
      if (isApiError(e) && e.code === 'unauthenticated') {
        await this.expire()
        return false
      }
      return false // temporary failure: keep the session, the caller reports the error
    }
  }

  private async expire() {
    this.tokens = undefined
    await this.opts.store.delete(storeKey(this.opts.config.baseUrl)).catch(() => undefined)
    this.set({ status: 'signed-out', reason: 'expired' })
  }

  private async adopt(tokens: TokenSet) {
    this.tokens = tokens
    if (tokens.refreshToken) await this.opts.store.set(storeKey(this.opts.config.baseUrl), tokens.refreshToken)
    const user = await this.fetchUser(tokens.accessToken)
    this.set({ status: 'signed-in', user })
  }

  private async fetchUser(accessToken: string): Promise<SessionUser> {
    const transport: Transport = this.opts.transport ?? ((u, i) => globalThis.fetch(u, i))
    try {
      const res = await transport(`${this.opts.config.baseUrl}/api/method/frappe.integrations.oauth2.openid_profile`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
      })
      if (res.ok) {
        const p = (await res.json()) as Record<string, unknown>
        const email = typeof p['email'] === 'string' ? p['email'] : typeof p['sub'] === 'string' ? p['sub'] : ''
        const name = typeof p['name'] === 'string' ? p['name'] : email
        if (email) return { email, fullName: name }
      }
      const who = await transport(`${this.opts.config.baseUrl}/api/method/frappe.auth.get_logged_user`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
      })
      const j = (await who.json()) as { message?: string }
      const email = j.message ?? ''
      return { email, fullName: email }
    } catch {
      return { email: '', fullName: '' }
    }
  }
}
