import { invoke } from '@tauri-apps/api/core'
import { fetch as tauriFetch } from '@tauri-apps/plugin-http'
import { ApiError, type ApiErrorCode, type AuthorizationFlow, type SecureStore, type Transport } from '@monika/api-client'

/** Everything that differs between the Windows app and a future mobile app lives behind these three. */
export interface Platform {
  store: SecureStore
  flow: AuthorizationFlow
  transport: Transport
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

export const tauriPlatform: Platform = {
  store: {
    get: (key) => command<string | null>('secret_get', { key }),
    set: (key, value) => command<void>('secret_set', { key, value }),
    delete: (key) => command<void>('secret_delete', { key }),
  },
  flow: {
    obtainAuthorizationCode: (req) => command('oauth_authorize', { ...req }),
  },
  transport: (url, init) => tauriFetch(url, init),
}
