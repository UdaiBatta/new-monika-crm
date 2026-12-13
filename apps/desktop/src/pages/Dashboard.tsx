import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AlertOctagon, AlertTriangle, ArrowRight, ChevronRight, Info, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react'
import { inr, inrCompact, loadOwnerDashboard, periodFor, type Metric, type OwnerDashboard, type PeriodKey } from '@monika/domain'
import { useAuth } from '@/auth'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/menus'
import { date, qty } from '@/format'
import { useAsync } from '@/hooks'
import { cn } from '@/lib/utils'
import { ErrorPanel, describeError } from '@/ui'
import { RecordLink, recordPath, useWorkspace } from '@/workspace'

const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
  { key: 'month', label: 'This month' },
  { key: 'quarter', label: 'Quarter' },
  { key: 'year', label: 'Year' },
]

const long = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

// ------------------------------------------------------------------ building blocks

function Card({ title, note, to, children, className }: { title: string; note?: string; to?: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn('flex min-w-0 flex-col rounded-xl border border-border bg-background p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)]', className)}>
      <header className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="m-0 text-[14px] font-semibold text-foreground">{title}</h2>
          {note && <p className="m-0 mt-0.5 text-xs text-muted-foreground">{note}</p>}
        </div>
        {to && (
          <Link to={to} className="flex shrink-0 items-center gap-0.5 text-xs font-medium text-primary no-underline hover:underline">
            View all <ChevronRight className="size-3.5" />
          </Link>
        )}
      </header>
      {children}
    </section>
  )
}

/** A section's data, or a calm note about why it is missing. */
function Show<T>({ m, children }: { m: Metric<T>; children: (v: T) => ReactNode }) {
  if (m.ok) return <>{children(m.value)}</>
  const d = describeError(m.error)
  return <p className="m-0 text-[13px] text-muted-foreground" data-code={m.error.code}><strong className="text-foreground">{d.title}.</strong> {m.error.code === 'forbidden' ? 'Your role cannot see this section.' : d.hint}</p>
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="m-0 rounded-lg bg-muted px-3 py-4 text-center text-[13px] text-muted-foreground">{children}</p>
}

function Bars({ rows, format, empty }: { rows: { label: string; value: number; sub?: string }[]; format: (v: number) => string; empty: string }) {
  if (rows.length === 0) return <Empty>{empty}</Empty>
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="flex items-baseline justify-between gap-3 text-[13px]">
            <span className="truncate text-foreground" title={r.label}>{r.label}</span>
            <span className="shrink-0 font-semibold tabular-nums text-foreground">{format(r.value)}</span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} /></div>
          {r.sub && <div className="mt-0.5 text-[11px] text-muted-foreground">{r.sub}</div>}
        </li>
      ))}
    </ul>
  )
}

interface Stat {
  label: string
  value: string
  detail?: ReactNode
  to?: string
  tone?: 'danger' | 'warning'
  definition: string
  status: 'ok' | 'denied' | 'error'
  primary?: boolean
}

const statusOf = (m: Metric<unknown>): Stat['status'] => (m.ok ? 'ok' : m.error.code === 'forbidden' ? 'denied' : 'error')

function StatBlock({ s }: { s: Stat }) {
  const inner = (
    <>
      <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
        {s.label}
        <Tooltip>
          <TooltipTrigger asChild>
            <span tabIndex={0} aria-label={`How "${s.label}" is calculated`} className="inline-flex cursor-help text-fg-subtle outline-none focus-visible:text-primary" onClick={(e) => e.preventDefault()}>
              <Info className="size-3.5" />
            </span>
          </TooltipTrigger>
          <TooltipContent className="max-w-72">{s.definition}</TooltipContent>
        </Tooltip>
      </span>
      <span className={cn('font-semibold tracking-tight tabular-nums', s.primary ? 'text-[28px] leading-9' : 'text-[22px] leading-7', s.tone === 'danger' ? 'text-danger' : s.tone === 'warning' ? 'text-warning' : 'text-foreground')}>
        {s.status === 'ok' ? s.value : '—'}
      </span>
      <span className="text-xs leading-snug text-muted-foreground">{s.status === 'ok' ? s.detail : s.status === 'denied' ? 'Not available for your role' : 'Could not load'}</span>
    </>
  )
  const cls = 'group relative flex min-w-0 flex-col gap-1 rounded-lg p-3 no-underline transition-colors'
  return s.to && s.status === 'ok' ? (
    <Link to={s.to} className={cn(cls, 'hover:bg-muted hover:no-underline')}>
      {inner}
      <ChevronRight className="absolute top-3 right-2 size-4 text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100" />
    </Link>
  ) : (
    <div className={cls}>{inner}</div>
  )
}

