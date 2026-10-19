import { isApiError, ApiError, type FrappeClient } from '@monika/api-client'

export type Metric<T> = { ok: true; value: T } | { ok: false; error: ApiError }

export interface DashboardMetrics {
  customers: Metric<number>
  openLeads: Metric<number>
  openDeals: Metric<number>
  items: Metric<number>
  serialItems: Metric<number>
  unitsOnHand: Metric<number>
  receivables: Metric<number>
}

export async function metric<T>(run: () => Promise<T>): Promise<Metric<T>> {
  try {
    return { ok: true, value: await run() }
  } catch (e) {
    return { ok: false, error: isApiError(e) ? e : new ApiError('server', e instanceof Error ? e.message : 'Unknown error') }
  }
}

async function sum(c: FrappeClient, doctype: string, field: string, filters: [string, string, unknown][], signal?: AbortSignal): Promise<number> {
  const rows = await c.list<{ total: number | null }>(doctype, { fields: [{ SUM: field, as: 'total' }], filters, pageLength: 1 }, signal)
  return rows[0]?.total ?? 0
}

/**
 * Every figure is a real query. Each one succeeds or fails on its own, so a role that may not read stock
 * still sees its customer and enquiry figures; the dashboard shows "no access" only on the cards concerned.
 */
export async function loadDashboard(c: FrappeClient, signal?: AbortSignal): Promise<DashboardMetrics> {
  const [customers, openLeads, openDeals, items, serialItems, unitsOnHand, receivables] = await Promise.all([
    metric(() => c.count('Customer', [['disabled', '=', 0]], [], signal)),
    metric(() => c.count('CRM Lead', [['converted', '=', 0]], [], signal)),
    metric(() => c.count('CRM Deal', [], [], signal)),
    metric(() => c.count('Item', [['disabled', '=', 0]], [], signal)),
    metric(() => c.count('Item', [['disabled', '=', 0], ['has_serial_no', '=', 1]], [], signal)),
    metric(() => sum(c, 'Bin', 'actual_qty', [], signal)),
    metric(() => sum(c, 'Sales Invoice', 'outstanding_amount', [['docstatus', '=', 1]], signal)),
  ])
  return { customers, openLeads, openDeals, items, serialItems, unitsOnHand, receivables }
}
