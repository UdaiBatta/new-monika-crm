import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Ban, Copy, FilePlus2, Loader2, RefreshCw, Send, Wallet } from 'lucide-react'
import {
  amendDoc, cancelDoc, companyDefaults, inrCompact, ledgerEntries, loadFinanceOverview, localDay, modesOfPayment, paymentFor, periodFor, runReport, salesInvoiceFrom, submitDoc,
  type PeriodKey,
} from '@monika/domain'
import { useAuth } from '@/auth'
import { Button } from '@/components/ui/button'
import { date, money } from '@/format'
import { useAsync } from '@/hooks'
import { cn } from '@/lib/utils'
import { ErrorPanel, describeError } from '@/ui'
import { RecordLink, recordPath, useWorkspace } from '@/workspace'
import { Card, Empty, Show } from './Inventory'
import { Field, input } from './QuotationWorkspace'
import { Messages } from './Purchasing'
import { isApiError } from '@monika/api-client'

const PERIODS: { key: PeriodKey; label: string }[] = [{ key: 'month', label: 'This month' }, { key: '30d', label: 'Last 30 days' }, { key: 'quarter', label: 'This quarter' }, { key: 'year', label: 'This financial year' }]

export function FinanceOverview() {
  const { client } = useAuth()
  const [key, setKey] = useState<PeriodKey>('month')
  const period = periodFor(key)
  const today = localDay(new Date())
  const [r, reload] = useAsync((s) => loadFinanceOverview(client, period, today, s), [client, period.from, period.to])
  return (
    <div className="mx-auto max-w-[1500px] px-6 pt-5 pb-8">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="m-0 text-[22px] font-semibold tracking-tight text-foreground">Finance overview</h1>
          <p className="m-0 mt-0.5 text-[13px] text-muted-foreground">{period.label} · {date(period.from)} – {date(period.to)} · from ERPNext's submitted invoices, payments and ledger</p>
        </div>
        <div className="flex items-center gap-2">
          <select aria-label="Period" className={cn(input, 'w-48')} value={key} onChange={(e) => setKey(e.target.value as PeriodKey)}>{PERIODS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</select>
          <Button variant="outline" size="sm" onClick={reload}><RefreshCw /> Refresh</Button>
        </div>
      </header>
      {r.status === 'loading' && <div className="grid animate-pulse gap-4 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-24 rounded-xl bg-muted" />)}</div>}
      {r.status === 'error' && <ErrorPanel error={r.error} onRetry={reload} />}
      {r.status === 'ok' && (() => {
        const d = r.data
        const v = <T,>(m: { ok: boolean; value?: T }, f: (x: T) => string) => (m.ok ? f(m.value as T) : '—')
        const tiles = [
          { label: 'Invoiced', value: v(d.invoiced, (x) => inrCompact(x.value)), sub: d.invoiced.ok ? `${d.invoiced.value.count} sales invoices incl. GST ${inrCompact(d.invoiced.value.gst)}` : 'not available for your role', to: '/invoices' },
          { label: 'Collected', value: v(d.collected, (x) => inrCompact(x.value)), sub: d.collected.ok ? `${d.collected.value.count} customer payments` : 'not available for your role', to: '/payments' },
          { label: 'Receivable (outstanding)', value: v(d.receivable, (x) => inrCompact(x.outstanding)), sub: d.receivable.ok ? `${d.receivable.value.unpaidCount} unpaid · ${inrCompact(d.receivable.value.overdue)} overdue` : 'not available for your role', to: '/invoices?view=outstanding', tone: d.receivable.ok && d.receivable.value.overdue > 0 ? 'text-danger' : '' },
          { label: 'Payable (outstanding)', value: v(d.payable, (x) => inrCompact(x.outstanding)), sub: d.payable.ok ? `${d.payable.value.unpaidCount} unpaid supplier invoices · ${inrCompact(d.payable.value.overdue)} overdue` : 'not available for your role', to: '/payables?view=outstanding' },
          { label: 'Paid to suppliers', value: v(d.paidOut, (x) => inrCompact(x.value)), sub: d.paidOut.ok ? `${d.paidOut.value.count} supplier payments` : 'not available for your role', to: '/payments' },
        ]
        return (
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-5">
              {tiles.map((t) => (
                <Link key={t.label} to={t.to} className="rounded-xl border border-border bg-background p-4 no-underline hover:border-primary hover:no-underline">
                  <div className="text-xs font-medium text-muted-foreground">{t.label}</div>
                  <div className={cn('text-[24px] font-semibold tabular-nums text-foreground', t.tone)}>{t.value}</div>
                  <div className="text-xs text-muted-foreground">{t.sub}</div>
                </Link>
              ))}
            </div>
            <p className="m-0 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
              <strong>Invoiced</strong> = sales invoices submitted in the period (excluding returns). <strong>Collected</strong> = customer payments submitted in the period. <strong>Outstanding</strong> = what is still unpaid on submitted invoices today, whatever their date.
              {' '}<strong>Orders booked</strong> ({v(d.ordersBooked, (x) => `${inrCompact(x.value)} in ${x.count} sales orders`)}) is order value, not revenue; open opportunities on the owner dashboard are pipeline, not sales. None of these figures is profit.
            </p>
            <div className="grid gap-4 xl:grid-cols-2">
              <Card title="Needs attention" note="Unpaid invoices past their due date, oldest first">
                <Show m={d.attention}>{(rows) => rows.length === 0 ? <Empty>Nothing overdue.</Empty> : (
                  <ul className="m-0 flex list-none flex-col p-0">{rows.map((x) => (
                    <li key={x.name} className="flex items-center justify-between gap-3 border-b border-border py-2 text-[13px] last:border-0">
                      <span className="min-w-0"><RecordLink to={recordPath(x.doctype, x.name)} className="font-medium">{x.name}</RecordLink><span className="block truncate text-xs text-muted-foreground">{x.doctype === 'Sales Invoice' ? 'Customer' : 'Supplier'} {x.party} · due {date(x.due)}</span></span>
                      <span className="font-semibold tabular-nums text-danger">{money(x.outstanding)}</span>
                    </li>))}</ul>
                )}</Show>
              </Card>
              <Card title="GST in the period" note="Movements on the GST accounts in ERPNext's general ledger. Output = charged to customers, input = paid to suppliers. Information only: no return is prepared or filed from here.">
                <Show m={d.gst}>{(rows) => rows.length === 0 ? <Empty>No GST posted in this period.</Empty> : (
                  <table className="w-full text-[13px]"><tbody>{rows.map((x) => <tr key={x.account} className="border-b border-border last:border-0"><td className="py-1.5">{x.account}</td><td className="py-1.5 text-right tabular-nums">{money(x.amount)}</td></tr>)}</tbody></table>
                )}</Show>
              </Card>
              <Card title="Sales invoices by status" note="All invoices, drafts and submitted (cancelled excluded)" to="/invoices">
                <Show m={d.status}>{(rows) => rows.length === 0 ? <Empty>No invoices.</Empty> : (
                  <div className="flex flex-wrap gap-2">{rows.map((x) => <span key={x.status} className="rounded-lg bg-muted px-3 py-2 text-[13px]"><strong className="tabular-nums">{x.count}</strong> <span className="text-muted-foreground">{x.status.toLowerCase()} · {inrCompact(x.value)}</span></span>)}</div>
                )}</Show>
              </Card>
              <Card title="Reports" note="ERPNext's own reports, read-only, with your role's access">
                <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[13px]">
                  {REPORTS.map((x) => <li key={x.key}><Link to={`/reports/${x.key}`}>{x.label}</Link> <span className="text-xs text-muted-foreground">{x.note}</span></li>)}
                </ul>
              </Card>
            </div>
          </div>
        )
      })()}
    </div>
  )
}