function Trend({ now, before }: { now: number; before: number }) {
  if (before === 0) return <span>{now === 0 ? 'No invoices in this or the previous period' : 'No invoices in the previous period'}</span>
  const pct = Math.round(((now - before) / Math.abs(before)) * 100)
  const Up = pct >= 0
  return (
    <span className={cn('inline-flex items-center gap-1 font-medium', Up ? 'text-success' : 'text-danger')}>
      {Up ? <TrendingUp className="size-3.5" /> : <TrendingDown className="size-3.5" />} {Math.abs(pct)}% vs previous period
    </span>
  )
}

// ------------------------------------------------------------------ sections

function KpiGroups({ d }: { d: OwnerDashboard }) {
  const { sales: s, receivables: r, collected: c, quotations: q, pipeline: p, enquiries: e, orders: o, inventory: i, payables: pa } = d
  const groups: { title: string; stats: Stat[] }[] = [
    {
      title: 'Revenue and cash',
      stats: [
        { primary: true, label: 'Invoiced sales', value: s.ok ? inrCompact(s.value.total) : '', detail: s.ok ? <><Trend now={s.value.total} before={s.value.previousTotal} /> · {s.value.invoices} invoices · excl. GST</> : '', to: '/invoices', status: statusOf(s), definition: 'Submitted sales invoices in the period, credit notes netted off, net of GST.' },
        { label: 'Receivables', value: r.ok ? inrCompact(r.value.total) : '', detail: r.ok ? (r.value.overdue > 0 ? <span className="font-medium text-danger">{inrCompact(r.value.overdue)} overdue</span> : 'Nothing overdue') : '', to: '/invoices?view=outstanding', tone: r.ok && r.value.overdue > 0 ? 'danger' : undefined, status: statusOf(r), definition: 'Unpaid amount on submitted sales invoices, as of today. Overdue means past the due date.' },
        { label: 'Collected', value: c.ok ? inrCompact(c.value.total) : '', detail: c.ok ? `${c.value.payments} payments received` : '', to: '/payments', status: statusOf(c), definition: 'Submitted customer payment entries in the period.' },
      ],
    },
    {
      title: 'Sales pipeline',
      stats: [
        { primary: true, label: 'Open quotations', value: q.ok ? inrCompact(q.value.open.value) : '', detail: q.ok ? `${q.value.open.count} waiting for the customer · incl. GST` : '', to: '/quotations?view=open', status: statusOf(q), definition: 'Submitted quotations created in the period that are not yet ordered or lost. Value includes GST.' },
        { label: 'Open deals', value: p.ok ? inrCompact(p.value.value) : '', detail: p.ok ? `${p.value.count} deals · expected, not sales` : '', to: '/opportunities', status: statusOf(p), definition: 'CRM deals not yet won or lost, at their expected value. Never counted as sales.' },
        { label: 'New enquiries', value: e.ok ? String(e.value.total) : '', detail: e.ok ? `${e.value.byStatus.find((x) => x.status === 'New')?.count ?? 0} not yet contacted` : '', to: '/enquiries', status: statusOf(e), definition: 'CRM leads created in the period.' },
      ],
    },
    {
      title: 'Fulfilment and stock',
      stats: [
        { primary: true, label: 'Orders to deliver', value: o.ok ? inrCompact(o.value.value) : '', detail: o.ok ? <>{o.value.count} orders · {inrCompact(o.value.pendingValue)} undelivered{o.value.late > 0 && <> · <span className="font-medium text-danger">{o.value.late} late</span></>}</> : '', to: '/orders?view=open', status: statusOf(o), definition: 'Confirmed sales orders still to deliver, as of today. Value includes GST; "undelivered" is the part not yet delivered.' },
        { label: 'Stock value', value: i.ok ? inrCompact(i.value.value) : '', detail: i.ok ? `${qty(i.value.units)} units${i.value.short.length ? ` · ${i.value.short.length} item short` : ''}` : '', to: '/products', tone: i.ok && i.value.short.length ? 'warning' : undefined, status: statusOf(i), definition: 'Valuation of stock on hand in all warehouses, from the stock ledger, as of today.' },
        { label: 'Owed to suppliers', value: pa.ok ? inrCompact(pa.value.outstanding) : '', detail: pa.ok ? `${pa.value.purchaseOrders.count} open purchase orders` : '', to: '/payables', status: statusOf(pa), definition: 'Unpaid submitted supplier invoices, as of today. Open purchase orders are shown for context.' },
      ],
    },
  ]
  return (
    <div className="grid gap-4 @min-[54rem]:grid-cols-3">
      {groups.map((g) => (
        <section key={g.title} className="rounded-xl border border-border bg-background p-2 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
          <h2 className="m-0 px-3 pt-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{g.title}</h2>
          <StatBlock s={g.stats[0]!} />
          <div className="grid grid-cols-2 border-t border-border">{g.stats.slice(1).map((s) => <StatBlock key={s.label} s={s} />)}</div>
        </section>
      ))}
    </div>
  )
}

