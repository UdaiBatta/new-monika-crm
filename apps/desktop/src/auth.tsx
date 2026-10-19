import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { FrappeClient, SessionManager, normalizeServerUrl, type SessionState } from '@monika/api-client'
import { OAUTH_CLIENT_ID, OAUTH_REDIRECT_URI, OAUTH_SCOPE, loadServerUrl, saveServerUrl } from './env'
import type { Platform } from './platform'

interface AuthValue {
  state: SessionState
  serverUrl: string
  client: FrappeClient
  oauthConfigured: boolean
  signIn(username: string, password: string): Promise<void>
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

function build(platform: Platform, rawUrl: string, clientId: string) {
  const baseUrl = normalizeServerUrl(rawUrl)
  const session = new SessionManager({
    config: { baseUrl, clientId, redirectUri: OAUTH_REDIRECT_URI, scope: OAUTH_SCOPE },
    store: platform.store,
    flow: platform.flow,
    transport: platform.transport,
  })
  return { baseUrl, session, client: new FrappeClient({ baseUrl, transport: platform.transport, tokens: session }) }
}

export function AuthProvider({ platform, clientId = OAUTH_CLIENT_ID, initialServerUrl, children }: { platform: Platform; clientId?: string; initialServerUrl?: string; children: ReactNode }) {
  const [serverUrl, setServerUrl] = useState(() => initialServerUrl ?? loadServerUrl())
  const built = useMemo(() => {
    try {
      return build(platform, serverUrl, clientId)
    } catch {
      return build(platform, 'http://127.0.0.1:8000', clientId) // unusable saved address; the sign-in form lets the user fix it
    }
  }, [platform, serverUrl, clientId])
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
      oauthConfigured: clientId !== '',
      signIn: (username, password) => built.session.signIn(username, password),
      signOut: () => built.session.signOut(),
      changeServer: (url) => {
        const normalized = normalizeServerUrl(url)
        saveServerUrl(normalized)
        setServerUrl(normalized)
      },
    }),
    [state, built, clientId],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
