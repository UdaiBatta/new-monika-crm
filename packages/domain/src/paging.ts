import { ApiError, type FilterTuple, type FrappeClient } from '@monika/api-client'
import type { ZodType } from 'zod'

export interface Sort {
  field: string
  dir: 'asc' | 'desc'
}

export interface ListQuery {
  search?: string
  sort?: Sort
  page: number // 1-based
  pageSize: number
  filters?: readonly FilterTuple[]
}

export interface Page<T> {
  rows: T[]
  total: number
  page: number
  pageSize: number
}

export interface ListSpec<T> {
  doctype: string
  fields: readonly string[]
  schema: ZodType<T>
  searchFields: readonly string[]
  sortable: readonly string[]
  defaultSort: Sort
}

/** Only whitelisted fields can reach `order_by`, whatever the screen passes in. */
export function orderByClause(spec: { sortable: readonly string[]; defaultSort: Sort }, sort?: Sort): string {
  const s = sort && spec.sortable.includes(sort.field) ? sort : spec.defaultSort
  return `${s.field} ${s.dir === 'asc' ? 'asc' : 'desc'}`
}

export function parseRows<T>(schema: ZodType<T>, rows: unknown[], what: string): T[] {
  return rows.map((row, i) => {
    const parsed = schema.safeParse(row)
    if (!parsed.success) throw new ApiError('invalid_response', `The server sent a ${what} record this version of the app cannot read (row ${i + 1}).`, undefined, parsed.error.issues)
    return parsed.data
  })
}

/** One generic "search + sort + page + total" query used by every list screen. */
export async function listPage<T>(client: FrappeClient, spec: ListSpec<T>, q: ListQuery, signal?: AbortSignal): Promise<Page<T>> {
  const search = q.search?.trim()
  const orFilters: FilterTuple[] = search ? spec.searchFields.map((f) => [f, 'like', `%${search}%`] as FilterTuple) : []
  const filters = q.filters ?? []
  const [raw, total] = await Promise.all([
    client.list<unknown>(
      spec.doctype,
      {
        fields: spec.fields,
        filters,
        orFilters,
        orderBy: orderByClause(spec, q.sort),
        start: (q.page - 1) * q.pageSize,
        pageLength: q.pageSize,
      },
      signal,
    ),
    client.count(spec.doctype, filters, orFilters, signal),
  ])
  return { rows: parseRows(spec.schema, raw, spec.doctype), total, page: q.page, pageSize: q.pageSize }
}
