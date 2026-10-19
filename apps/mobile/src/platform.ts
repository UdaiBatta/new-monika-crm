import * as SecureStore from 'expo-secure-store'
import { createFetchCredentials, type SecureStore as Store } from '@monika/api-client'

/** Keychain (iOS) / Keystore-backed storage (Android). Keys may only contain letters, digits, '.', '-' and '_'. */
const safe = (key: string): string => key.replace(/[^A-Za-z0-9._-]/g, '_')
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY } // never synced or backed up

export const secureStore: Store = {
  get: (key) => SecureStore.getItemAsync(safe(key), options),
  set: (key, value) => SecureStore.setItemAsync(safe(key), value, options),
  delete: (key) => SecureStore.deleteItemAsync(safe(key), options),
}

/** The same standard-Frappe-session sign-in layer the live tests run against the real server. */
export const { auth: credentials, transport } = createFetchCredentials({ fetch: globalThis.fetch.bind(globalThis), store: secureStore })
