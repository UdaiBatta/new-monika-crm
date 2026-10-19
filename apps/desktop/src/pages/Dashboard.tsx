import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { inr, inrCompact, loadOwnerDashboard, periodFor, type Metric, type OwnerDashboard, type PeriodKey } from '@monika/domain'
import { BarChart, HBars, fillDays } from '../charts'
import { useAuth } from '../auth'
import { date, qty } from '../format'
import { useAsync } from '../hooks'
import { Badge, ErrorPanel, Loading, PageHeader, describeError } from '../ui'

const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
  { key: 'month', label: 'This month' },
  { key: 'quarter', label: 'This quarter' },
  { key: 'year', label: 'This year' },
]

/** One section's data: the figure, or a calm note about why it is missing. */
function Show<T>({ m, children }: { m: Metric<T>; children: (v: T) => ReactNode }) {
  if (m.ok) return <>{children(m.value)}</>
  const d = describeError(m.error)
  return (
    <p className="section-note" data-code={m.error.code}>
      <strong>{d.title}.</strong> {m.error.code === 'forbidden' ? 'Your role cannot see this section.' : d.hint}
    </p>
  )
}

function Panel({ title, note, to, children, wide }: { title: string; note?: string; to?: string; children: ReactNode; wide?: boolean }) {
  return (
    <section className={`panel dash-panel${wide ? ' wide' : ''}`}>
      <header className="panel-head">
        <div>
          <h2>{title}</h2>
          {note && <p className="muted small">{note}</p>}
        </div>
        {to && <Link className="small" to={to}>View all →</Link>}
      </header>
      {children}
    </section>
  )
}

interface Kpi {
  label: string
  value: string
  detail?: ReactNode
  to?: string
  tone?: 'danger' | 'warning'
  status: 'ok' | 'denied' | 'error'
  hint?: string
}

function KpiTile({ k }: { k: Kpi }) {
  const body = (
    <>
      <span className="kpi-label">{k.label}</span>
      <span className={`kpi-value${k.tone ? ` ${k.tone}` : ''}`}>{k.status === 'ok' ? k.value : '—'}</span>
      <span className="kpi-detail muted">{k.status === 'ok' ? k.detail : k.status === 'denied' ? 'Not available for your role' : 'Could not load'}</span>
    </>
  )
  return k.to && k.status === 'ok' ? (
    <Link className="kpi" to={k.to} title={k.hint}>{body}</Link>
  ) : (
    <div className="kpi" title={k.hint}>{body}</div>
  )
}

const status = (m: Metric<unknown>): Kpi['status'] => (m.ok ? 'ok' : m.error.code === 'forbidden' ? 'denied' : 'error')

function delta(now: number, before: number): ReactNode {
  if (before === 0) return now === 0 ? 'No sales in either period' : 'No sales in the previous period'
  const pct = Math.round(((now - before) / Math.abs(before)) * 100)
  return <span className={pct >= 0 ? 'up' : 'down'}>{pct >= 0 ? '▲' : '▼'} {Math.abs(pct)}% vs previous period</span>
}

function kpis(d: OwnerDashboard): Kpi[] {
  const s = d.sales
  const r = d.receivables
  const o = d.orders
  const q = d.quotations
  const p = d.pipeline
  const i = d.inventory
  return [
    { label: `Invoiced sales · ${d.period.label.toLowerCase()}`, value: s.ok ? inrCompact(s.value.total) : '', detail: s.ok ? <>{delta(s.value.total, s.value.previousTotal)} · excl. GST</> : '', to: '/invoices', status: status(s), hint: 'Submitted sales invoices, credit notes netted off, excluding GST' },
    { label: 'Receivables outstanding', value: r.ok ? inrCompact(r.value.total) : '', detail: r.ok ? <>{r.value.overdue > 0 ? <span className="down">{inrCompact(r.value.overdue)} overdue</span> : 'Nothing overdue'} · {r.value.invoices} invoices</> : '', to: '/invoices?view=outstanding', status: status(r), tone: r.ok && r.value.overdue > 0 ? 'danger' : undefined, hint: 'Unpaid amount on submitted sales invoices, as of today' },
    { label: 'Orders to deliver', value: o.ok ? inrCompact(o.value.value) : '', detail: o.ok ? <>{o.value.count} orders · {inrCompact(o.value.pendingValue)} not yet delivered{o.value.late > 0 && <> · <span className="down">{o.value.late} late</span></>}</> : '', to: '/orders?view=open', status: status(o), hint: 'Confirmed sales orders still to deliver, including GST' },
    { label: 'Open quotations', value: q.ok ? inrCompact(q.value.open.value) : '', detail: q.ok ? `${q.value.open.count} awaiting customer · incl. GST` : '', to: '/quotations?view=open', status: status(q), hint: 'Submitted quotations not yet ordered or lost' },
    { label: 'Pipeline (open deals)', value: p.ok ? inrCompact(p.value.value) : '', detail: p.ok ? `${p.value.count} deals · expected value, not sales` : '', to: '/opportunities', status: status(p), hint: 'CRM deals not yet won or lost, at their expected value' },
    { label: 'Stock value', value: i.ok ? inrCompact(i.value.value) : '', detail: i.ok ? `${qty(i.value.units)} units on hand${i.value.short.length ? ` · ${i.value.short.length} short` : ''}` : '', to: '/products', status: status(i), tone: i.ok && i.value.short.length > 0 ? 'warning' : undefined, hint: 'Valuation of stock in all warehouses, from the stock ledger' },
  ]
}

