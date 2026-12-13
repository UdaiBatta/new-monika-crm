import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { AlertTriangle, Ban, CheckCircle2, Copy, FilePlus2, Loader2, PackageCheck, Plus, RefreshCw, Save, Send, Trash2 } from 'lucide-react'
import { isApiError } from '@monika/api-client'
import {
  isDuplicateRefusal,
  openRequestsFor,
  amendDoc, cancelDoc, contactsAndAddresses, getPurchaseOrder, inrCompact, linkedRecords, loadPurchasingOverview, localDay, purchaseTaxTemplates, savePurchaseOrder,
  saveSupplier, searchPurchaseItems, searchSuppliers, submitDoc, validatePurchaseOrder, createRequirement, addPartyAddress, addPartyContact, purchaseInvoiceFrom, purchaseOrderFromRequirement,
  type LinkGroup, type PurchaseOrderDoc, type PurchaseOrderDraft,
} from '@monika/domain'
import { useAuth } from '@/auth'
import { Button } from '@/components/ui/button'
import { date, money, qty } from '@/format'
import { useAsync } from '@/hooks'
import { cn } from '@/lib/utils'
import { Badge, ErrorPanel } from '@/ui'
import { RecordLink, recordPath, useWorkspace } from '@/workspace'
import { Card, Empty, Show } from './Inventory'
import { DuplicateCheck, PresenceBar, RecentChanges } from '@/components/Collab'
import { Field, Picker, input } from './QuotationWorkspace'

const errorText = (e: unknown, fallback: string) => (isApiError(e) ? (e.code === 'forbidden' ? `${e.message} (Your role is not allowed to do this in ERPNext.)` : e.message) : fallback)

/** Runs one action at a time and reports its error; used by every editor on this page. */
function useRunner() {
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const [refused, setRefused] = useState(false) // the server refused a duplicate: offer the owner's override
  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label)
    setError(undefined)
    setNotice(undefined)
    setRefused(false)
    try {
      await fn()
    } catch (e) {
      setRefused(isDuplicateRefusal(e))
      setError(errorText(e, 'Something went wrong. Nothing was changed.'))
    } finally {
      setBusy(undefined)
    }
  }
  return { busy, error, notice, setNotice, run, refused }
}

/** Shown after the server refused a duplicate. Only the owner's account may go ahead; others get a clear refusal. */
export function CreateAnyway({ refused, busy, onClick }: { refused: boolean; busy: boolean; onClick: () => void }) {
  if (!refused) return null
  return <div><Button variant="outline" disabled={busy} onClick={onClick}>Create anyway (owner only)</Button></div>
}

/** Open purchase requests that already include the chosen items, so the same thing is not requested twice. */
function AlreadyRequested({ codes }: { codes: string[] }) {
  const { client } = useAuth()
  const key = codes.slice().sort().join('|')
  const [open] = useAsync(() => openRequestsFor(client, key ? key.split('|') : []), [client, key])
  if (open.status !== 'ok' || !open.data.length) return null
  return (
    <div role="alert" className="flex flex-col gap-1.5 rounded-lg border border-warning/40 bg-warning-soft px-3 py-2 text-[13px]">
      <div className="flex items-center gap-1.5 font-medium"><AlertTriangle className="size-4 text-warning" /> Already requested and not yet ordered:</div>
      {open.data.map((r) => (
        <div key={r.name + r.item_code} className="flex flex-wrap items-center gap-2">
          <RecordLink to={recordPath('Material Request', r.name)} className="font-medium">{r.name}</RecordLink>
          <span className="text-xs text-muted-foreground">{r.item_code} · {r.qty} · needed by {r.schedule_date} · {r.status} · by {r.owner_name}</span>
        </div>
      ))}
    </div>
  )
}

