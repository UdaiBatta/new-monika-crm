import type { ReactNode } from 'react'
import type { ApiError } from '@monika/api-client'
import type { Async } from './hooks'

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="state" role="status" aria-live="polite">
      <span className="spinner" aria-hidden /> {label}
    </div>
  )
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="state">
      <strong>{title}</strong>
      {hint && <span className="muted">{hint}</span>}
    </div>
  )
}

/** What each failure means to the person looking at the screen. */
export function describeError(e: ApiError): { title: string; hint: string; retry: boolean } {
  switch (e.code) {
    case 'forbidden':
      return { title: 'No access', hint: 'Your role does not allow you to see this. Ask an administrator if you need it.', retry: false }
    case 'network':
    case 'timeout':
      return { title: 'Cannot reach the server', hint: 'Check your connection and the server address.', retry: true }
    case 'unauthenticated':
      return { title: 'Session ended', hint: 'Please sign in again.', retry: false }
    case 'not_found':
      return { title: 'Not found', hint: 'This record no longer exists or you cannot see it.', retry: false }
    case 'invalid_response':
      return { title: 'Unexpected data from the server', hint: e.message, retry: true }
    default:
      return { title: 'Something went wrong', hint: e.message, retry: true }
  }
}

export function ErrorPanel({ error, onRetry, compact }: { error: ApiError; onRetry?: () => void; compact?: boolean }) {
  const d = describeError(error)
  return (
    <div className={`state error${compact ? ' compact' : ''}`} role="alert" data-code={error.code}>
      <strong>{d.title}</strong>
      <span className="muted">{d.hint}</span>
      {d.retry && onRetry && (
        <button className="btn" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  )
}

/** One place that turns an Async value into loading / error / content. */
export function Show<T>({ value, retry, children, compact }: { value: Async<T>; retry?: () => void; compact?: boolean; children: (data: T) => ReactNode }) {
  if (value.status === 'loading') return <Loading />
  if (value.status === 'error') return <ErrorPanel error={value.error} onRetry={retry} compact={compact} />
  return <>{children(value.data)}</>
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info' }) {
  return <span className={`badge ${tone}`}>{children}</span>
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      {actions && <div className="actions">{actions}</div>}
    </header>
  )
}