interface Alert { key: string; severity: 'critical' | 'high' | 'medium' | 'low'; title: string; why: string; action: string; to: string; record?: boolean }
const RANK = { critical: 0, high: 1, medium: 2, low: 3 }

function alerts(d: OwnerDashboard): { list: Alert[]; complete: boolean } {
  const list: Alert[] = []
  if (d.inventory.ok) for (const s of d.inventory.value.short) list.push({ key: `short:${s.item_code}`, severity: 'critical', title: `${s.item_code}: ${qty(s.reserved)} reserved, ${qty(s.onHand)} on hand`, why: `Open orders need ${qty(-s.projected)} more than is available or on order. Customer deliveries are at risk.`, action: 'Review item', to: recordPath('Item', s.item_code), record: true })
  if (d.orders.ok && d.orders.value.late > 0) list.push({ key: 'late', severity: 'high', title: `${d.orders.value.late} sales ${d.orders.value.late === 1 ? 'order is' : 'orders are'} late`, why: 'Past the promised delivery date and not fully delivered.', action: 'See late orders', to: '/orders?view=late' })
  if (d.receivables.ok && d.receivables.value.overdue > 0) list.push({ key: 'overdue', severity: 'high', title: `${inr(d.receivables.value.overdue)} overdue from customers`, why: 'Unpaid invoices past their due date.', action: 'See overdue invoices', to: '/invoices?view=overdue' })
  if (d.deliveries.ok && d.deliveries.value.draftNotes > 0) list.push({ key: 'drafts', severity: 'medium', title: `${d.deliveries.value.draftNotes} delivery ${d.deliveries.value.draftNotes === 1 ? 'note' : 'notes'} still in draft`, why: 'Prepared but not submitted, so the goods are not recorded as dispatched.', action: 'See drafts', to: '/delivery-notes?view=draft' })
  if (d.quotations.ok && d.quotations.value.open.count > 0) list.push({ key: 'quotes', severity: 'low', title: `${d.quotations.value.open.count} ${d.quotations.value.open.count === 1 ? 'quotation' : 'quotations'} awaiting the customer`, why: `${inr(d.quotations.value.open.value)} incl. GST. Consider a follow-up.`, action: 'See quotations', to: '/quotations?view=open' })
  if (d.enquiries.ok) {
    const fresh = d.enquiries.value.byStatus.find((x) => x.status === 'New')?.count ?? 0
    if (fresh > 0) list.push({ key: 'new', severity: 'low', title: `${fresh} new ${fresh === 1 ? 'enquiry' : 'enquiries'} not yet contacted`, why: 'Created in this period and still marked New.', action: 'See enquiries', to: '/enquiries' })
  }
  list.sort((a, b) => RANK[a.severity] - RANK[b.severity])
  return { list, complete: [d.receivables, d.orders, d.inventory, d.deliveries, d.quotations, d.enquiries].every((m) => m.ok) }
}

const SEVERITY = {
  critical: { icon: AlertOctagon, cls: 'text-danger', ring: 'border-danger/40 bg-danger-soft', label: 'Critical' },
  high: { icon: AlertTriangle, cls: 'text-danger', ring: 'border-border', label: 'High' },
  medium: { icon: AlertTriangle, cls: 'text-warning', ring: 'border-border', label: 'Medium' },
  low: { icon: Info, cls: 'text-info', ring: 'border-border', label: 'Low' },
}

