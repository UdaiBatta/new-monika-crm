import { normalizeServerUrl } from '@monika/api-client'
import { secureStore } from './platform'

/** A phone is never "this device" for the server, so plain http is refused outright. */
export const checkServer = (raw: string): string => normalizeServerUrl(raw, { allowInsecureLocal: false })

const KEY = 'server_url'

export async function loadServerUrl(): Promise<string> {
  return (await secureStore.get(KEY).catch(() => null)) ?? process.env['EXPO_PUBLIC_MONIKA_API_URL'] ?? ''
}

export const saveServerUrl = (url: string): Promise<void> => secureStore.set(KEY, url).catch(() => undefined)