export function Messages({ error, notice }: { error?: string | undefined; notice?: string | undefined }) {
  return (
    <>
      {error && <p role="alert" className="m-0 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p>}
      {notice && <p role="status" className="m-0 flex items-center gap-2 rounded-lg border border-success/30 bg-success-soft px-3 py-2 text-[13px] text-success"><CheckCircle2 className="size-4" /> {notice}</p>}
    </>
  )
}

// ------------------------------------------------------------------ overview

export function PurchasingOverview() {
  const { client } = useAuth()
  const ws = useWorkspace()
  const [r, reload] = useAsync((s) => loadPurchasingOverview(client, new Date(), s), [client])
  return (
    <div className="mx-auto max-w-[1500px] px-6 pt-5 pb-8">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="m-0 text-[22px] font-semibold tracking-tight text-foreground">Purchasing overview</h1>
          <p className="m-0 mt-0.5 text-[13px] text-muted-foreground">Requirements, purchase orders, receipts and supplier invoices · live from ERPNext</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => ws.openTab('/r/Material%20Request/new')}><Plus /> New requirement</Button>
          <Button size="sm" onClick={() => ws.openTab(recordPath('Purchase Order', 'new'))}><FilePlus2 /> New purchase order</Button>
          <Button variant="outline" size="sm" onClick={reload}><RefreshCw /> Refresh</Button>
        </div>
      </header>
      {r.status === 'loading' && <div className="grid animate-pulse gap-4 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-24 rounded-xl bg-muted" />)}</div>}
      {r.status === 'error' && <ErrorPanel error={r.error} onRetry={reload} />}
      {r.status === 'ok' && (() => {
        const d = r.data
        const overdue = d.awaiting.ok ? d.awaiting.value.filter((x) => x.overdue).length : 0
        const tiles = [
          { label: 'Open purchase orders', value: d.orders.ok ? String(d.orders.value.open) : '—', sub: d.orders.ok ? `${inrCompact(d.orders.value.openValue)} incl. GST` : '', to: '/purchase-orders?view=open' },
          { label: 'Awaiting receipt', value: d.awaiting.ok ? String(d.awaiting.value.length) : '—', sub: `${overdue} overdue`, to: '/purchase-orders?view=receive', tone: overdue ? 'text-danger' : '' },
          { label: 'Incoming stock value', value: d.incoming.ok ? inrCompact(d.incoming.value.value) : '—', sub: d.incoming.ok ? `${d.incoming.value.lines} lines still to arrive, excl. GST` : 'not available', to: '/purchase-orders?view=receive' },
          { label: 'Pending requirements', value: d.requirements.ok ? String(d.requirements.value.length) : '—', sub: 'not yet fully ordered', to: '/requirements' },
          { label: 'Unpaid supplier invoices', value: d.invoices.ok ? String(d.invoices.value.unpaid) : '—', sub: d.invoices.ok ? `${inrCompact(d.invoices.value.outstanding)} outstanding · ${d.invoices.value.overdue} overdue` : 'not available for your role', to: '/payables?view=outstanding' },
        ]
        return (
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-5">
              {tiles.map((t) => (
                <Link key={t.label} to={t.to} className="rounded-xl border border-border bg-background p-4 no-underline hover:border-primary hover:no-underline">
                  <div className="text-xs font-medium text-muted-foreground">{t.label}</div>
                  <div className={cn('text-[24px] font-semibold tabular-nums text-foreground', t.tone)}>{t.value}</div>
                  {t.sub && <div className="text-xs text-muted-foreground">{t.sub}</div>}
                </Link>
              ))}
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
              <Card title="Awaiting receipt" note="Submitted purchase orders not fully received, earliest expected first" to="/purchase-orders?view=receive">
                <Show m={d.awaiting}>{(rows) => rows.length === 0 ? <Empty>Nothing on order.</Empty> : (
                  <ul className="m-0 flex list-none flex-col p-0">{rows.map((x) => (
                    <li key={x.name} className="flex items-center justify-between gap-3 border-b border-border py-2 text-[13px] last:border-0">
                      <span className="min-w-0"><RecordLink to={recordPath('Purchase Order', x.name)} className="font-medium">{x.name}</RecordLink><span className="block truncate text-xs text-muted-foreground">{x.supplier} · expected {date(x.due)} · {Math.round(x.received)}% received · {money(x.total)}</span></span>
                      {x.overdue && <Badge tone="danger">Overdue</Badge>}
                      <Button size="sm" variant="outline" onClick={() => ws.openTab(`/receive/${encodeURIComponent(x.name)}`)}><PackageCheck /> Receive</Button>
                    </li>))}</ul>
                )}</Show>
              </Card>
              <Card title="Pending requirements" note="Submitted material requests (type Purchase) not yet fully ordered. Nothing is ordered automatically." to="/requirements">
                <Show m={d.requirements}>{(rows) => rows.length === 0 ? <Empty>No open requirements.</Empty> : (
                  <ul className="m-0 flex list-none flex-col p-0">{rows.map((x) => (
                    <li key={x.name} className="flex items-center justify-between gap-3 border-b border-border py-2 text-[13px] last:border-0">
                      <span><RecordLink to={recordPath('Material Request', x.name)} className="font-medium">{x.name}</RecordLink><span className="block text-xs text-muted-foreground">needed by {date(x.due)} · {Math.round(x.ordered)}% ordered</span></span>
                      <Badge tone="warning">{x.status}</Badge>
                    </li>))}</ul>
                )}</Show>
              </Card>
              <Card title="Shortages" note="Projected stock below zero (reserved for orders beyond stock + on order). Raise a requirement to cover it." to="/products">
                <Show m={d.shortages}>{(rows) => rows.length === 0 ? <Empty>No shortages.</Empty> : (
                  <ul className="m-0 flex list-none flex-col p-0">{rows.map((x) => (
                    <li key={x.item_code + x.warehouse} className="flex items-center justify-between gap-3 border-b border-border py-2 text-[13px] last:border-0">
                      <span><RecordLink to={recordPath('Item', x.item_code)} className="font-medium">{x.item_code}</RecordLink><span className="block text-xs text-muted-foreground">{x.warehouse} · <span className="font-semibold text-danger">{qty(x.projected)} projected</span> · {qty(x.ordered)} on order</span></span>
                      <Button size="sm" variant="outline" onClick={() => ws.openTab(`/r/Material%20Request/new?item=${encodeURIComponent(x.item_code)}&qty=${Math.ceil(-x.projected)}`)}>Raise requirement</Button>
                    </li>))}</ul>
                )}</Show>
              </Card>
              <Card title="Recent goods receipts" to="/receipts">
                <Show m={d.receipts}>{(rows) => rows.length === 0 ? <Empty>No receipts yet.</Empty> : (
                  <ul className="m-0 flex list-none flex-col p-0">{rows.map((x) => (
                    <li key={x.name} className="flex items-center justify-between gap-3 border-b border-border py-2 text-[13px] last:border-0">
                      <span><RecordLink to={recordPath('Purchase Receipt', x.name)} className="font-medium">{x.name}</RecordLink><span className="block text-xs text-muted-foreground">{x.supplier} · {date(x.date)}</span></span>
                      <span className="tabular-nums">{money(x.total)}</span>
                    </li>))}</ul>
                )}</Show>
              </Card>
              <Card title="Draft purchase orders" note="Saved but not submitted to the supplier">
                <Show m={d.orders}>{(o) => o.drafts.length === 0 ? <Empty>No drafts.</Empty> : (
                  <ul className="m-0 flex list-none flex-col p-0">{o.drafts.map((x) => (
                    <li key={x.name} className="flex items-center justify-between gap-3 border-b border-border py-2 text-[13px] last:border-0">
                      <span><RecordLink to={recordPath('Purchase Order', x.name)} className="font-medium">{x.name}</RecordLink><span className="block text-xs text-muted-foreground">{x.supplier} · saved {x.modified.slice(0, 10)}</span></span>
                      <span className="tabular-nums">{money(x.total)}</span>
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

// ------------------------------------------------------------------ purchase order editor

interface Line { key: string; item_code: string; item_name: string; qty: number; rate?: number | undefined; uom: string }
interface Form { supplier: string; supplier_label: string; transaction_date: string; schedule_date: string; taxes_and_charges: string; lines: Line[] }
let lk = 0
const key = () => `p${lk++}`
const fromDoc = (d: PurchaseOrderDoc): Form => ({
  supplier: d.supplier, supplier_label: d.supplier_name || d.supplier, transaction_date: d.transaction_date, schedule_date: d.schedule_date, taxes_and_charges: d.taxes_and_charges,
  lines: d.items.map((i) => ({ key: key(), item_code: i.item_code, item_name: i.item_name, qty: i.qty, rate: i.rate, uom: i.uom })),
})
const toDraft = (f: Form, name?: string, modified?: string): PurchaseOrderDraft => ({
  ...(name ? { name } : {}), ...(modified ? { modified } : {}), supplier: f.supplier, transaction_date: f.transaction_date, schedule_date: f.schedule_date, taxes_and_charges: f.taxes_and_charges,
  items: f.lines.map((l) => ({ item_code: l.item_code, qty: l.qty, ...(l.rate !== undefined ? { rate: l.rate } : {}), uom: l.uom })),
})

export function PurchaseOrderWorkspace() {
  const params = useParams()
  const [sp] = useSearchParams()
  const routeName = decodeURIComponent(params['name'] ?? 'new')
  const isNew = routeName === 'new'
  const { client } = useAuth()
  const ws = useWorkspace()
  const { busy, error, notice, setNotice, run } = useRunner()
  const [doc, setDoc] = useState<PurchaseOrderDoc | null>(null)
  const [links, setLinks] = useState<LinkGroup[]>([])
  const [form, setForm] = useState<Form>({ supplier: sp.get('supplier') ?? '', supplier_label: sp.get('supplier') ?? '', transaction_date: localDay(new Date()), schedule_date: '', taxes_and_charges: '', lines: [] })
  const [dirty, setDirtyState] = useState(false)
  const [loadError, setLoadError] = useState<string>()
  const [templates] = useAsync((s) => purchaseTaxTemplates(client, s), [client])
  const setDirty = (d: boolean) => (setDirtyState(d), ws.setDirty(d))
  const edit = (f: (x: Form) => Form) => (setForm(f), setDirty(true), setNotice(undefined))

  const reload = async (name: string) => {
    try {
      const d = await getPurchaseOrder(client, name)
      setDoc(d)
      setForm(fromDoc(d))
      setDirty(false)
      setLinks(await linkedRecords(client, 'Purchase Order', await client.get('Purchase Order', name)))
    } catch (e) {
      setLoadError(errorText(e, 'Could not load the purchase order.'))
    }
  }
  useEffect(() => {
    if (!isNew) void reload(routeName)
    return () => ws.setDirty(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeName])

  if (!isNew && !doc) return <div className="p-8">{loadError ? <p className="rounded-lg border border-danger/30 bg-danger-soft p-4 text-[13px] text-danger">{loadError}</p> : <p className="flex items-center gap-2 text-[13px] text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Loading purchase order…</p>}</div>

  const editable = isNew || doc?.docstatus === 0
  const problems = validatePurchaseOrder(toDraft(form))
  const status = isNew ? 'New' : doc!.docstatus === 0 ? 'Draft' : doc!.docstatus === 2 ? 'Cancelled' : doc!.status
  const hasDownstream = links.some((g) => (g.doctype === 'Purchase Receipt' || g.doctype === 'Purchase Invoice') && g.rows.ok && g.rows.value.length > 0)

  const save = () => run('save', async () => {
    const saved = await savePurchaseOrder(client, toDraft(form, doc?.name, doc?.modified))
    setDoc(saved)
    setForm(fromDoc(saved))
    setDirty(false)
    setNotice('Draft saved. Prices, GST and totals are calculated by ERPNext.')
    if (isNew) ws.navigate(recordPath('Purchase Order', saved.name))
  })
  const submit = () => doc && window.confirm(`Submit ${doc.name} to ${doc.supplier_name || doc.supplier}? A submitted order is final: changes then need cancel and amend.`) && run('submit', async () => {
    await submitDoc(client, 'Purchase Order', doc.name)
    await reload(doc.name)
    setNotice('Purchase order submitted. It now counts as on order in stock projections.')
  })
  const cancel = () => doc && window.confirm(`Cancel ${doc.name}? It stays on record as cancelled; you can then amend it.`) && run('cancel', async () => {
    await cancelDoc(client, 'Purchase Order', doc.name)
    await reload(doc.name)
    setNotice('Purchase order cancelled. Use "Amend" to create the revised version.')
  })
  const amend = () => doc && run('amend', async () => ws.openTab(recordPath('Purchase Order', String((await amendDoc(client, 'Purchase Order', doc.name))['name']))))

  return (
    <div className="mx-auto flex max-w-[1500px] flex-col gap-4 p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="m-0 text-xs font-medium tracking-wide text-muted-foreground uppercase">Purchase order</p>
          <h1 className="m-0 text-xl font-semibold text-foreground">{isNew ? 'New purchase order' : doc!.name}</h1>
          <p className="m-0 text-[13px] text-muted-foreground">{form.supplier_label || 'No supplier chosen yet'}{doc?.amended_from && <> · revision of <RecordLink to={recordPath('Purchase Order', doc.amended_from)}>{doc.amended_from}</RecordLink></>}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={status === 'Cancelled' ? 'danger' : status === 'Draft' || status === 'New' ? 'warning' : status === 'Completed' ? 'success' : 'info'}>{status}</Badge>
          {dirty && <span className="text-xs text-warning">Unsaved changes</span>}
          {editable && <Button variant="outline" onClick={save} disabled={!dirty || problems.length > 0 || !!busy}>{busy === 'save' ? <Loader2 className="animate-spin" /> : <Save />} Save draft</Button>}
          {doc?.docstatus === 0 && <Button onClick={submit} disabled={dirty || !!busy} title={dirty ? 'Save the draft first' : undefined}>{busy === 'submit' ? <Loader2 className="animate-spin" /> : <Send />} Submit</Button>}
          {doc?.docstatus === 1 && doc.per_received < 100 && <Button onClick={() => ws.openTab(`/receive/${encodeURIComponent(doc.name)}`)}><PackageCheck /> Receive goods</Button>}
          {doc?.docstatus === 1 && <SupplierInvoiceButton from="Purchase Order" source={doc.name} disabled={doc.per_billed >= 100} />}
          {doc?.docstatus === 1 && !hasDownstream && <Button variant="outline" onClick={cancel} disabled={!!busy}><Ban /> Cancel</Button>}
          {doc?.docstatus === 2 && <Button onClick={amend} disabled={!!busy}><Copy /> Amend</Button>}
        </div>
      </header>
      {doc && <PresenceBar doctype="Purchase Order" name={doc.name} editing={dirty} opened={doc.modified} onReload={() => (!dirty || window.confirm('Reload and lose your unsaved changes?')) && void reload(doc.name)} />}
      <Messages error={error} notice={notice} />

      <section className="grid gap-3 rounded-xl border border-border bg-background p-4 md:grid-cols-2 xl:grid-cols-5">
        <Field label="Supplier" className="xl:col-span-2">
          {editable && !form.supplier ? (
            <Picker label="Find supplier" placeholder="Search supplier name or GSTIN…" search={(t, s) => searchSuppliers(client, t, s)} render={(p) => <><span className="font-medium">{p.label}</span> <span className="text-muted-foreground">{p.gstin || 'no GSTIN'}</span></>} onPick={(p) => edit((f) => ({ ...f, supplier: p.name, supplier_label: p.label }))} />
          ) : (
            <div className="flex items-center gap-2">
              <span className={cn(input, 'flex items-center truncate')}><RecordLink to={recordPath('Supplier', form.supplier)}>{form.supplier_label}</RecordLink></span>
              {editable && <Button variant="ghost" size="sm" onClick={() => edit((f) => ({ ...f, supplier: '', supplier_label: '' }))}>Change</Button>}
            </div>
          )}
        </Field>
        <Field label="Order date"><input type="date" className={input} disabled={!editable} value={form.transaction_date} onChange={(e) => edit((f) => ({ ...f, transaction_date: e.target.value }))} /></Field>
        <Field label="Expected delivery"><input type="date" className={input} disabled={!editable} value={form.schedule_date} onChange={(e) => edit((f) => ({ ...f, schedule_date: e.target.value }))} /></Field>
        <Field label="GST template">
          <select className={input} disabled={!editable} value={form.taxes_and_charges} onChange={(e) => edit((f) => ({ ...f, taxes_and_charges: e.target.value }))}>
            <option value="">No tax</option>
            {templates.status === 'ok' && templates.data.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
          </select>
        </Field>
      </section>

      <div className="grid gap-4 xl:grid-cols-12">
        <section className="overflow-hidden rounded-xl border border-border bg-background xl:col-span-9">
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
            <h2 className="m-0 text-[14px] font-semibold">Items</h2>
            {editable && <div className="w-96 max-w-full"><Picker label="Add item" placeholder="Add item: code, name or brand…" search={(t, s) => searchPurchaseItems(client, t, s)} render={(p) => <span><span className="font-medium">{p.item_code}</span> <span className="text-muted-foreground">{p.item_name}</span>{p.has_serial_no && <span className="ml-2 text-[11px] text-muted-foreground">serial</span>}</span>} onPick={(p) => edit((f) => ({ ...f, lines: [...f.lines, { key: key(), item_code: p.item_code, item_name: p.item_name, qty: 1, uom: p.stock_uom }] }))} /></div>}
          </div>
          {form.lines.length === 0 ? <p className="m-0 p-6 text-center text-[13px] text-muted-foreground">{editable ? 'Add the first item with the search box above.' : 'No items.'}</p> : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[13px]">
                <thead><tr className="bg-muted text-left text-[11px] font-semibold tracking-wide text-muted-foreground uppercase"><th className="static bg-transparent px-3 py-2">Item</th><th className="static bg-transparent px-3 py-2 text-right">Qty</th><th className="static bg-transparent px-3 py-2">Unit</th><th className="static bg-transparent px-3 py-2 text-right">Rate (excl. GST)</th><th className="static bg-transparent px-3 py-2 text-right">Amount</th><th className="static bg-transparent px-3 py-2 text-right">Received</th>{editable && <th className="static bg-transparent px-3 py-2" />}</tr></thead>
                <tbody>{form.lines.map((l, i) => {
                  const server = !dirty ? doc?.items[i] : undefined
                  const set = (patch: Partial<Line>) => edit((f) => ({ ...f, lines: f.lines.map((x) => (x.key === l.key ? { ...x, ...patch } : x)) }))
                  return (
                    <tr key={l.key} className="border-t border-border align-top">
                      <td className="max-w-72 px-3 py-2"><RecordLink to={recordPath('Item', l.item_code)} className="font-medium">{l.item_code}</RecordLink><div className="truncate text-xs text-muted-foreground">{l.item_name}{server?.material_request ? ` · for ${server.material_request}` : ''}</div></td>
                      <td className="px-3 py-2 text-right">{editable ? <input type="number" min={0} step="any" aria-label={`Quantity for ${l.item_code}`} className={cn(input, 'w-20 text-right')} value={l.qty} onChange={(e) => set({ qty: Number(e.target.value) })} /> : qty(l.qty)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{l.uom}</td>
                      <td className="px-3 py-2 text-right">{editable ? <input type="number" min={0} step="any" aria-label={`Rate for ${l.item_code}`} placeholder="buying price" className={cn(input, 'w-28 text-right')} value={l.rate ?? ''} onChange={(e) => set({ rate: e.target.value === '' ? undefined : Number(e.target.value) })} /> : money(l.rate)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{server ? money(server.amount) : <span className="text-xs text-muted-foreground">on save</span>}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{server ? qty(server.received_qty) : '—'}</td>
                      {editable && <td className="px-2 py-2"><Button variant="ghost" size="icon" aria-label={`Remove ${l.item_code}`} onClick={() => edit((f) => ({ ...f, lines: f.lines.filter((x) => x.key !== l.key) }))}><Trash2 /></Button></td>}
                    </tr>
                  )
                })}</tbody>
              </table>
            </div>
          )}
          {editable && problems.length > 0 && (form.lines.length > 0 || form.supplier) && <p className="m-0 border-t border-border px-4 py-2 text-xs text-warning">{problems.join(' ')}</p>}
        </section>
        <aside className="flex flex-col gap-4 xl:col-span-3">
          <section className="rounded-xl border border-border bg-background p-4">
            <h2 className="m-0 mb-3 text-[14px] font-semibold">Totals</h2>
            {!doc || dirty ? <p className="m-0 text-[13px] text-muted-foreground">{isNew ? 'Save the draft to let ERPNext price it and calculate GST.' : 'Unsaved changes. Save to recalculate in ERPNext.'}</p> : (
              <dl className="m-0 flex flex-col gap-1.5 text-[13px]">
                <div className="flex justify-between"><dt className="text-muted-foreground">Net total</dt><dd className="m-0 tabular-nums">{money(doc.net_total)}</dd></div>
                {doc.taxes.map((t, i) => <div key={i} className="flex justify-between"><dt className="text-muted-foreground">{t.description} ({t.rate}%)</dt><dd className="m-0 tabular-nums">{money(t.tax_amount)}</dd></div>)}
                {doc.taxes.length === 0 && <div className="text-xs text-muted-foreground">No GST applied{doc.gst_category === 'Unregistered' ? ' (supplier has no GSTIN: ERPNext/India Compliance does not allow input GST)' : ''}.</div>}
                <div className="mt-1 flex justify-between border-t border-border pt-2 text-[15px] font-semibold"><dt>Grand total</dt><dd className="m-0 tabular-nums">{money(doc.grand_total)}</dd></div>
                <div className="text-[11px] text-muted-foreground">Place of supply {doc.place_of_supply || '—'} · {Math.round(doc.per_received)}% received · {Math.round(doc.per_billed)}% billed</div>
              </dl>
            )}
          </section>
          {links.map((g) => (
            <section key={g.label} className="rounded-xl border border-border bg-background p-4">
              <h2 className="m-0 mb-2 text-[13px] font-semibold">{g.label}</h2>
              {g.rows.ok ? (g.rows.value.length ? g.rows.value.map((r) => <div key={r.name} className="flex justify-between gap-2 text-[13px]"><RecordLink to={recordPath(r.doctype, r.name)}>{r.name}</RecordLink><Badge>{r.status}</Badge></div>) : <p className="m-0 text-[13px] text-muted-foreground">None yet.</p>) : <p className="m-0 text-[13px] text-muted-foreground">Not available for your role.</p>}
            </section>
          ))}
          {doc && <RecentChanges doctype="Purchase Order" name={doc.name} version={doc.modified} />}
        </aside>
      </div>
      {editable && <p className="m-0 text-[11px] text-muted-foreground">Leave the rate empty to use ERPNext's buying price. GST needs a supplier with a GSTIN; India Compliance refuses it otherwise.</p>}
    </div>
  )
}

// ------------------------------------------------------------------ supplier invoice from an order or receipt

export function SupplierInvoiceButton({ from, source, disabled }: { from: 'Purchase Order' | 'Purchase Receipt'; source: string; disabled?: boolean }) {
  const { client } = useAuth()
  const ws = useWorkspace()
  const [open, setOpen] = useState(false)
  const [bill, setBill] = useState({ no: '', date: localDay(new Date()) })
  const { busy, error, run } = useRunner()
  if (!open) return <Button variant="outline" disabled={disabled} title={disabled ? 'Fully billed' : undefined} onClick={() => setOpen(true)}><FilePlus2 /> Supplier invoice</Button>
  return (
    <div className="flex w-full flex-wrap items-end gap-2 rounded-xl border border-primary/30 bg-brand-soft p-3">
      <Field label="Supplier's invoice number"><input className={input} value={bill.no} onChange={(e) => setBill((b) => ({ ...b, no: e.target.value }))} /></Field>
      <Field label="Invoice date"><input type="date" className={input} value={bill.date} onChange={(e) => setBill((b) => ({ ...b, date: e.target.value }))} /></Field>
      <Button disabled={!bill.no.trim() || !bill.date || !!busy} onClick={() => run('pi', async () => { const pi = await purchaseInvoiceFrom(client, from, source, bill.no, bill.date); setOpen(false); ws.openTab(recordPath('Purchase Invoice', pi)) })}>{busy ? <Loader2 className="animate-spin" /> : <FilePlus2 />} Create draft</Button>
      <Button variant="ghost" onClick={() => setOpen(false)}>Close</Button>
      {error && <p className="m-0 w-full text-[13px] text-danger">{error}</p>}
      <p className="m-0 w-full text-[11px] text-muted-foreground">ERPNext copies the lines, prices and GST from {source}. A number already recorded for this supplier is refused.</p>
    </div>
  )
}

// ------------------------------------------------------------------ new requirement

export function NewRequirement() {
  const [sp] = useSearchParams()
  const { client } = useAuth()
  const ws = useWorkspace()
  const { busy, error, run, refused } = useRunner()
  const [due, setDue] = useState('')
  const [lines, setLines] = useState<{ key: string; item_code: string; item_name: string; qty: number }[]>(() => (sp.get('item') ? [{ key: key(), item_code: sp.get('item')!, item_name: '', qty: Number(sp.get('qty')) || 1 }] : []))
  useEffect(() => ws.setDirty(lines.length > 0), [lines.length]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="mx-auto flex max-w-[1000px] flex-col gap-4 p-6">
      <header>
        <p className="m-0 text-xs font-medium tracking-wide text-muted-foreground uppercase">Purchase requirement (ERPNext Material Request)</p>
        <h1 className="m-0 text-xl font-semibold">New requirement</h1>
        <p className="m-0 text-[13px] text-muted-foreground">Records what must be bought. It is saved as a draft; submit it on the next screen, then create a purchase order from it. Nothing is ordered automatically.</p>
      </header>
      <section className="flex flex-col gap-3 rounded-xl border border-border bg-background p-4">
        <Field label="Needed by" className="max-w-56"><input type="date" className={input} value={due} min={localDay(new Date())} onChange={(e) => setDue(e.target.value)} /></Field>
        <Picker label="Add item" placeholder="Add item: code, name or brand…" search={(t, s) => searchPurchaseItems(client, t, s)} render={(p) => <span><span className="font-medium">{p.item_code}</span> <span className="text-muted-foreground">{p.item_name}</span></span>} onPick={(p) => setLines((l) => [...l, { key: key(), item_code: p.item_code, item_name: p.item_name, qty: 1 }])} />
        {lines.map((l) => (
          <div key={l.key} className="flex items-center gap-3 text-[13px]">
            <span className="min-w-0 flex-1 truncate"><strong>{l.item_code}</strong> <span className="text-muted-foreground">{l.item_name}</span></span>
            <input type="number" min={0} step="any" aria-label={`Quantity for ${l.item_code}`} className={cn(input, 'w-24 text-right')} value={l.qty} onChange={(e) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, qty: Number(e.target.value) } : x)))} />
            <Button variant="ghost" size="icon" aria-label={`Remove ${l.item_code}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><Trash2 /></Button>
          </div>
        ))}
        <AlreadyRequested codes={lines.map((l) => l.item_code)} />
        {(() => {
          const save = (allowDuplicate: boolean) => run('save', async () => { const mr = await createRequirement(client, { schedule_date: due, items: lines.map(({ item_code, qty: q }) => ({ item_code, qty: q })), allowDuplicate }); ws.setDirty(false); ws.navigate(recordPath('Material Request', mr)) })
          return (
            <>
              <div><Button disabled={!due || !lines.length || !!busy} onClick={() => save(false)}>{busy ? <Loader2 className="animate-spin" /> : <Save />} Save draft requirement</Button></div>
              <Messages error={error} />
              <CreateAnyway refused={refused} busy={!!busy} onClick={() => save(true)} />
            </>
          )
        })()}
      </section>
    </div>
  )
}

// ------------------------------------------------------------------ supplier create / edit, contacts and addresses

const GST_CATEGORIES = ['Registered Regular', 'Registered Composition', 'Unregistered', 'SEZ', 'Overseas', 'UIN Holders']

export function SupplierForm() {
  const params = useParams()
  const name = decodeURIComponent(params['name'] ?? 'new')
  const isNew = name === 'new'
  const { client } = useAuth()
  const ws = useWorkspace()
  const { busy, error, run, refused } = useRunner()
  const [f, setF] = useState({ supplier_name: '', gst_category: 'Registered Regular', gstin: '', pan: '', modified: '' })
  const [dupes, setDupes] = useState(0)
  const [anyway, setAnyway] = useState(false)
  const [existing] = useAsync(async (s) => (isNew ? null : client.get<Record<string, unknown>>('Supplier', name, s)), [client, name])
  useEffect(() => {
    if (existing.status === 'ok' && existing.data) {
      const d = existing.data
      setF({ supplier_name: String(d['supplier_name'] ?? ''), gst_category: String(d['gst_category'] ?? 'Unregistered'), gstin: String(d['gstin'] ?? ''), pan: String(d['pan'] ?? ''), modified: String(d['modified'] ?? '') })
    }
  }, [existing])
  const set = (patch: Partial<typeof f>) => (setF((x) => ({ ...x, ...patch })), ws.setDirty(true))
  return (
    <div className="mx-auto flex max-w-[800px] flex-col gap-4 p-6">
      <header>
        <p className="m-0 text-xs font-medium tracking-wide text-muted-foreground uppercase">Supplier</p>
        <h1 className="m-0 text-xl font-semibold">{isNew ? 'New supplier' : `Edit ${name}`}</h1>
        <p className="m-0 text-[13px] text-muted-foreground">India Compliance validates the GSTIN (format, check digit and state) when you save. In ERPNext, creating and editing suppliers needs the Purchase Master Manager role.</p>
      </header>
      <section className="grid gap-3 rounded-xl border border-border bg-background p-4 md:grid-cols-2">
        <Field label="Supplier name" className="md:col-span-2"><input className={input} value={f.supplier_name} onChange={(e) => set({ supplier_name: e.target.value })} /></Field>
        <Field label="GST category"><select className={input} value={f.gst_category} onChange={(e) => set({ gst_category: e.target.value })}>{GST_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="GSTIN"><input className={input} value={f.gstin} onChange={(e) => set({ gstin: e.target.value.toUpperCase() })} placeholder={f.gst_category === 'Unregistered' ? 'not registered' : '15 characters'} /></Field>
        <Field label="PAN"><input className={input} value={f.pan} onChange={(e) => set({ pan: e.target.value.toUpperCase() })} /></Field>
        {isNew && <div className="md:col-span-2"><DuplicateCheck doctype="Supplier" hints={{ name: f.supplier_name, gstin: f.gstin }} onHits={(h) => (setDupes(h.length), setAnyway(false))} /></div>}
        {isNew && dupes > 0 && <label className="flex items-center gap-2 text-[13px] md:col-span-2"><input type="checkbox" checked={anyway} onChange={(e) => setAnyway(e.target.checked)} /> I checked these: this is a different supplier</label>}
        <div className="flex items-end"><Button disabled={!f.supplier_name.trim() || !!busy || (isNew && dupes > 0 && !anyway)} onClick={() => run('save', async () => { const saved = await saveSupplier(client, { ...(isNew ? {} : { name }), ...f }); ws.setDirty(false); ws.navigate(recordPath('Supplier', saved)) })}>{busy ? <Loader2 className="animate-spin" /> : <Save />} Save supplier</Button></div>
        <div className="md:col-span-2"><Messages error={error} /></div>
        <CreateAnyway refused={refused} busy={!!busy} onClick={() => run('save', async () => { const saved = await saveSupplier(client, { ...f, allowDuplicate: true }); ws.setDirty(false); ws.navigate(recordPath('Supplier', saved)) })} />
      </section>
    </div>
  )
}

/** Contacts and addresses on the supplier record, with adding (ERPNext decides whether the role may). */
export function SupplierPanels({ supplier }: { supplier: string }) {
  const { client } = useAuth()
  const ws = useWorkspace()
  const [p, reload] = useAsync((s) => contactsAndAddresses(client, supplier, s, 'Supplier'), [client, supplier])
  const { busy, error, notice, setNotice, run } = useRunner()
  const [adding, setAdding] = useState<'' | 'contact' | 'address'>('')
  const [c, setC] = useState({ first_name: '', email: '', phone: '' })
  const [a, setA] = useState({ address_line1: '', city: '', state: '', pincode: '', gstin: '' })
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border bg-background p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 text-[13px] font-semibold">Contacts and addresses</h3>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => ws.openTab(`${recordPath('Purchase Order', 'new')}?supplier=${encodeURIComponent(supplier)}`)}><FilePlus2 /> New purchase order</Button>
          <Button size="sm" variant="outline" onClick={() => ws.openTab(`/suppliers/${encodeURIComponent(supplier)}/edit`)}>Edit supplier</Button>
          <Button size="sm" variant="outline" onClick={() => setAdding(adding === 'contact' ? '' : 'contact')}><Plus /> Contact</Button>
          <Button size="sm" variant="outline" onClick={() => setAdding(adding === 'address' ? '' : 'address')}><Plus /> Address</Button>
        </div>
      </div>
      {p.status === 'ok' && (
        <div className="grid gap-3 md:grid-cols-2 text-[13px]">
          <div><div className="text-xs text-muted-foreground">Contacts</div>{p.data.contacts.length ? p.data.contacts.map((x) => <div key={x.name}>{x.label}</div>) : <div className="text-muted-foreground">None</div>}</div>
          <div><div className="text-xs text-muted-foreground">Addresses</div>{p.data.addresses.length ? p.data.addresses.map((x) => <div key={x.name}>{x.label}</div>) : <div className="text-muted-foreground">None</div>}</div>
        </div>
      )}
      {adding === 'contact' && (
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Name"><input className={input} value={c.first_name} onChange={(e) => setC({ ...c, first_name: e.target.value })} /></Field>
          <Field label="Email"><input className={input} value={c.email} onChange={(e) => setC({ ...c, email: e.target.value })} /></Field>
          <Field label="Phone"><input className={input} value={c.phone} onChange={(e) => setC({ ...c, phone: e.target.value })} /></Field>
          <Button disabled={!c.first_name || !!busy} onClick={() => run('c', async () => { await addPartyContact(client, 'Supplier', supplier, c); setAdding(''); setNotice('Contact added.'); reload() })}>Add contact</Button>
        </div>
      )}
      {adding === 'address' && (
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Address line"><input className={input} value={a.address_line1} onChange={(e) => setA({ ...a, address_line1: e.target.value })} /></Field>
          <Field label="City"><input className={input} value={a.city} onChange={(e) => setA({ ...a, city: e.target.value })} /></Field>
          <Field label="State"><input className={input} value={a.state} onChange={(e) => setA({ ...a, state: e.target.value })} /></Field>
          <Field label="PIN"><input className={input} value={a.pincode} onChange={(e) => setA({ ...a, pincode: e.target.value })} /></Field>
          <Field label="GSTIN (optional)"><input className={input} value={a.gstin} onChange={(e) => setA({ ...a, gstin: e.target.value.toUpperCase() })} /></Field>
          <Button disabled={!a.address_line1 || !a.city || !a.state || !!busy} onClick={() => run('a', async () => { await addPartyAddress(client, 'Supplier', supplier, a); setAdding(''); setNotice('Address added.'); reload() })}>Add address</Button>
        </div>
      )}
      <Messages error={error} notice={notice} />
    </section>
  )
}

/** On a submitted requirement: choose the supplier and let ERPNext map it into a draft purchase order. */
export function RequirementOrderPanel({ requirement }: { requirement: string }) {
  const { client } = useAuth()
  const ws = useWorkspace()
  const { busy, error, run } = useRunner()
  const [supplier, setSupplier] = useState<{ name: string; label: string }>()
  const [due, setDue] = useState('')
  return (
    <section className="flex flex-wrap items-end gap-3 rounded-xl border border-primary/30 bg-brand-soft p-4">
      <Field label="Order from supplier" className="w-80">
        {supplier ? <div className="flex items-center gap-2"><span className={cn(input, 'flex items-center truncate')}>{supplier.label}</span><Button variant="ghost" size="sm" onClick={() => setSupplier(undefined)}>Change</Button></div>
          : <Picker label="Find supplier" placeholder="Search supplier…" search={(t, s) => searchSuppliers(client, t, s)} render={(p) => <span className="font-medium">{p.label}</span>} onPick={setSupplier} />}
      </Field>
      <Field label="Expected delivery (optional)"><input type="date" className={input} value={due} onChange={(e) => setDue(e.target.value)} /></Field>
      <Button disabled={!supplier || !!busy} onClick={() => run('po', async () => ws.openTab(recordPath('Purchase Order', await purchaseOrderFromRequirement(client, requirement, supplier!.name, due || undefined))))}>{busy ? <Loader2 className="animate-spin" /> : <FilePlus2 />} Create draft purchase order</Button>
      <p className="m-0 w-full text-[11px] text-muted-foreground">ERPNext copies the items still to order into a draft linked to this requirement. Review the prices and GST template, then save and submit it.</p>
      <div className="w-full"><Messages error={error} /></div>
    </section>
  )
}
