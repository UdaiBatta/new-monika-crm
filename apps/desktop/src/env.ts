/** Build-time default; the server address can also be changed on the sign-in screen (kept in local storage). */
export const DEFAULT_SERVER_URL: string = import.meta.env.VITE_MONIKA_API_URL ?? 'http://127.0.0.1:8000'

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