// ------------------------------------------------------------------ reports

const REPORTS = [
  { key: 'receivables', report: 'Accounts Receivable Summary', label: 'Receivables by customer', note: 'outstanding and ageing' },
  { key: 'payables', report: 'Accounts Payable Summary', label: 'Payables by supplier', note: 'outstanding and ageing' },
  { key: 'trial-balance', report: 'Trial Balance', label: 'Trial balance', note: 'this financial year' },
]
export const REPORT_LABELS = Object.fromEntries(REPORTS.map((r) => [r.key, r.label]))

export function ReportPage() {
  const { client } = useAuth()
  const which = REPORTS.find((r) => r.key === useParams()['key'])
  const today = localDay(new Date())
  const [r, reload] = useAsync(async () => {
    if (!which) return null
    const { company, fiscalYear } = await companyDefaults(client)
    const filters: Record<string, unknown> = which.key === 'trial-balance'
      ? { company, fiscal_year: fiscalYear?.name, from_date: fiscalYear?.from, to_date: fiscalYear?.to }
      : { company, report_date: today, ageing_based_on: 'Due Date', range: '30, 60, 90, 120' }
    return runReport(client, which.report, filters)
  }, [client, which?.key])
  if (!which) return <div className="p-6"><Empty>Unknown report.</Empty></div>
  const numeric = (t: string) => ['Currency', 'Float', 'Int'].includes(t)
  return (
    <div className="mx-auto max-w-[1500px] p-6">
      <header className="mb-4 flex items-end justify-between gap-3">
        <div>
          <h1 className="m-0 text-[22px] font-semibold">{which.label}</h1>
          <p className="m-0 text-[13px] text-muted-foreground">ERPNext report "{which.report}" · read-only · as of {date(today)}</p>
        </div>
        <Button variant="outline" size="sm" onClick={reload}><RefreshCw /> Refresh</Button>
      </header>
      {r.status === 'loading' && <div className="h-40 animate-pulse rounded-xl bg-muted" />}
      {r.status === 'error' && <ErrorPanel error={r.error} onRetry={reload} />}
      {r.status === 'ok' && r.data && (r.data.rows.length === 0 ? <Empty>Nothing to show.</Empty> : (() => {
        const cols = r.data.columns.filter((c) => c.field && !['currency', 'party_type', 'sales_person', 'acc_number', 'acc_name'].includes(c.field) && r.data!.rows.some((x) => x[c.field] !== undefined && x[c.field] !== null && x[c.field] !== ''))
        return (
          <section className="overflow-x-auto rounded-xl border border-border bg-background">
            <table className="w-full text-[13px]">
              <thead><tr className="bg-muted text-left text-xs text-muted-foreground">{cols.map((c) => <th key={c.field} className={cn('px-3 py-2 font-medium', numeric(c.type) && 'text-right')}>{c.label}</th>)}</tr></thead>
              <tbody>{r.data.rows.map((row, i) => (
                <tr key={i} className="border-t border-border">{cols.map((c) => {
                  const val = row[c.field]
                  return <td key={c.field} className={cn('px-3 py-1.5', numeric(c.type) && 'text-right tabular-nums')} style={c.field === 'account' ? { paddingLeft: `${12 + Number(row['indent'] ?? 0) * 16}px` } : undefined}>{c.type === 'Currency' ? money(Number(val ?? 0)) : String(val ?? '')}</td>
                })}</tr>
              ))}</tbody>
            </table>
          </section>
        )
      })())}
    </div>
  )
}