interface Attention { key: string; tone: 'danger' | 'warning' | 'info'; text: ReactNode; to: string }

function attention(d: OwnerDashboard): { items: Attention[]; complete: boolean } {
  const items: Attention[] = []
  if (d.receivables.ok && d.receivables.value.overdue > 0) items.push({ key: 'overdue', tone: 'danger', text: <><strong>{inr(d.receivables.value.overdue)}</strong> of customer invoices is overdue</>, to: '/invoices?view=overdue' })
  if (d.orders.ok && d.orders.value.late > 0) items.push({ key: 'late', tone: 'danger', text: <><strong>{d.orders.value.late}</strong> sales {d.orders.value.late === 1 ? 'order is' : 'orders are'} past the promised delivery date</>, to: '/orders?view=late' })
  if (d.inventory.ok && d.inventory.value.short.length > 0) items.push({ key: 'short', tone: 'warning', text: <><strong>{d.inventory.value.short.length}</strong> {d.inventory.value.short.length === 1 ? 'item has' : 'items have'} more reserved than available (projected stock below zero)</>, to: '/products' })
  if (d.deliveries.ok && d.deliveries.value.draftNotes > 0) items.push({ key: 'drafts', tone: 'warning', text: <><strong>{d.deliveries.value.draftNotes}</strong> delivery {d.deliveries.value.draftNotes === 1 ? 'note is' : 'notes are'} still in draft (not dispatched)</>, to: '/delivery-notes?view=draft' })
  if (d.quotations.ok && d.quotations.value.open.count > 0) items.push({ key: 'quotes', tone: 'info', text: <><strong>{d.quotations.value.open.count}</strong> {d.quotations.value.open.count === 1 ? 'quotation is' : 'quotations are'} waiting for the customer ({inr(d.quotations.value.open.value)})</>, to: '/quotations?view=open' })
  if (d.enquiries.ok) {
    const fresh = d.enquiries.value.byStatus.find((s) => s.status === 'New')?.count ?? 0
    if (fresh > 0) items.push({ key: 'new', tone: 'info', text: <><strong>{fresh}</strong> new {fresh === 1 ? 'enquiry' : 'enquiries'} not yet contacted</>, to: '/enquiries' })
  }
  const needed = [d.receivables, d.orders, d.inventory, d.deliveries, d.quotations, d.enquiries]
  return { items, complete: needed.every((m) => m.ok) }
}

