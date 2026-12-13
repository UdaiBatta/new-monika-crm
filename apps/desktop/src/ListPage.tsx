import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { FilterTuple, FrappeClient } from '@monika/api-client'
import type { ListQuery, Page, Sort } from '@monika/domain'
import { useAuth } from './auth'
import { useTabMemory } from './workspace'
import { useAsync, useDebounced } from './hooks'
import { Empty, ErrorPanel, Loading, PageHeader } from './ui'

export interface Column<R> {
  header: string
  render: (row: R) => ReactNode
  /** Server field to sort by; must be in the list spec's whitelist. */
  sortField?: string
  align?: 'right'
}

const PAGE_SIZE = 25

interface Props<R> {
  title: string
  subtitle?: string
  searchPlaceholder: string
  columns: Column<R>[]
  defaultSort: Sort
  fetch: (client: FrappeClient, q: ListQuery, signal: AbortSignal) => Promise<Page<R>>
  rowKey: (row: R) => string
  onOpen?: (row: R) => void
  emptyTitle: string
  emptyHint: string
  initialSearch?: string
  actions?: ReactNode
  views?: { label: string; filters: FilterTuple[] }[]
}

/** Searchable, sortable, paged table with loading / empty / error / no-access states. Press "/" to search. */
export function ListPage<R>({ title, subtitle, searchPlaceholder, columns, defaultSort, fetch, rowKey, onOpen, emptyTitle, emptyHint, initialSearch = '', actions, views }: Props<R>) {
  const { client } = useAuth()
  const [search, setSearch] = useTabMemory(`${title}:search:${initialSearch}`, initialSearch)
  const [sort, setSort] = useTabMemory<Sort>(`${title}:sort`, defaultSort)
  const [page, setPage] = useTabMemory(`${title}:page`, 1)
  const [view, setView] = useTabMemory(`${title}:view`, '')
  const filters = views?.find(v => v.label === view)?.filters
  const term = useDebounced(search)
  const input = useRef<HTMLInputElement>(null)

  // back to page 1 when the search or sort changes (not when a tab is re-shown with its remembered page)
  const firstRun = useRef(true)
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false
      return
    }
    setPage(1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term, sort.field, sort.dir])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (e.key === '/' && !(t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) {
        e.preventDefault()
        input.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const [result, reload] = useAsync((signal) => fetch(client, { search: term, sort, page, pageSize: PAGE_SIZE, ...(filters && { filters }) }, signal), [client, term, sort, page, view])
  const total = result.status === 'ok' ? result.data.total : undefined
  const pages = total === undefined ? 1 : Math.max(1, Math.ceil(total / PAGE_SIZE))

  const toggle = (field: string) => setSort(sort.field === field ? { field, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : { field, dir: 'asc' })

  return (
    <section className="page">
      <PageHeader title={title} subtitle={subtitle} actions={actions} />
      <div className="toolbar">
        {views && <select aria-label="Filter records" value={view} onChange={e => { setView(e.target.value); setPage(1) }}
          className="max-w-full rounded-lg border border-border bg-background p-2 text-base focus-visible:ring-2 focus-visible:ring-ring">
          <option value="">All records</option>
          {views.map(v => <option key={v.label}>{v.label}</option>)}
        </select>}
        <input
          ref={input}
          type="search"
          value={search}
          placeholder={`${searchPlaceholder}  ( / )`}
          aria-label={searchPlaceholder}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setSearch('')}
        />
        <span className="muted">{total === undefined ? '' : `${total.toLocaleString('en-IN')} record${total === 1 ? '' : 's'}`}</span>
      </div>

      {result.status === 'loading' && <Loading />}
      {result.status === 'error' && <ErrorPanel error={result.error} onRetry={reload} />}
      {result.status === 'ok' &&
        (result.data.rows.length === 0 ? (
          <Empty title={term ? 'No matches' : emptyTitle} hint={term ? `Nothing matches "${term}".` : emptyHint} />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  {columns.map((c) => (
                    <th key={c.header} className={c.align} aria-sort={c.sortField && sort.field === c.sortField ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                      {c.sortField ? (
                        <button className="th-sort" onClick={() => toggle(c.sortField!)}>
                          {c.header}
                          {sort.field === c.sortField ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}
                        </button>
                      ) : (
                        c.header
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.data.rows.map((row) => (
                  <tr
                    key={rowKey(row)}
                    className={onOpen ? 'clickable' : undefined}
                    tabIndex={onOpen ? 0 : undefined}
                    onClick={() => onOpen?.(row)}
                    onKeyDown={(e) => e.key === 'Enter' && onOpen?.(row)}
                  >
                    {columns.map((c) => (
                      <td key={c.header} data-field={c.header} className={c.align}>
                        {c.render(row)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}

      {total !== undefined && total > PAGE_SIZE && (
        <nav className="pager" aria-label="Pages">
          <button className="btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          <span className="muted">
            Page {page} of {pages}
          </span>
          <button className="btn" disabled={page >= pages} onClick={() => setPage(page + 1)}>
            Next
          </button>
        </nav>
      )}
    </section>
  )
}
