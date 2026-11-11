/** Typed errors so every client (desktop now, mobile later) reacts to failures the same way. */
export type ApiErrorCode =
  | 'network' // could not reach the server at all
  | 'timeout'
  | 'unauthenticated' // 401: no or expired credentials
  | 'forbidden' // 403: signed in, but the role may not do this
  | 'not_found'
  | 'conflict' // 409: controlled "someone else got there first" (see ISSUE-001)
  | 'validation' // the server rejected the input (Frappe uses 417 and 400)
  | 'server' // 5xx
  | 'invalid_response' // the server answered, but not in the shape we expect
  | 'cancelled'

export class ApiError extends Error {
  readonly code: ApiErrorCode
  readonly status: number | undefined
  readonly details: unknown

  constructor(code: ApiErrorCode, message: string, status?: number, details?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
    this.details = details
  }
}

export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError

const stripHtml = (s: string) => s.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()

/** Frappe puts user-facing text in `_server_messages` (a JSON string holding JSON strings) or `message`. */
export function serverMessage(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined
  const b = body as Record<string, unknown>
  const raw = b['_server_messages']
  if (typeof raw === 'string') {
    try {
      const list = JSON.parse(raw) as unknown[]
      const texts = list
        .map((item) => {
          try {
            const parsed = typeof item === 'string' ? JSON.parse(item) : item
            return typeof parsed?.message === 'string' ? stripHtml(parsed.message) : undefined
          } catch {
            return undefined
          }
        })
        .filter((t): t is string => !!t)
      if (texts.length) return texts.join(' ')
    } catch {
      /* fall through */
    }
  }
  if (typeof b['message'] === 'string') return stripHtml(b['message'])
  if (typeof b['exception'] === 'string') return stripHtml(b['exception'].split(':').slice(1).join(':') || b['exception'])
  return undefined
}

export function errorFromResponse(status: number, body: unknown): ApiError {
  const text = serverMessage(body)
  const excType = body && typeof body === 'object' ? String((body as Record<string, unknown>)['exc_type'] ?? '') : ''
  if (status === 401) return new ApiError('unauthenticated', text ?? 'Your session is not valid. Please sign in again.', status, body)
  if (status === 403 || excType === 'PermissionError')
    return new ApiError('forbidden', text ?? 'You do not have permission to do this.', status, body)
  if (status === 404 || excType === 'DoesNotExistError') return new ApiError('not_found', text ?? 'Not found.', status, body)
  // TimestampMismatchError: the record changed since it was opened (see saveDraft). QueryDeadlockError (ISSUE-001):
  // MariaDB rolled the whole request back. Either way nothing was saved; never replay automatically.
  if (excType === 'QueryDeadlockError' || excType === 'TimestampMismatchError')
    return new ApiError('conflict', 'Someone else saved this at the same time, or after you opened it. Nothing of yours was saved – reload to see their change, then try again.', status, body)
  if (status === 409) return new ApiError('conflict', text ?? 'Another change was made at the same time. Please retry.', status, body)
  if (status === 400 || status === 417 || status === 422)
    return new ApiError('validation', text ?? 'The server rejected this request.', status, body)
  if (status >= 500) return new ApiError('server', text ?? 'The server had a problem. Nothing was changed unless you are told otherwise.', status, body)
  return new ApiError('server', text ?? `Unexpected response (HTTP ${status}).`, status, body)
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