function Dashboard_({ d, reload }: { d: OwnerDashboard; reload: () => void }) {
  const a = attention(d)
  const tiles = kpis(d)
  return (
    <>
      <Panel title="Needs attention" note="Computed from the live records below. Nothing here is a placeholder.">
        {a.items.length > 0 ? (
          <ul className="attention">
            {a.items.map((i) => (
              <li key={i.key}>
                <Link to={i.to} className={`attention-row ${i.tone}`}>
                  <span className="dot" aria-hidden />
                  <span>{i.text}</span>
                  <span className="go" aria-hidden>→</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : a.complete ? (
          <p className="section-note">Nothing needs attention right now.</p>
        ) : (
          <p className="section-note">Some sections are not available to your role, so this list may be incomplete.</p>
        )}
      </Panel>

      <div className="kpis">{tiles.map((k) => <KpiTile key={k.label} k={k} />)}</div>

      <div className="dash-grid">
        <Panel title="Invoiced sales by day" note={`${d.period.label}, excluding GST`} to="/invoices">
          <Show m={d.sales}>{(s) => (s.invoices === 0 ? <p className="section-note">No submitted invoices in this period.</p> : <BarChart data={fillDays(d.period.from, d.period.to, s.daily)} format={inr} />)}</Show>
        </Panel>
        <Panel title="Enquiries" note={`Created ${d.period.label.toLowerCase()}`} to="/enquiries">
          <Show m={d.enquiries}>
            {(e) => e.total === 0 ? <p className="section-note">No enquiries were created in this period.</p> : (
              <div className="split">
                <div><h3>By status</h3><HBars rows={e.byStatus.map((s) => ({ label: s.status, value: s.count }))} format={(v) => String(v)} /></div>
                <div><h3>By source</h3><HBars rows={e.bySource.map((s) => ({ label: s.source, value: s.count }))} format={(v) => String(v)} /></div>
              </div>
            )}
          </Show>
        </Panel>

        <Panel title="Quotations" note={`Created ${d.period.label.toLowerCase()}, including GST`} to="/quotations">
          <Show m={d.quotations}>{(q) => q.byStatus.length === 0 ? <p className="section-note">No quotations in this period.</p> : <HBars rows={q.byStatus.map((s) => ({ label: s.status, value: s.value, sub: `${s.count} ${s.count === 1 ? 'quotation' : 'quotations'}` }))} format={inr} />}</Show>
        </Panel>
        <Panel title="Sales pipeline" note="Open CRM deals at expected value. Not booked sales." to="/opportunities">
          <Show m={d.pipeline}>{(p) => p.count === 0 ? <p className="section-note">No open deals.</p> : <HBars rows={p.byStage.map((s) => ({ label: s.status, value: s.value, sub: `${s.count} ${s.count === 1 ? 'deal' : 'deals'}` }))} format={inr} />}</Show>
        </Panel>

        <Panel title="Customer receivables" note="Unpaid submitted invoices as of today, by how late they are" to="/invoices?view=outstanding">
          <Show m={d.receivables}>
            {(r) => r.invoices === 0 ? <p className="section-note">No unpaid invoices.</p> : (
              <>
                <HBars rows={r.ageing.map((b) => ({ label: b.label, value: b.amount }))} format={inr} />
                <h3>Largest balances</h3>
                <table className="mini"><tbody>{r.topDebtors.map((t) => <tr key={t.customer}><td><Link to={`/customers/${encodeURIComponent(t.customer)}`}>{t.customer}</Link></td><td className="right">{inr(t.outstanding)}</td></tr>)}</tbody></table>
                {r.truncated && <p className="muted small">Showing the first 1000 unpaid invoices only.</p>}
              </>
            )}
          </Show>
        </Panel>
        <Panel title="Cash in and supplier obligations" note="Collected in the period; payables as of today">
          <Show m={d.collected}>{(c) => <p className="stat"><strong>{inr(c.total)}</strong> <span className="muted">collected from customers · {c.payments} {c.payments === 1 ? 'payment' : 'payments'} · {d.period.label.toLowerCase()}</span></p>}</Show>
          <Show m={d.payables}>
            {(p) => (
              <>
                <p className="stat"><strong>{inr(p.outstanding)}</strong> <span className="muted">owed to suppliers on submitted purchase invoices</span></p>
                <p className="stat"><strong>{inr(p.purchaseOrders.value)}</strong> <span className="muted">on {p.purchaseOrders.count} open purchase {p.purchaseOrders.count === 1 ? 'order' : 'orders'} · {p.toReceive} still to receive</span></p>
              </>
            )}
          </Show>
        </Panel>

        <Panel title="Orders to deliver" note="Confirmed sales orders by promised date, oldest first" to="/orders?view=open">
          <Show m={d.orders}>
            {(o) => o.count === 0 ? <p className="section-note">No orders waiting for delivery.</p> : (
              <table>
                <thead><tr><th>Order</th><th>Customer</th><th>Promised</th><th className="right">Delivered</th><th className="right">Value</th></tr></thead>
                <tbody>
                  {o.oldest.map((r) => (
                    <tr key={r.name}>
                      <td><Link to={`/orders?q=${encodeURIComponent(r.name)}`}>{r.name}</Link></td>
                      <td>{r.customer}</td>
                      <td>{r.due ? date(r.due) : '—'}{r.due && r.due < d.asOf && <> <Badge tone="danger">Late</Badge></>}</td>
                      <td className="right">{Math.round(r.delivered)}%</td>
                      <td className="right">{inr(r.value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Show>
        </Panel>
        <Panel title="Inventory health" note="Stock on hand across all warehouses" to="/products">
          <Show m={d.inventory}>
            {(i) => (
              <>
                <div className="mini-kpis">
                  <div><strong>{i.skus}</strong><span className="muted">active stocked items</span></div>
                  <div><strong>{qty(i.units)}</strong><span className="muted">units on hand</span></div>
                  <div><strong>{qty(i.reserved)}</strong><span className="muted">reserved for orders</span></div>
                </div>
                <h3>Items short of stock</h3>
                {i.short.length === 0 ? <p className="section-note">No item is reserved beyond what is available.</p> : (
                  <table className="mini">
                    <thead><tr><th>Item</th><th className="right">On hand</th><th className="right">Reserved</th><th className="right">Projected</th></tr></thead>
                    <tbody>{i.short.map((s) => <tr key={s.item_code}><td>{s.item_code}</td><td className="right">{qty(s.onHand)}</td><td className="right">{qty(s.reserved)}</td><td className="right down">{qty(s.projected)}</td></tr>)}</tbody>
                  </table>
                )}
              </>
            )}
          </Show>
        </Panel>

        <Panel title="Recent changes to business records" note="The latest change to each kind of document. This is not a full audit log.">
          <Show m={d.recent}>
            {(rc) => rc.length === 0 ? <p className="section-note">No records yet.</p> : (
              <ul className="feed">
                {rc.map((r) => <li key={`${r.doctype}:${r.name}`}><span>{r.label}</span><span className="muted small">{r.by} · {r.when.slice(0, 16).replace('T', ' ')}</span></li>)}
              </ul>
            )}
          </Show>
        </Panel>
        <Panel title="Team activity" note="Enquiries and quotations created in the period, open deals today">
          <Show m={d.team}>
            {(t) => t.length === 0 ? <p className="section-note">No team activity in this period.</p> : (
              <table>
                <thead><tr><th>Person</th><th className="right">Enquiries</th><th className="right">Open deals</th><th className="right">Quotations</th><th className="right">Quoted</th></tr></thead>
                <tbody>{t.map((r) => <tr key={r.user}><td>{r.user}</td><td className="right">{r.enquiries}</td><td className="right">{r.deals}</td><td className="right">{r.quotations}</td><td className="right">{inr(r.quotationValue)}</td></tr>)}</tbody>
              </table>
            )}
          </Show>
        </Panel>
      </div>
      <p className="muted small dash-foot">As of {d.asOf}. <button className="link" onClick={reload}>Refresh</button> · Tasks, approvals and staff targets are not shown because those workflows are not set up yet.</p>
    </>
  )
}

export function Dashboard() {
  const { client, state } = useAuth()
  const [period, setPeriod] = useState<PeriodKey>('30d')
  const [result, reload] = useAsync((signal) => loadOwnerDashboard(client, periodFor(period), new Date(), signal), [client, period])
  const name = state.status === 'signed-in' ? state.user.fullName || state.user.email : ''
  return (
    <section className="page wide-page">
      <PageHeader
        title="Business overview"
        subtitle={name ? `Signed in as ${name}. Figures come live from the company's records, limited to what your role may see.` : undefined}
        actions={
          <>
            <div className="segmented" role="group" aria-label="Reporting period">
              {PERIODS.map((p) => (
                <button key={p.key} className={period === p.key ? 'on' : ''} aria-pressed={period === p.key} onClick={() => setPeriod(p.key)}>{p.label}</button>
              ))}
            </div>
            <button className="btn" onClick={reload}>Refresh</button>
          </>
        }
      />
      {result.status === 'loading' && <Loading label="Loading the company's figures…" />}
      {result.status === 'error' && <ErrorPanel error={result.error} onRetry={reload} />}
      {result.status === 'ok' && <Dashboard_ d={result.data} reload={reload} />}
    </section>
  )
}
