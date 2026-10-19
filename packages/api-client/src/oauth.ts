import { ApiError, errorFromResponse } from './errors'
import type { Transport } from './client'

export interface OAuthConfig {
  baseUrl: string
  clientId: string
  redirectUri: string
  scope: string
}

export interface TokenSet {
  accessToken: string
  refreshToken: string | undefined
  /** epoch milliseconds */
  expiresAt: number
}

const TOKEN_PATH = '/api/method/frappe.integrations.oauth2.get_token'
const REVOKE_PATH = '/api/method/frappe.integrations.oauth2.revoke_token'

const defaultTransport: Transport = (url, init) => globalThis.fetch(url, init)

async function postForm(cfg: OAuthConfig, path: string, form: Record<string, string>, transport: Transport): Promise<{ status: number; body: unknown }> {
  let res: Response
  try {
    res = await transport(cfg.baseUrl + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams(form).toString(),
    })
  } catch (e) {
    throw new ApiError('network', 'Cannot reach the server. Check your connection and the server address.', undefined, e)
  }
  const text = await res.text()
  let body: unknown
  try {
    body = text ? JSON.parse(text) : undefined
  } catch {
    body = undefined
  }
  return { status: res.status, body }
}

function toTokenSet(body: unknown, now: number, previousRefresh?: string): TokenSet {
  const b = (body ?? {}) as Record<string, unknown>
  if (typeof b['access_token'] !== 'string') throw new ApiError('invalid_response', 'The server did not return an access token.')
  const expiresIn = typeof b['expires_in'] === 'number' ? b['expires_in'] : 3600
  const refresh = typeof b['refresh_token'] === 'string' ? b['refresh_token'] : previousRefresh
  return { accessToken: b['access_token'], refreshToken: refresh, expiresAt: now + expiresIn * 1000 }
}

export async function exchangeAuthorizationCode(
  cfg: OAuthConfig,
  code: string,
  codeVerifier: string,
  transport: Transport = defaultTransport,
  now: number = Date.now(),
): Promise<TokenSet> {
  const { status, body } = await postForm(
    cfg,
    TOKEN_PATH,
    { grant_type: 'authorization_code', code, redirect_uri: cfg.redirectUri, client_id: cfg.clientId, code_verifier: codeVerifier },
    transport,
  )
  if (status !== 200) throw errorFromResponse(status === 400 || status === 403 ? 401 : status, body)
  return toTokenSet(body, now)
}

/** An invalid or revoked refresh token is reported as `unauthenticated` so the caller signs the user out. Frappe v16 answers 400 or 403 here (verified live), never 401. */
export async function refreshTokens(cfg: OAuthConfig, refreshToken: string, transport: Transport = defaultTransport, now: number = Date.now()): Promise<TokenSet> {
  const { status, body } = await postForm(cfg, TOKEN_PATH, { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: cfg.clientId }, transport)
  if (status !== 200) throw errorFromResponse(status === 400 || status === 403 ? 401 : status, body)
  return toTokenSet(body, now, refreshToken)
}

/** Best effort: revoking must never block sign-out. */
export async function revokeToken(cfg: OAuthConfig, token: string, transport: Transport = defaultTransport): Promise<void> {
  try {
    await postForm(cfg, REVOKE_PATH, { token, client_id: cfg.clientId }, transport)
  } catch {
    /* the local session is cleared regardless */
  }
}
