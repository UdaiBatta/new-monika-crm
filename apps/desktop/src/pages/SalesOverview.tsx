import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, FilePlus2, RefreshCw } from 'lucide-react'
import { inr, inrCompact, loadSalesOverview, localDay, type Metric } from '@monika/domain'
import { useAuth } from '@/auth'
import { Button } from '@/components/ui/button'
import { date } from '@/format'
import { useAsync } from '@/hooks'
import { cn } from '@/lib/utils'
import { Badge, ErrorPanel, describeError } from '@/ui'
import { RecordLink, recordPath, useWorkspace } from '@/workspace'

function Card({ title, note, to, children }: { title: string; note?: string; to?: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col rounded-xl border border-border bg-background p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
      <header className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h2 className="m-0 text-[14px] font-semibold text-foreground">{title}</h2>
          {note && <p className="m-0 mt-0.5 text-xs text-muted-foreground">{note}</p>}
        </div>
        {to && <Link to={to} className="flex shrink-0 items-center gap-0.5 text-xs font-medium no-underline hover:underline">View all <ChevronRight className="size-3.5" /></Link>}
      </header>
      {children}
    </section>
  )
}

function Show<T>({ m, children }: { m: Metric<T>; children: (v: T) => ReactNode }) {
  if (m.ok) return <>{children(m.value)}</>
  return <p className="m-0 text-[13px] text-muted-foreground">{describeError(m.error).title}{m.error.code === 'forbidden' ? ': not available for your role.' : '.'}</p>
}

const Empty = ({ children }: { children: ReactNode }) => <p className="m-0 rounded-lg bg-muted px-3 py-4 text-center text-[13px] text-muted-foreground">{children}</p>

