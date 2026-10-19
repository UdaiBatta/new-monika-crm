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
  const { state, serverUrl, signIn, submitVerification, cancelVerification, changeServer } = useAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState<string>()
  const [editingServer, setEditingServer] = useState(false)
  const [serverDraft, setServerDraft] = useState(serverUrl)
  const busy = state.status === 'signing-in'
  const verifying = state.status === 'verification'

  const fail = (err: unknown) => setError(isApiError(err) ? err.message : 'Sign-in failed. Please try again.')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(undefined)
    const typed = password
    setPassword('') // the password leaves this screen's memory as soon as it is sent
    try {
      await signIn(username.trim(), typed)
    } catch (err) {
      fail(err)
    }
  }

  const submitCode = async (e: FormEvent) => {
    e.preventDefault()
    setError(undefined)
    try {
      await submitVerification(code)
      setCode('')
    } catch (err) {
      setCode('')
      fail(err)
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
      <div className="login-card">
        <div className="brand-mark" aria-hidden>M</div>
        <h1>Monika Engineers</h1>
        <p className="muted">{verifying ? 'Verification required' : 'Sign in to continue'}</p>

        {info && !error && !busy && <div className="state compact" role="status">{info}</div>}
        {error && (
          <div className="state error compact" role="alert">
            {error}
          </div>
        )}

        {verifying ? (
          <form className="login-form" onSubmit={submitCode} aria-label="Two-factor verification">
            <label>
              Verification code
              <input autoFocus inputMode="numeric" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} required />
            </label>
            <button className="btn primary" type="submit" disabled={!code.trim()}>Verify</button>
            <button type="button" className="btn" onClick={() => { setError(undefined); void cancelVerification() }}>Back</button>
          </form>
        ) : (
          <form className="login-form" onSubmit={submit} aria-label="Sign in">
            <label>
              Email or username
              <input autoFocus autoComplete="off" spellCheck={false} value={username} onChange={(e) => setUsername(e.target.value)} disabled={busy} required />
            </label>
            <label>
              Password
              <input type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy} required />
            </label>
            <button className="btn primary" type="submit" disabled={busy || !username || !password}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
        )}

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
              <button type="button" className="link" onClick={() => setEditingServer(true)} disabled={busy || verifying}>Change</button>
            </span>
          )}
        </div>
      </div>
    </main>
  )
}
