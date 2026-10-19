import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, isApiError } from '@monika/api-client'

export type Async<T> = { status: 'loading' } | { status: 'ok'; data: T } | { status: 'error'; error: ApiError }

export const toApiError = (e: unknown): ApiError => (isApiError(e) ? e : new ApiError('server', e instanceof Error ? e.message : 'Unexpected error'))

/** Runs `load` on mount and whenever `deps` change; cancels the previous request; `reload` runs it again. */
export function useAsync<T>(load: (signal: AbortSignal) => Promise<T>, deps: readonly unknown[]): [Async<T>, () => void] {
  const [state, setState] = useState<Async<T>>({ status: 'loading' })
  const [tick, setTick] = useState(0)
  const loader = useRef(load)
  loader.current = load

  useEffect(() => {
    const ctl = new AbortController()
    setState((s) => (s.status === 'ok' ? s : { status: 'loading' })) // keep old rows on screen while paging/searching
    loader.current(ctl.signal).then(
      (data) => !ctl.signal.aborted && setState({ status: 'ok', data }),
      (e) => !ctl.signal.aborted && setState({ status: 'error', error: toApiError(e) }),
    )
    return () => ctl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick])

  return [state, useCallback(() => setTick((t) => t + 1), [])]
}

export function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}
