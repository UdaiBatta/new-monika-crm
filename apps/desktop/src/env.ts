/** Build-time defaults; the server address can also be changed on the sign-in screen (kept in localStorage). */
export const DEFAULT_SERVER_URL: string = import.meta.env.VITE_MONIKA_API_URL ?? 'http://127.0.0.1:8000'
export const OAUTH_CLIENT_ID: string = import.meta.env.VITE_MONIKA_OAUTH_CLIENT_ID ?? ''
/** Registered with the OAuth client; the app never listens on it, it only reads the redirect header. */
export const OAUTH_REDIRECT_URI = 'http://127.0.0.1:53682/callback'
export const OAUTH_SCOPE = 'all openid'

const KEY = 'monika.serverUrl'

export function loadServerUrl(): string {
  try {
    return localStorage.getItem(KEY) || DEFAULT_SERVER_URL
  } catch {
    return DEFAULT_SERVER_URL
  }
}

export function saveServerUrl(url: string): void {
  try {
    localStorage.setItem(KEY, url)
  } catch {
    /* storage unavailable: the default is used next time */
  }
}
