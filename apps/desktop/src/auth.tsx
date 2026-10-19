import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { FrappeClient, PasswordSession, normalizeServerUrl, type SessionState } from '@monika/api-client'
import { loadServerUrl, saveServerUrl } from './env'
import type { Platform } from './platform'

interface AuthValue {
  state: SessionState
  serverUrl: string
  client: FrappeClient
  /** Rejects with a readable ApiError when the sign-in is refused. */
  signIn(username: string, password: string): Promise<void>
  /** Second step when the server asks for a two-factor code. */
  submitVerification(code: string): Promise<void>
  cancelVerification(): Promise<void>
  signOut(): Promise<void>
  /** Throws ServerUrlError (readable message) when the address is not acceptable. */
  changeServer(url: string): void
}

const AuthContext = createContext<AuthValue | null>(null)

export const useAuth = (): AuthValue => {
  const v = useContext(AuthContext)
  if (!v) throw new Error('useAuth outside AuthProvider')
  return v
}

function build(platform: Platform, rawUrl: string) {
  const baseUrl = normalizeServerUrl(rawUrl)
  const session = new PasswordSession({ baseUrl, auth: platform.credentials, transport: platform.transport })
  return { baseUrl, session, client: new FrappeClient({ baseUrl, transport: platform.transport, tokens: session }) }
}

export function AuthProvider({ platform, initialServerUrl, children }: { platform: Platform; initialServerUrl?: string; children: ReactNode }) {
  const [serverUrl, setServerUrl] = useState(() => initialServerUrl ?? loadServerUrl())
  const built = useMemo(() => {
    try {
      return build(platform, serverUrl)
    } catch {
      return build(platform, 'http://127.0.0.1:8000') // unusable saved address; the sign-in form lets the user fix it
    }
  }, [platform, serverUrl])
  const [state, setState] = useState<SessionState>(built.session.getState())

  useEffect(() => {
    setState(built.session.getState())
    const unsubscribe = built.session.subscribe(setState)
    void built.session.restore()
    return unsubscribe
  }, [built])

  const value = useMemo<AuthValue>(
    () => ({
      state,
      serverUrl: built.baseUrl,
      client: built.client,
      signIn: (username, password) => built.session.signIn(username, password),
      submitVerification: (code) => built.session.submitVerification(code),
      cancelVerification: () => built.session.cancelVerification(),
      signOut: () => built.session.signOut(),
      changeServer: (url) => {
        const normalized = normalizeServerUrl(url)
        saveServerUrl(normalized)
        setServerUrl(normalized)
      },
    }),
    [state, built],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
