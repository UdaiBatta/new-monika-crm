import { useState, type FormEvent } from 'react'
import { isApiError, type SessionState } from '@monika/api-client'
import { useAuth } from '../auth'

function notice(state: SessionState): string | undefined {
  if (state.status !== 'signed-out') return undefined
  if (state.reason === 'expired') return 'Your session has ended. Please sign in again.'
  if (state.reason === 'unreachable') return 'The server could not be reached, so your saved sign-in was not used. Check the address and try again.'
  return undefined
}

export function Login() {
  const { state, serverUrl, signIn, changeServer, oauthConfigured } = useAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string>()
  const [editingServer, setEditingServer] = useState(false)
  const [serverDraft, setServerDraft] = useState(serverUrl)
  const busy = state.status === 'signing-in'

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(undefined)
    try {
      await signIn(username.trim(), password)
    } catch (err) {
      setPassword('')
      setError(isApiError(err) ? err.message : 'Sign-in failed. Please try again.')
    }
  }

  const saveServer = () => {
    try {
      changeServer(serverDraft)
      setError(undefined)
      setEditingServer(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That server address is not valid.')
    }
  }

  const info = notice(state)
  return (
    <main className="login">
      <form className="login-card" onSubmit={submit} aria-label="Sign in">
        <div className="brand-mark" aria-hidden>M</div>
        <h1>Monika Engineers</h1>
        <p className="muted">Sign in to continue</p>

        {!oauthConfigured && (
          <div className="state error compact" role="alert">
            <strong>This build has no sign-in client configured.</strong>
            <span className="muted">Set VITE_MONIKA_OAUTH_CLIENT_ID (see apps/desktop/.env.example).</span>
          </div>
        )}
        {info && !error && <div className="state compact" role="status">{info}</div>}
        {error && (
          <div className="state error compact" role="alert">
            {error}
          </div>
        )}

        <label>
          Email or username
          <input autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} disabled={busy} required />
        </label>
        <label>
          Password
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy} required />
        </label>
        <button className="btn primary" type="submit" disabled={busy || !oauthConfigured || !username || !password}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>

        <div className="server">
          {editingServer ? (
            <>
              <label>
                Server address
                <input value={serverDraft} onChange={(e) => setServerDraft(e.target.value)} spellCheck={false} />
              </label>
              <div className="row">
                <button type="button" className="btn" onClick={saveServer}>Use this server</button>
                <button type="button" className="btn" onClick={() => { setEditingServer(false); setServerDraft(serverUrl) }}>Cancel</button>
              </div>
            </>
          ) : (
            <span className="muted">
              Server: <code>{serverUrl}</code>{' '}
              <button type="button" className="link" onClick={() => setEditingServer(true)} disabled={busy}>Change</button>
            </span>
          )}
        </div>
      </form>
    </main>
  )
}