export function SalesOverview() {
  const { client, state } = useAuth()
  const ws = useWorkspace()
  const user = state.status === 'signed-in' ? state.user.email : ''
  const [mine, setMine] = useState(true)
  const [r, reload] = useAsync((s) => loadSalesOverview(client, user, mine, s), [client, user, mine])
  const today = localDay(new Date())

  return (
    <div className="mx-auto max-w-[1500px] px-6 pt-5 pb-8">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="m-0 text-[22px] font-semibold tracking-tight text-foreground">Sales overview</h1>
          <p className="m-0 mt-0.5 text-[13px] text-muted-foreground">{mine ? 'Records assigned to you or created by you' : 'Everything your role can see'} · live from ERPNext</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-border bg-muted p-0.5" role="group" aria-label="Whose records">
            {[['Mine', true], ['All I can see', false]].map(([l, v]) => (
              <button key={String(l)} aria-pressed={mine === v} onClick={() => setMine(v as boolean)} className={cn('rounded-md px-3 py-1 text-[13px]', mine === v ? 'bg-background font-semibold text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>{l}</button>
            ))}
          </div>
          <Button variant="outline" size="sm" onClick={reload}><RefreshCw /> Refresh</Button>
          <Button size="sm" onClick={() => ws.openTab('/r/Quotation/new')}><FilePlus2 /> New quotation</Button>
        </div>
      </header>
      {r.status === 'loading' && <div className="grid animate-pulse gap-4 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-24 rounded-xl bg-muted" />)}</div>}
      {r.status === 'error' && <ErrorPanel error={r.error} onRetry={reload} />}
      {r.status === 'ok' && (() => {
        const d = r.data
        const tiles = [
          { label: 'Open enquiries', value: d.enquiries.ok ? String(d.enquiries.value.open) : '—', to: '/enquiries' },
          { label: 'Open deals', value: d.deals.ok ? inrCompact(d.deals.value.value) : '—', sub: d.deals.ok ? `${d.deals.value.open} deals · expected value` : '', to: '/opportunities' },
          { label: 'Draft quotations', value: d.quotations.ok ? String(d.quotations.value.drafts.length) : '—', to: '/quotations' },
          { label: 'Quotations awaiting customer', value: d.quotations.ok ? inrCompact(d.quotations.value.openValue) : '—', sub: d.quotations.ok ? `${d.quotations.value.open.length} open · incl. GST` : '', to: '/quotations?view=open' },
          { label: 'Orders to deliver', value: d.orders.ok ? String(d.orders.value.length) : '—', to: '/orders?view=open' },
        ]
        return (
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-5">
              {tiles.map((t) => (
                <Link key={t.label} to={t.to} className="group rounded-xl border border-border bg-background p-4 no-underline hover:border-primary hover:no-underline">
                  <div className="text-xs font-medium text-muted-foreground">{t.label}</div>
                  <div className="text-[24px] font-semibold tabular-nums text-foreground">{t.value}</div>
                  {t.sub && <div className="text-xs text-muted-foreground">{t.sub}</div>}
                </Link>
              ))}
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
              <Card title="Draft quotations" note="Not yet submitted. Finish and submit them." to="/quotations">
                <Show m={d.quotations}>{(q) => q.drafts.length === 0 ? <Empty>No drafts.</Empty> : (
                  <ul className="m-0 flex list-none flex-col p-0">{q.drafts.map((x) => (
                    <li key={x.name} className="flex items-center justify-between gap-3 border-b border-border py-2 text-[13px] last:border-0">
                      <span className="min-w-0"><RecordLink to={recordPath('Quotation', x.name)} className="font-medium">{x.name}</RecordLink><span className="block truncate text-xs text-muted-foreground">{x.party} · edited {x.modified.slice(0, 10)}</span></span>
                      <span className="tabular-nums">{inr(x.total)}</span>
                    </li>))}</ul>
                )}</Show>
              </Card>
              <Card title="Quotations awaiting the customer" note="Submitted and open, soonest expiry first" to="/quotations?view=open">
                <Show m={d.quotations}>{(q) => q.open.length === 0 ? <Empty>No open quotations.</Empty> : (
                  <ul className="m-0 flex list-none flex-col p-0">{q.open.map((x) => (
                    <li key={x.name} className="flex items-center justify-between gap-3 border-b border-border py-2 text-[13px] last:border-0">
                      <span className="min-w-0"><RecordLink to={recordPath('Quotation', x.name)} className="font-medium">{x.name}</RecordLink><span className="block truncate text-xs text-muted-foreground">{x.party} · sent {date(x.date)}</span></span>
                      <span className="flex items-center gap-2"><span className="tabular-nums">{inr(x.total)}</span>{x.valid_till && (x.valid_till < today ? <Badge tone="danger">Expired {date(x.valid_till)}</Badge> : <Badge>Valid till {date(x.valid_till)}</Badge>)}</span>
                    </li>))}</ul>
                )}</Show>
              </Card>
              <Card title="Enquiries to work on" note="Not yet converted, most recently changed first" to="/enquiries">
                <Show m={d.enquiries}>{(e) => e.recent.length === 0 ? <Empty>No open enquiries.</Empty> : (
                  <ul className="m-0 flex list-none flex-col p-0">{e.recent.map((x) => (
                    <li key={x.name} className="flex items-center justify-between gap-3 border-b border-border py-2 text-[13px] last:border-0">
                      <span className="min-w-0"><RecordLink to={recordPath('CRM Lead', x.name)} className="font-medium">{x.lead_name || x.name}</RecordLink><span className="block truncate text-xs text-muted-foreground">{x.organization || '—'}</span></span>
                      <Badge tone={x.status === 'New' ? 'info' : 'neutral'}>{x.status}</Badge>
                    </li>))}</ul>
                )}</Show>
              </Card>
              <Card title="Orders to deliver" note="Confirmed orders by promised date" to="/orders?view=open">
                <Show m={d.orders}>{(o) => o.length === 0 ? <Empty>No orders waiting for delivery.</Empty> : (
                  <ul className="m-0 flex list-none flex-col p-0">{o.map((x) => (
                    <li key={x.name} className="flex items-center justify-between gap-3 border-b border-border py-2 text-[13px] last:border-0">
                      <span className="min-w-0"><RecordLink to={recordPath('Sales Order', x.name)} className="font-medium">{x.name}</RecordLink><span className="block truncate text-xs text-muted-foreground">{x.customer} · promised {date(x.due)}{x.due && x.due < today ? ' · late' : ''}</span></span>
                      <span className="flex items-center gap-2 text-xs"><span className="tabular-nums">{Math.round(x.delivered)}% delivered</span><span className="tabular-nums text-[13px]">{inr(x.total)}</span></span>
                    </li>))}</ul>
                )}</Show>
              </Card>
            </div>
          </div>
        )
      })()}
    </div>
  )
}
