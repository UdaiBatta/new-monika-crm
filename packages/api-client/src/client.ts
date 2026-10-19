import { ApiError, errorFromResponse } from './errors'

export type Transport = (url: string, init: RequestInit) => Promise<Response>

/** What the client needs from the session layer; kept tiny so desktop and mobile can both supply it. */
export interface TokenProvider {
  getAccessToken(): Promise<string | null>
  /** Called after a 401. Resolve true if a new access token is now available (the request is retried once). */
  refreshAfterUnauthorized(): Promise<boolean>
  /**
   * Frappe answers requests from an ended session as if they came from a guest, which looks like "403 no permission".
   * Called after a 403: false means the session is gone (treat the response as a 401), true means a genuine refusal.
   */
  sessionStillValid?(): Promise<boolean>
}

/** [field, operator, value] or, for a child-table condition, [childDoctype, field, operator, value] */
export type FilterTuple = [field: string, operator: string, value: unknown] | [doctype: string, field: string, operator: string, value: unknown]

export interface ListParams {
  /** Plain field names, or Frappe v16 aggregate objects such as { COUNT: 'name', as: 'total' } (SQL strings are refused by the server). */
  fields: readonly (string | Record<string, string>)[]
  filters?: readonly FilterTuple[]
  orFilters?: readonly FilterTuple[]
  orderBy?: string
  start?: number
  pageLength?: number
  groupBy?: string
}

export interface ClientOptions {
  baseUrl: string
  transport?: Transport
  tokens?: TokenProvider
  timeoutMs?: number
}

export interface RequestOptions {
  query?: Record<string, unknown>
  body?: unknown
  signal?: AbortSignal
  /** Send no Authorization header (sign-in endpoints). */
  anonymous?: boolean
}

const defaultTransport: Transport = (url, init) => globalThis.fetch(url, init)

export class FrappeClient {
  readonly baseUrl: string
  private readonly transport: Transport
  private readonly tokens: TokenProvider | undefined
  private readonly timeoutMs: number

  constructor(opts: ClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '')
    this.transport = opts.transport ?? defaultTransport
    this.tokens = opts.tokens
    this.timeoutMs = opts.timeoutMs ?? 30_000
  }

  async request<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, opts: RequestOptions = {}): Promise<T> {
    return this.send<T>(method, path, opts, true)
  }

  private async send<T>(method: string, path: string, opts: RequestOptions, mayRetryAuth: boolean): Promise<T> {
    const url = this.baseUrl + path + buildQuery(opts.query)
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
    if (!opts.anonymous && this.tokens) {
      const token = await this.tokens.getAccessToken()
      if (token) headers['Authorization'] = `Bearer ${token}`
    }

    const controller = new AbortController()
    // not a DOMException: React Native's JavaScript runtime has none
    const timer = setTimeout(() => controller.abort(Object.assign(new Error('timeout'), { name: 'TimeoutError' })), this.timeoutMs)
    const onAbort = () => controller.abort(opts.signal?.reason)
    opts.signal?.addEventListener('abort', onAbort, { once: true })

    let response: Response
    try {
      response = await this.transport(url, {
        method,
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: controller.signal,
      })
    } catch (e) {
      if (opts.signal?.aborted) throw new ApiError('cancelled', 'The request was cancelled.')
      if (controller.signal.aborted) throw new ApiError('timeout', 'The server took too long to answer.')
      throw new ApiError('network', 'Cannot reach the server. Check your connection and the server address.', undefined, e)
    } finally {
      clearTimeout(timer)
      opts.signal?.removeEventListener('abort', onAbort)
    }

    const text = await response.text()
    let body: unknown
    try {
      body = text ? JSON.parse(text) : undefined
    } catch {
      body = undefined
    }

    if (response.status === 401 && mayRetryAuth && !opts.anonymous && this.tokens) {
      if (await this.tokens.refreshAfterUnauthorized()) return this.send<T>(method, path, opts, false)
    }
    if (response.status === 403 && mayRetryAuth && !opts.anonymous && this.tokens?.sessionStillValid && !(await this.tokens.sessionStillValid())) {
      await this.tokens.refreshAfterUnauthorized() // ends the session; nothing to retry
      throw errorFromResponse(401, body)
    }
    if (!response.ok) throw errorFromResponse(response.status, body)
    if (body === undefined) throw new ApiError('invalid_response', 'The server sent an empty or unreadable answer.', response.status)
    return body as T
  }

  /** GET /api/resource/<doctype> */
  async list<T>(doctype: string, p: ListParams, signal?: AbortSignal): Promise<T[]> {
    const query: Record<string, unknown> = {
      fields: JSON.stringify(p.fields),
      limit_start: p.start ?? 0,
      limit_page_length: p.pageLength ?? 20,
    }
    if (p.filters?.length) query['filters'] = JSON.stringify(p.filters)
    if (p.orFilters?.length) query['or_filters'] = JSON.stringify(p.orFilters)
    if (p.orderBy) query['order_by'] = p.orderBy
    if (p.groupBy) query['group_by'] = p.groupBy
    const res = await this.request<{ data: T[] }>('GET', `/api/resource/${encodeURIComponent(doctype)}`, { query, ...(signal ? { signal } : {}) })
    if (!Array.isArray(res?.data)) throw new ApiError('invalid_response', 'Unexpected list response.')
    return res.data
  }

  /** Number of records matching the filters. With or-filters it uses an aggregate list query (get_count has no or-filters). */
  async count(doctype: string, filters: readonly FilterTuple[] = [], orFilters: readonly FilterTuple[] = [], signal?: AbortSignal): Promise<number> {
    if (orFilters.length) {
      const rows = await this.list<{ total: number }>(doctype, { fields: [{ COUNT: 'name', as: 'total' }], filters, orFilters, pageLength: 1 }, signal)
      const total = rows[0]?.total
      if (typeof total !== 'number') throw new ApiError('invalid_response', 'Unexpected count response.')
      return total
    }
    const query: Record<string, unknown> = { doctype }
    if (filters.length) query['filters'] = JSON.stringify(filters)
    const res = await this.request<{ message: number }>('GET', '/api/method/frappe.client.get_count', { query, ...(signal ? { signal } : {}) })
    if (typeof res?.message !== 'number') throw new ApiError('invalid_response', 'Unexpected count response.')
    return res.message
  }

  async get<T>(doctype: string, name: string, signal?: AbortSignal): Promise<T> {
    const res = await this.request<{ data: T }>('GET', `/api/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`, signal ? { signal } : {})
    if (!res?.data) throw new ApiError('invalid_response', 'Unexpected record response.')
    return res.data
  }

  /** Calls a whitelisted server method: /api/method/<method>. */
  async call<T>(method: string, args?: Record<string, unknown>, httpMethod: 'GET' | 'POST' = 'GET'): Promise<T> {
    const res =
      httpMethod === 'GET'
        ? await this.request<{ message: T }>('GET', `/api/method/${method}`, args ? { query: args } : {})
        : await this.request<{ message: T }>('POST', `/api/method/${method}`, args ? { body: args } : {})
    return res.message
  }
}

export function buildQuery(query?: Record<string, unknown>): string {
  if (!query) return ''
  const parts: string[] = []
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null) continue
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(typeof v === 'string' ? v : String(v))}`)
  }
  return parts.length ? `?${parts.join('&')}` : ''
}