function Attention({ d }: { d: OwnerDashboard }) {
  const { list, complete } = alerts(d)
  const ws = useWorkspace()
  return (
    <Card title="Needs attention" note="Most serious first. Computed from live records.">
      {list.length === 0 ? (
        <Empty>{complete ? 'Nothing needs attention right now.' : 'Some sections are not available to your role, so this list may be incomplete.'}</Empty>
      ) : (
        <ul className="m-0 grid list-none gap-2 p-0 @min-[44rem]:grid-cols-2 @min-[76rem]:grid-cols-3">
          {list.map((a) => {
            const S = SEVERITY[a.severity]
            return (
              <li key={a.key} className={cn('flex min-w-0 items-start gap-2.5 rounded-lg border p-3 [overflow-wrap:anywhere]', S.ring)}>
                <S.icon className={cn('mt-0.5 size-4', S.cls)} aria-label={S.label} />
                <div className="min-w-0 flex-1">
                  <p className="m-0 text-sm font-semibold text-foreground">{a.title}</p>
                  <p className="m-0 text-sm text-muted-foreground">{a.why}</p>
                </div>
                <Button variant="outline" size="sm" className="shrink-0 self-center text-sm" onClick={() => (a.record ? ws.openTab(a.to) : ws.navigate(a.to))}>
                  {a.action} <ArrowRight />
                </Button>
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}

function SalesPerformance({ d }: { d: OwnerDashboard }) {
  const [hover, setHover] = useState<number>()
  return (
    <Card title="Invoiced sales" note={`${long(d.period.from)} – ${long(d.period.to)} · excluding GST`} to="/invoices">
      <Show m={d.sales}>
        {(s) => {
          if (s.invoices === 0) return <Empty>No submitted invoices in this period.</Empty>
          const days = s.daily
          const max = Math.max(1, ...days.map((x) => x.total))
          const totalDays = Math.round((new Date(d.period.to).getTime() - new Date(d.period.from).getTime()) / 86_400_000) + 1
          const sparse = days.length <= 6
          return (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3 @min-[36rem]:grid-cols-4">
                {[
                  ['Total', inr(s.total)],
                  ['Invoices', String(s.invoices)],
                  ['Average invoice', inr(s.total / s.invoices)],
                  ['Days with sales', `${days.length} of ${totalDays}`],
                ].map(([l, v]) => (
                  <div key={l} className="rounded-lg bg-muted px-3 py-2">
                    <div className="text-[11px] text-muted-foreground">{l}</div>
                    <div className="text-[15px] font-semibold tabular-nums text-foreground">{v}</div>
                  </div>
                ))}
              </div>
              {sparse ? (
                <div>
                  <p className="m-0 mb-2 text-xs text-muted-foreground">Sales happened on only {days.length} {days.length === 1 ? 'day' : 'days'} in this period, so they are listed instead of drawn as a trend.</p>
                  <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                    {days.map((x) => (
                      <li key={x.date} className="flex items-center gap-3 text-[13px]">
                        <span className="w-24 shrink-0 text-muted-foreground">{long(x.date)}</span>
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(2, (x.total / max) * 100)}%` }} /></div>
                        <span className="w-28 shrink-0 text-right font-semibold tabular-nums">{inr(x.total)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div>
                  <div className="mb-1 h-5 text-xs">{hover !== undefined && days[hover] ? <><strong className="tabular-nums">{inr(days[hover]!.total)}</strong> <span className="text-muted-foreground">{long(days[hover]!.date)}</span></> : <span className="text-muted-foreground">Hover a bar to see that day. Only days with sales are drawn.</span>}</div>
                  <div className="flex h-28 items-end gap-1 border-b border-border" onMouseLeave={() => setHover(undefined)}>
                    {days.map((x, i) => (
                      <div key={x.date} className="flex h-full flex-1 items-end" onMouseEnter={() => setHover(i)} title={`${long(x.date)}: ${inr(x.total)}`}>
                        <div className={cn('w-full rounded-t-[3px] bg-primary transition-opacity', hover === i ? 'opacity-100' : 'opacity-80')} style={{ height: `${Math.max(3, (x.total / max) * 100)}%` }} />
                      </div>
                    ))}
                  </div>
                  <div className="mt-1 flex justify-between text-[11px] text-muted-foreground"><span>{long(days[0]!.date)}</span><span>{long(days[days.length - 1]!.date)}</span></div>
                </div>
              )}
            </div>
          )
        }}
      </Show>
    </Card>
  )
}

function Table({ head, children }: { head: { label: string; right?: boolean }[]; children: ReactNode }) {
  return (
    <div className="-mx-4 overflow-x-auto">
      <table className="w-full border-collapse text-[13px] [&_td]:whitespace-normal [&_td]:[overflow-wrap:anywhere]">
        <thead>
          <tr className="border-y border-border bg-muted text-left text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            {head.map((h) => <th key={h.label} className={cn('static bg-transparent px-4 py-2 font-semibold whitespace-normal', h.right && 'text-right')}>{h.label}</th>)}
          </tr>
        </thead>
        <tbody className="[&_td]:border-b [&_td]:border-border [&_td]:px-4 [&_td]:py-2 [&_tr:last-child_td]:border-0">{children}</tbody>
      </table>
    </div>
  )
}

function Body({ d }: { d: OwnerDashboard }) {
  return (
    <div className="flex flex-col gap-4">
      <KpiGroups d={d} />

      <Attention d={d} />

      <div className="grid gap-4 @min-[58rem]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <SalesPerformance d={d} />
        <Card title="Pipeline by stage" note="Open deals at expected value · not sales" to="/opportunities">
          <Show m={d.pipeline}>{(p) => <Bars rows={p.byStage.map((x) => ({ label: x.status, value: x.value, sub: `${x.count} ${x.count === 1 ? 'deal' : 'deals'}` }))} format={inr} empty="No open deals." />}</Show>
        </Card>
      </div>

      <div className="grid gap-4 @min-[58rem]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card title="Enquiries" note={`Created ${d.period.label.toLowerCase()}`} to="/enquiries">
          <Show m={d.enquiries}>
            {(e) => e.total === 0 ? <Empty>No enquiries in this period.</Empty> : (
              <div className="grid gap-4 @min-[58rem]:grid-cols-2">
                <Bars rows={e.byStatus.map((x) => ({ label: x.status, value: x.count }))} format={String} empty="" />
                <div>
                  <h3 className="m-0 mb-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">By source</h3>
                  <Bars rows={e.bySource.map((x) => ({ label: x.source, value: x.count }))} format={String} empty="" />
                </div>
              </div>
            )}
          </Show>
        </Card>
        <Card title="Quotations" note={`Created ${d.period.label.toLowerCase()} · incl. GST`} to="/quotations">
          <Show m={d.quotations}>{(q) => <Bars rows={q.byStatus.map((x) => ({ label: x.status, value: x.value, sub: `${x.count} ${x.count === 1 ? 'quotation' : 'quotations'}` }))} format={inr} empty="No quotations in this period." />}</Show>
        </Card>
      </div>

      <div className="grid gap-4 @min-[80rem]:grid-cols-12">
        <Card className="@min-[80rem]:col-span-7" title="Orders to deliver" note="Confirmed sales orders by promised date, oldest first" to="/orders?view=open">
          <Show m={d.orders}>
            {(o) => o.count === 0 ? <Empty>No orders waiting for delivery.</Empty> : (
              <Table head={[{ label: 'Order' }, { label: 'Customer' }, { label: 'Promised' }, { label: 'Delivered', right: true }, { label: 'Value', right: true }]}>
                {o.oldest.map((r) => (
                  <tr key={r.name} className="hover:bg-muted/60">
                    <td><RecordLink to={recordPath('Sales Order', r.name)} className="font-medium">{r.name}</RecordLink></td>
                    <td className="max-w-48 truncate">{r.customer}</td>
                    <td className="whitespace-nowrap">{r.due ? date(r.due) : '—'}{r.due && r.due < d.asOf && <span className="ml-1.5 rounded-full bg-danger-soft px-1.5 py-0.5 text-[11px] font-medium text-danger">Late</span>}</td>
                    <td className="text-right tabular-nums">{Math.round(r.delivered)}%</td>
                    <td className="text-right tabular-nums">{inr(r.value)}</td>
                  </tr>
                ))}
              </Table>
            )}
          </Show>
        </Card>
        <Card className="@min-[80rem]:col-span-5" title="Inventory health" note="All warehouses, as of today" to="/products">
          <Show m={d.inventory}>
            {(i) => (
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-3 gap-2">
                  {[['Stocked items', String(i.skus)], ['Units on hand', qty(i.units)], ['Reserved for orders', qty(i.reserved)]].map(([l, v]) => (
                    <div key={l} className="rounded-lg bg-muted px-3 py-2"><div className="text-[11px] text-muted-foreground">{l}</div><div className="text-[15px] font-semibold tabular-nums">{v}</div></div>
                  ))}
                </div>
                <h3 className="m-0 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Items short of stock</h3>
                {i.short.length === 0 ? <Empty>No item is reserved beyond what is available.</Empty> : (
                  <Table head={[{ label: 'Item' }, { label: 'On hand', right: true }, { label: 'Reserved', right: true }, { label: 'Projected', right: true }]}>
                    {i.short.map((s) => (
                      <tr key={s.item_code}>
                        <td><RecordLink to={recordPath('Item', s.item_code)} className="font-medium">{s.item_code}</RecordLink><br /><Link to={`/orders?view=open&item=${encodeURIComponent(s.item_code)}`} className="text-xs">Orders needing it</Link></td>
                        <td className="text-right tabular-nums">{qty(s.onHand)}</td>
                        <td className="text-right tabular-nums">{qty(s.reserved)}</td>
                        <td className="text-right font-semibold tabular-nums text-danger">{qty(s.projected)}</td>
                      </tr>
                    ))}
                  </Table>
                )}
              </div>
            )}
          </Show>
        </Card>
      </div>

      <div className="grid gap-4 @min-[62rem]:grid-cols-12">
        <Card className="@min-[62rem]:col-span-7" title="Customer receivables" note="Unpaid submitted invoices, as of today, by how late they are" to="/invoices?view=outstanding">
          <Show m={d.receivables}>
            {(r) => r.invoices === 0 ? <Empty>No unpaid invoices.</Empty> : (
              <div className="grid gap-5 @min-[36rem]:grid-cols-2">
                <Bars rows={r.ageing.map((b) => ({ label: b.label, value: b.amount }))} format={inr} empty="" />
                <div>
                  <h3 className="m-0 mb-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Largest balances</h3>
                  <ul className="m-0 flex list-none flex-col p-0 text-[13px]">
                    {r.topDebtors.map((t) => (
                      <li key={t.customer} className="flex justify-between gap-3 border-b border-border py-1.5 last:border-0">
                        <RecordLink to={`/customers/${encodeURIComponent(t.customer)}`} className="truncate">{t.customer}</RecordLink>
                        <span className="shrink-0 tabular-nums">{inr(t.outstanding)}</span>
                      </li>
                    ))}
                  </ul>
                  {r.truncated && <p className="m-0 mt-1 text-[11px] text-muted-foreground">Based on the first 1000 unpaid invoices.</p>}
                </div>
              </div>
            )}
          </Show>
        </Card>
        <Card className="@min-[62rem]:col-span-5" title="Cash and supplier obligations" note={`Collected ${d.period.label.toLowerCase()}; payables as of today`}>
          <ul className="m-0 flex list-none flex-col gap-3 p-0 text-[13px]">
            <li><Show m={d.collected}>{(c) => <div className="flex items-baseline justify-between gap-3"><span className="text-muted-foreground">Collected from customers ({c.payments})</span><strong className="text-[15px] tabular-nums">{inr(c.total)}</strong></div>}</Show></li>
            <Show m={d.payables}>
              {(p) => (
                <>
                  <li className="flex items-baseline justify-between gap-3 border-t border-border pt-3"><span className="text-muted-foreground">Owed to suppliers (submitted invoices)</span><strong className="text-[15px] tabular-nums">{inr(p.outstanding)}</strong></li>
                  <li className="flex items-baseline justify-between gap-3"><Link to="/purchase-orders?view=open" className="text-muted-foreground">Open purchase orders ({p.purchaseOrders.count})</Link><strong className="text-[15px] tabular-nums">{inr(p.purchaseOrders.value)}</strong></li>
                  <li className="flex items-baseline justify-between gap-3"><span className="text-muted-foreground">Purchase orders still to receive</span><strong className="text-[15px] tabular-nums">{p.toReceive}</strong></li>
                </>
              )}
            </Show>
          </ul>
        </Card>
      </div>

      <div className="grid gap-4 @min-[80rem]:grid-cols-12">
        <Card className="@min-[80rem]:col-span-7" title="Recent changes to business records" note="The latest changes to each kind of document. Not a full audit log.">
          <Show m={d.recent}>
            {(rc) => rc.length === 0 ? <Empty>No records yet.</Empty> : (
              <ul className="m-0 flex list-none flex-col p-0">
                {rc.map((x) => (
                  <li key={`${x.doctype}:${x.name}`} className="flex items-center justify-between gap-3 border-b border-border py-2 text-[13px] last:border-0">
                    <RecordLink to={x.doctype === 'CRM Lead' ? recordPath('CRM Lead', x.name) : recordPath(x.doctype, x.name)} className="min-w-0 truncate text-foreground">{x.label}</RecordLink>
                    <span className="shrink-0 text-xs text-muted-foreground">{x.by} · {x.when.slice(0, 16).replace('T', ' ')}</span>
                  </li>
                ))}
              </ul>
            )}
          </Show>
        </Card>
        <Card className="@min-[80rem]:col-span-5" title="Team activity" note="Created in the period; open deals as of today">
          <Show m={d.team}>
            {(t) => t.length === 0 ? <Empty>No team activity in this period.</Empty> : (
              <Table head={[{ label: 'Person' }, { label: 'Enquiries', right: true }, { label: 'Deals', right: true }, { label: 'Quoted', right: true }]}>
                {t.map((r) => (
                  <tr key={r.user}>
                    <td className="max-w-44 truncate">{r.user}</td>
                    <td className="text-right tabular-nums">{r.enquiries}</td>
                    <td className="text-right tabular-nums">{r.deals}</td>
                    <td className="text-right tabular-nums">{r.quotations ? `${inr(r.quotationValue)} (${r.quotations})` : '—'}</td>
                  </tr>
                ))}
              </Table>
            )}
          </Show>
        </Card>
      </div>
      <p className="m-0 text-xs text-muted-foreground">Tasks, approvals and staff targets are not shown because those workflows are not set up yet. Definitions of every figure: docs/OWNER-DASHBOARD.md.</p>
    </div>
  )
}

function Skeleton() {
  return (
    <div className="flex animate-pulse flex-col gap-4" aria-label="Loading the company's figures" role="status">
      <div className="grid gap-4 @min-[54rem]:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="h-44 rounded-xl bg-muted" />)}</div>
      <div className="grid gap-4 @min-[62rem]:grid-cols-12"><div className="h-64 rounded-xl bg-muted @min-[62rem]:col-span-7" /><div className="h-64 rounded-xl bg-muted @min-[62rem]:col-span-5" /></div>
    </div>
  )
}

export function Dashboard() {
  const { client, state } = useAuth()
  const [period, setPeriod] = useState<PeriodKey>('30d')
  const [result, reload] = useAsync((signal) => loadOwnerDashboard(client, periodFor(period), new Date(), signal), [client, period])
  const name = state.status === 'signed-in' ? state.user.fullName || state.user.email : ''
  const p = periodFor(period)
  return (
    <div className="@container mx-auto px-6 pt-5 pb-8">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="m-0 text-[22px] font-semibold tracking-tight text-foreground">Business overview</h1>
          <p className="m-0 mt-0.5 text-[13px] text-muted-foreground">{long(p.from)} – {long(p.to)} · live from ERPNext{name ? ` · shown to ${name}` : ''}</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-border bg-muted p-0.5" role="group" aria-label="Reporting period">
            {PERIODS.map((x) => (
              <button key={x.key} aria-pressed={period === x.key} onClick={() => setPeriod(x.key)} className={cn('rounded-md px-3 py-1 text-[13px] whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring', period === x.key ? 'bg-background font-semibold text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                {x.label}
              </button>
            ))}
          </div>
          <Button variant="outline" size="sm" onClick={reload} aria-label="Refresh figures"><RefreshCw /> Refresh</Button>
        </div>
      </header>
      {result.status === 'loading' && <Skeleton />}
      {result.status === 'error' && <ErrorPanel error={result.error} onRetry={reload} />}
      {result.status === 'ok' && <Body d={result.data} />}
    </div>
  )
}