// ------------------------------------------------------------------ actions on record pages

const errorText = (e: unknown, fallback: string) => (isApiError(e) ? (e.code === 'forbidden' ? `${e.message} (Your role is not allowed to do this in ERPNext.)` : e.message) : fallback)

/** Submit / cancel / amend for a document, with ERPNext deciding whether the role may. */
export function LifecycleButtons({ doctype, name, docstatus, onChanged, cancelBlocked }: { doctype: string; name: string; docstatus: number; onChanged: () => void; cancelBlocked?: string | undefined }) {
  const { client } = useAuth()
  const ws = useWorkspace()
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  const act = (label: string, confirmText: string | null, fn: () => Promise<void>) => async () => {
    if (confirmText && !window.confirm(confirmText)) return
    setBusy(label)
    setError(undefined)
    try {
      await fn()
    } catch (e) {
      setError(errorText(e, 'Nothing was changed.'))
    } finally {
      setBusy(undefined)
    }
  }
  return (
    <>
      {docstatus === 0 && <Button disabled={!!busy} onClick={act('submit', `Submit ${name}? A submitted document is final and posts to the ledger; changes then need cancel and amend.`, async () => (await submitDoc(client, doctype, name), onChanged()))}>{busy === 'submit' ? <Loader2 className="animate-spin" /> : <Send />} Submit</Button>}
      {docstatus === 1 && <Button variant="outline" disabled={!!busy || !!cancelBlocked} title={cancelBlocked} onClick={act('cancel', `Cancel ${name}? ERPNext reverses its ledger entries; the document stays on record as cancelled.`, async () => (await cancelDoc(client, doctype, name), onChanged()))}>{busy === 'cancel' ? <Loader2 className="animate-spin" /> : <Ban />} Cancel</Button>}
      {docstatus === 2 && <Button disabled={!!busy} onClick={act('amend', null, async () => ws.openTab(recordPath(doctype, String((await amendDoc(client, doctype, name))['name']))))}><Copy /> Amend</Button>}
      {error && <p role="alert" className="m-0 basis-full rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p>}
    </>
  )
}

export function SalesInvoiceButton({ from, source }: { from: 'Sales Order' | 'Delivery Note'; source: string }) {
  const { client } = useAuth()
  const ws = useWorkspace()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  return (
    <>
      <Button variant="outline" disabled={busy} onClick={async () => {
        setBusy(true)
        setError(undefined)
        try {
          ws.openTab(recordPath('Sales Invoice', await salesInvoiceFrom(client, from, source)))
        } catch (e) {
          setError(errorText(e, 'No invoice was created.'))
        } finally {
          setBusy(false)
        }
      }}>{busy ? <Loader2 className="animate-spin" /> : <FilePlus2 />} Create invoice</Button>
      {error && <p role="alert" className="m-0 basis-full rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p>}
    </>
  )
}

/** Records a payment against a submitted invoice: a draft Payment Entry, opened for review and submission. */
export function PaymentPanel({ doctype, invoice, outstanding }: { doctype: 'Sales Invoice' | 'Purchase Invoice'; invoice: string; outstanding: number }) {
  const { client } = useAuth()
  const ws = useWorkspace()
  const [modes] = useAsync((s) => modesOfPayment(client, s), [client])
  const [f, setF] = useState({ amount: String(outstanding), mode: '', ref: '', refDate: localDay(new Date()), date: localDay(new Date()) })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const bank = modes.status === 'ok' && modes.data.find((m) => m.name === f.mode)?.type === 'Bank'
  const amount = Number(f.amount)
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-primary/30 bg-brand-soft p-4">
      <h3 className="m-0 flex items-center gap-1.5 text-[13px] font-semibold"><Wallet className="size-4" /> {doctype === 'Sales Invoice' ? 'Record a payment received' : 'Record a payment to the supplier'}</h3>
      <div className="flex flex-wrap items-end gap-2">
        <Field label={`Amount (outstanding ${money(outstanding)})`}><input type="number" min={0} step="any" className={cn(input, 'w-40 text-right')} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Paid by"><select className={input} value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}><option value="">Choose…</option>{modes.status === 'ok' && modes.data.map((m) => <option key={m.name}>{m.name}</option>)}</select></Field>
        <Field label="Payment date"><input type="date" className={input} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        {bank && <Field label="Reference / UTR / cheque no."><input className={input} value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} /></Field>}
        {bank && <Field label="Reference date"><input type="date" className={input} value={f.refDate} onChange={(e) => setF({ ...f, refDate: e.target.value })} /></Field>}
        <Button disabled={busy || !(amount > 0) || amount > outstanding + 0.005 || !f.mode || (bank && !f.ref.trim())} onClick={async () => {
          setBusy(true)
          setError(undefined)
          try {
            const pe = await paymentFor(client, { doctype, invoice, amount, mode_of_payment: f.mode, posting_date: f.date, ...(bank ? { reference_no: f.ref.trim(), reference_date: f.refDate } : {}) })
            ws.openTab(recordPath('Payment Entry', pe))
          } catch (e) {
            setError(errorText(e, 'No payment was recorded.'))
          } finally {
            setBusy(false)
          }
        }}>{busy ? <Loader2 className="animate-spin" /> : <FilePlus2 />} Create draft payment</Button>
      </div>
      {amount > outstanding + 0.005 && <p className="m-0 text-xs text-danger">More than the outstanding amount.</p>}
      <Messages error={error} />
      <p className="m-0 text-[11px] text-muted-foreground">A partial amount is allowed. The invoice's outstanding balance changes only when ERPNext accepts the submitted payment; nothing is changed here.</p>
    </section>
  )
}

