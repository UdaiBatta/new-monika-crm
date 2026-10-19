import { invoke } from '@tauri-apps/api/core'
import { ApiError, type ApiErrorCode, type AuthorizationFlow, type CredentialAuth, type SecureStore, type Transport } from '@monika/api-client'

/** Everything that differs between the Windows app and a future mobile app lives behind these. */
export interface Platform {
  store: SecureStore
  /** Sign in inside the app with username and password (the default). */
  credentials: CredentialAuth
  /** The only route to the server; attaches the stored session. */
  transport: Transport
  /** Sign in through the system browser; kept for a possible future single-sign-on option, not used by default. */
  flow?: AuthorizationFlow
}

const CODES: readonly ApiErrorCode[] = ['network', 'timeout', 'unauthenticated', 'forbidden', 'not_found', 'conflict', 'validation', 'server', 'invalid_response', 'cancelled']

/** Rust commands reject with `{ code, message }`. */
export function fromCommandError(e: unknown): ApiError {
  if (typeof e === 'object' && e !== null && 'code' in e && 'message' in e) {
    const { code, message } = e as { code: string; message: string }
    return new ApiError((CODES as readonly string[]).includes(code) ? (code as ApiErrorCode) : 'server', String(message))
  }
  return new ApiError('server', typeof e === 'string' ? e : 'Something went wrong inside the app.')
}

async function command<T>(name: string, args: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(name, args)
  } catch (e) {
    throw fromCommandError(e)
  }
}

const NO_BODY = new Set([101, 204, 205, 304])

/** fetch-shaped wrapper over the Rust `api_request` command. */
export const rustTransport: Transport = async (url, init) => {
  const signal = init.signal
  if (signal?.aborted) throw new DOMException('aborted', 'AbortError')
  const body = typeof init.body === 'string' ? init.body : init.body instanceof URLSearchParams ? init.body.toString() : undefined
  const call = command<{ status: number; headers: [string, string][]; body: string }>('api_request', {
    req: { method: init.method ?? 'GET', url, headers: [...new Headers(init.headers).entries()], body },
  })
  const aborted = new Promise<never>((_, reject) => signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true }))
  const res = await Promise.race([call, aborted])
  return new Response(NO_BODY.has(res.status) ? null : res.body, { status: res.status, headers: res.headers })
}

export const tauriPlatform: Platform = {
  store: {
    get: (key) => command<string | null>('secret_get', { key }),
    set: (key, value) => command<void>('secret_set', { key, value }),
    delete: (key) => command<void>('secret_delete', { key }),
  },
  credentials: {
    login: (r) => command('session_login', { baseUrl: r.baseUrl, username: r.username, password: r.password, tmpId: r.tmpId, otp: r.otp }),
    restore: (baseUrl) => command<boolean>('session_restore', { baseUrl }),
    end: (baseUrl, o) => command<void>('session_end', { baseUrl, revoke: o.revoke }),
  },
  transport: rustTransport,
  flow: {
    obtainAuthorizationCode: (req) => command('oauth_authorize', { ...req }),
    cancel: () => void command('oauth_cancel', {}).catch(() => undefined),
  },
}