/** The general-ledger rows a submitted document posted, read-only. */
export function LedgerPanel({ voucherType, voucherNo }: { voucherType: string; voucherNo: string }) {
  const { client } = useAuth()
  const [r] = useAsync((s) => ledgerEntries(client, voucherType, voucherNo, s), [client, voucherType, voucherNo])
  return (
    <section className="rounded-xl border border-border bg-background p-4">
      <h3 className="mb-2 text-[13px] font-semibold">Accounting entries</h3>
      {r.status === 'loading' && <p className="m-0 text-[13px] text-muted-foreground">Loading…</p>}
      {r.status === 'error' && <p className="m-0 text-[13px] text-muted-foreground">{describeError(r.error).title}{r.error.code === 'forbidden' ? ': your role cannot see the ledger.' : ''}</p>}
      {r.status === 'ok' && (r.data.length === 0 ? <p className="m-0 text-[13px] text-muted-foreground">No ledger entries (draft, cancelled, or nothing posted).</p> : (
        <table className="w-full text-[13px]">
          <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 font-medium">Account</th><th className="py-1 font-medium">Party</th><th className="py-1 text-right font-medium">Debit</th><th className="py-1 text-right font-medium">Credit</th></tr></thead>
          <tbody>
            {r.data.map((x, i) => <tr key={i} className="border-t border-border"><td className="py-1.5">{x.account}</td><td className="py-1.5 text-muted-foreground">{x.party}</td><td className="py-1.5 text-right tabular-nums">{x.debit ? money(x.debit) : ''}</td><td className="py-1.5 text-right tabular-nums">{x.credit ? money(x.credit) : ''}</td></tr>)}
            <tr className="border-t border-border font-semibold"><td className="py-1.5" colSpan={2}>Total</td><td className="py-1.5 text-right tabular-nums">{money(r.data.reduce((t, x) => t + x.debit, 0))}</td><td className="py-1.5 text-right tabular-nums">{money(r.data.reduce((t, x) => t + x.credit, 0))}</td></tr>
          </tbody>
        </table>
      ))}
    </section>
  )
}

