import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { Ban, CheckCircle2, Copy, FilePlus2, Loader2, Plus, Save, Search, Send, Trash2 } from 'lucide-react'
import { isApiError } from '@monika/api-client'
import {
  amendQuotation, availabilityFor, cancelQuotation, contactsAndAddresses, getQuotation, linkedRecords, localDay, makeSalesOrder, saveQuotation,
  searchCustomers, searchProducts, submitQuotation, validateDraft, type Availability, type LinkGroup, type PartyOption, type ProductHit, type QuotationDoc, type QuotationLine,
} from '@monika/domain'
import { useAuth } from '@/auth'
import { Button } from '@/components/ui/button'
import { date, money, qty } from '@/format'
import { useDebounced } from '@/hooks'
import { cn } from '@/lib/utils'
import { Badge } from '@/ui'
import { RecordLink, recordPath, useWorkspace } from '@/workspace'
import { Interactions } from './Interactions'
import { PresenceBar, RecentChanges } from '@/components/Collab'

interface Line extends QuotationLine {
  key: string
  item_name: string
  uom_label: string
}

interface Form {
  party_name: string
  party_label: string
  contact_person: string
  customer_address: string
  transaction_date: string
  valid_till: string
  lines: Line[]
}

let k = 0
const key = () => `l${k++}`

const fromDoc = (d: QuotationDoc): Form => ({
  party_name: d.party_name,
  party_label: d.customer_name || d.party_name,
  contact_person: d.contact_person,
  customer_address: d.customer_address,
  transaction_date: d.transaction_date,
  valid_till: d.valid_till,
  lines: d.items.map((i) => ({ key: key(), item_code: i.item_code, item_name: i.item_name, qty: i.qty, rate: i.rate, discount_percentage: i.discount_percentage || undefined, uom: i.uom, uom_label: i.uom })),
})

const toDraft = (f: Form, name?: string, modified?: string) => ({
  ...(name ? { name } : {}),
  ...(modified ? { modified } : {}),
  party_name: f.party_name,
  contact_person: f.contact_person,
  customer_address: f.customer_address,
  transaction_date: f.transaction_date,
  valid_till: f.valid_till,
  items: f.lines.map(({ item_code, qty: q, rate, discount_percentage, uom }) => ({ item_code, qty: q, rate, discount_percentage, uom })),
})

export function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn('flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground', className)}>
      {label}
      {children}
    </label>
  )
}

export const input = 'h-9 w-full rounded-md border border-border bg-background px-2.5 text-[13px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:bg-muted disabled:text-muted-foreground'

export function Picker<T>({ placeholder, search, render, onPick, disabled, label }: { placeholder: string; search: (term: string, s: AbortSignal) => Promise<T[]>; render: (t: T) => ReactNode; onPick: (t: T) => void; disabled?: boolean; label: string }) {
  const [text, setText] = useState('')
  const term = useDebounced(text.trim(), 200)
  const [hits, setHits] = useState<T[]>([])
  const [open, setOpen] = useState(false)
  const [cursor, setCursor] = useState(0)
  useEffect(() => {
    if (term.length < 1) return setHits([])
    const ctl = new AbortController()
    search(term, ctl.signal).then((h) => !ctl.signal.aborted && (setHits(h), setCursor(0)), () => !ctl.signal.aborted && setHits([]))
    return () => ctl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term])
  const pick = (t: T) => {
    onPick(t)
    setText('')
    setOpen(false)
  }
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
      <input
        className={cn(input, 'pl-8')}
        placeholder={placeholder}
        aria-label={label}
        value={text}
        disabled={disabled}
        onChange={(e) => (setText(e.target.value), setOpen(true))}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setCursor((c) => Math.min(c + 1, hits.length - 1))
          else if (e.key === 'ArrowUp') setCursor((c) => Math.max(c - 1, 0))
          else if (e.key === 'Enter' && hits[cursor]) pick(hits[cursor]!)
          else if (e.key === 'Escape') setOpen(false)
          else return
          e.preventDefault()
        }}
      />
      {open && hits.length > 0 && (
        <ul role="listbox" aria-label={label} className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-lg">
          {hits.map((h, i) => (
            <li key={i} role="option" aria-selected={i === cursor} onMouseDown={(e) => (e.preventDefault(), pick(h))} onMouseEnter={() => setCursor(i)} className={cn('cursor-pointer rounded-md px-2.5 py-1.5 text-[13px]', i === cursor && 'bg-accent')}>
              {render(h)}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function AvailabilityCell({ a, needed }: { a: Availability | undefined | null; needed: number }) {
  if (a === null) return <span className="text-xs text-muted-foreground">No access</span>
  if (!a) return <span className="text-xs text-muted-foreground">…</span>
  const short = needed > a.available
  return (
    <span className="flex flex-col text-xs leading-tight" title={a.warehouses.map((w) => `${w.warehouse}: ${qty(w.actual)} in stock, ${qty(w.reserved)} reserved`).join('\n')}>
      <span className={cn('font-semibold tabular-nums', short ? 'text-danger' : 'text-success')}>{qty(a.available)} available</span>
      <span className="text-muted-foreground tabular-nums">{qty(a.actual)} in stock · {qty(a.reserved)} reserved</span>
    </span>
  )
}

export function QuotationWorkspace() {
  const params = useParams()
  const [sp] = useSearchParams()
  const routeName = decodeURIComponent(params['name'] ?? 'new')
  const isNew = routeName === 'new'
  const { client, state } = useAuth()
  const ws = useWorkspace()
  const user = state.status === 'signed-in' ? state.user.email : ''

  const [doc, setDoc] = useState<QuotationDoc | null>(null)
  const [form, setForm] = useState<Form>({ party_name: sp.get('customer') ?? '', party_label: sp.get('customer') ?? '', contact_person: '', customer_address: '', transaction_date: localDay(new Date()), valid_till: '', lines: [] })
  const [loading, setLoading] = useState(!isNew)
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const [dirty, setDirtyState] = useState(false)
  const [party, setParty] = useState<{ contacts: PartyOption[]; addresses: PartyOption[] }>({ contacts: [], addresses: [] })
  const [stock, setStock] = useState<Record<string, Availability> | null | undefined>(undefined)
  const [links, setLinks] = useState<LinkGroup[]>([])
  const [order, setOrder] = useState({ open: false, delivery: '', po: '' })

  const setDirty = (d: boolean) => {
    setDirtyState(d)
    ws.setDirty(d)
  }
  const edit = (f: (x: Form) => Form) => {
    setForm(f)
    setDirty(true)
    setNotice(undefined)
  }

  // load an existing quotation
  const reload = async (name: string) => {
    setLoading(true)
    setError(undefined)
    try {
      const d = await getQuotation(client, name)
      setDoc(d)
      setForm(fromDoc(d))
      setDirty(false)
      const raw = await client.get<Record<string, unknown>>('Quotation', name)
      setLinks(await linkedRecords(client, 'Quotation', raw))
    } catch (e) {
      setError(isApiError(e) ? e.message : 'Could not load the quotation.')
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    if (!isNew) void reload(routeName)
    return () => ws.setDirty(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeName])

  // contacts and addresses of the chosen customer
  useEffect(() => {
    if (!form.party_name) return
    const ctl = new AbortController()
    contactsAndAddresses(client, form.party_name, ctl.signal).then((p) => !ctl.signal.aborted && setParty(p), () => undefined)
    return () => ctl.abort()
  }, [client, form.party_name])

  // availability of the products on the quotation (display only, nothing is reserved)
  const codes = useMemo(() => [...new Set(form.lines.map((l) => l.item_code))].sort().join('|'), [form.lines])
  useEffect(() => {
    if (!codes) return setStock({})
    const ctl = new AbortController()
    availabilityFor(client, codes.split('|'), ctl.signal).then((s) => !ctl.signal.aborted && setStock(s), (e) => !ctl.signal.aborted && setStock(isApiError(e) && e.code === 'forbidden' ? null : {}))
    return () => ctl.abort()
  }, [client, codes])

  const editable = isNew || doc?.docstatus === 0
  const problems = validateDraft(toDraft(form))

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label)
    setError(undefined)
    setNotice(undefined)
    try {
      await fn()
    } catch (e) {
      setError(isApiError(e) ? e.message : 'Something went wrong. Nothing was changed.')
    } finally {
      setBusy(undefined)
    }
  }

  const save = () =>
    run('save', async () => {
      const saved = await saveQuotation(client, toDraft(form, doc?.name, doc?.modified))
      setDoc(saved)
      setForm(fromDoc(saved))
      setDirty(false)
      setNotice('Draft saved. Prices, GST and totals below are calculated by ERPNext.')
      if (isNew) ws.navigate(recordPath('Quotation', saved.name))
    })

  const submit = () =>
    doc &&
    window.confirm(`Submit ${doc.name} for ${doc.customer_name || doc.party_name}? A submitted quotation is final: changes then need cancel and amend.`) &&
    run('submit', async () => {
      await submitQuotation(client, doc.name)
      await reload(doc.name)
      setNotice('Quotation submitted. It now appears as open on the dashboards.')
    })

  const cancel = () =>
    doc &&
    window.confirm(`Cancel ${doc.name}? It stays on record as cancelled. You can then create an amended copy.`) &&
    run('cancel', async () => {
      await cancelQuotation(client, doc.name)
      await reload(doc.name)
      setNotice('Quotation cancelled. Use "Amend" to create the revised version.')
    })

  const amend = () =>
    doc &&
    run('amend', async () => {
      const a = await amendQuotation(client, doc.name)
      ws.openTab(recordPath('Quotation', a.name))
    })

  const createOrder = () =>
    doc &&
    run('order', async () => {
      const so = await makeSalesOrder(client, doc.name, order.delivery, order.po || undefined)
      setOrder({ open: false, delivery: '', po: '' })
      ws.openTab(recordPath('Sales Order', so))
    })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === 's' && editable && dirty && problems.length === 0 && !busy) {
        e.preventDefault()
        void save()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (loading) return <div className="flex items-center gap-2 p-8 text-[13px] text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Loading quotation…</div>
  if (!isNew && !doc) return <div className="p-8"><p className="rounded-lg border border-danger/30 bg-danger-soft p-4 text-[13px] text-danger">{error ?? 'Quotation not found.'}</p></div>

  const status = isNew ? 'New' : doc!.docstatus === 0 ? 'Draft' : doc!.docstatus === 2 ? 'Cancelled' : doc!.status
  const ordered = links.find((g) => g.doctype === 'Sales Order')
  const hasOrder = ordered?.rows.ok && ordered.rows.value.length > 0

  return (
    <div className="mx-auto flex max-w-[1500px] flex-col gap-4 p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="m-0 text-xs font-medium tracking-wide text-muted-foreground uppercase">Quotation</p>
          <h1 className="m-0 text-xl font-semibold text-foreground">{isNew ? 'New quotation' : doc!.name}</h1>
          <p className="m-0 text-[13px] text-muted-foreground">
            {form.party_label || 'No customer chosen yet'}
            {doc?.amended_from && <> · revision of <RecordLink to={recordPath('Quotation', doc.amended_from)}>{doc.amended_from}</RecordLink></>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={status === 'Cancelled' || status === 'Lost' ? 'danger' : status === 'Draft' || status === 'New' ? 'warning' : status === 'Ordered' ? 'success' : 'info'}>{status}</Badge>
          {dirty && <span className="text-xs text-warning">Unsaved changes</span>}
          {editable && (
            <Button data-guide-save="" variant="outline" onClick={save} disabled={!dirty || problems.length > 0 || !!busy} title="Ctrl+S">
              {busy === 'save' ? <Loader2 className="animate-spin" /> : <Save />} Save draft
            </Button>
          )}
          {doc?.docstatus === 0 && (
            <Button onClick={submit} disabled={dirty || !!busy} title={dirty ? 'Save the draft first' : undefined}>
              {busy === 'submit' ? <Loader2 className="animate-spin" /> : <Send />} Submit
            </Button>
          )}
          {doc?.docstatus === 1 && doc.status !== 'Ordered' && !hasOrder && (
            <Button onClick={() => setOrder((o) => ({ ...o, open: !o.open }))} disabled={!!busy}><FilePlus2 /> Create sales order</Button>
          )}
          {doc?.docstatus === 1 && !hasOrder && (
            <Button variant="outline" onClick={cancel} disabled={!!busy}>{busy === 'cancel' ? <Loader2 className="animate-spin" /> : <Ban />} Cancel</Button>
          )}
          {doc?.docstatus === 2 && (
            <Button onClick={amend} disabled={!!busy}>{busy === 'amend' ? <Loader2 className="animate-spin" /> : <Copy />} Amend</Button>
          )}
        </div>
      </header>

      {doc && <PresenceBar doctype="Quotation" name={doc.name} editing={dirty} opened={doc.modified} onReload={() => (!dirty || window.confirm('Reload and lose your unsaved changes?')) && void reload(doc.name)} />}
      {error && <p role="alert" className="m-0 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p>}
      {notice && <p role="status" className="m-0 flex items-center gap-2 rounded-lg border border-success/30 bg-success-soft px-3 py-2 text-[13px] text-success"><CheckCircle2 className="size-4" /> {notice}</p>}

      {order.open && (
        <section className="flex flex-wrap items-end gap-3 rounded-xl border border-primary/30 bg-brand-soft p-4">
          <Field label="Promised delivery date"><input type="date" className={input} value={order.delivery} min={localDay(new Date())} onChange={(e) => setOrder((o) => ({ ...o, delivery: e.target.value }))} /></Field>
          <Field label="Customer purchase order (optional)"><input className={input} value={order.po} onChange={(e) => setOrder((o) => ({ ...o, po: e.target.value }))} /></Field>
          <Button onClick={createOrder} disabled={!order.delivery || !!busy}>{busy === 'order' ? <Loader2 className="animate-spin" /> : <FilePlus2 />} Create draft sales order</Button>
          <p className="m-0 w-full text-xs text-muted-foreground">ERPNext creates the order from this quotation (same items and prices) as a draft linked to it. Stock is reserved only when the order is submitted under ERPNext's rules.</p>
        </section>
      )}

      <section className="grid gap-3 rounded-xl border border-border bg-background p-4 md:grid-cols-2 xl:grid-cols-5">
        <Field label="Customer" className="xl:col-span-2">
          {editable ? (
            form.party_name ? (
              <div className="flex items-center gap-2">
                <span className={cn(input, 'flex items-center truncate')}>{form.party_label}</span>
                <Button variant="ghost" size="sm" onClick={() => edit((f) => ({ ...f, party_name: '', party_label: '', contact_person: '', customer_address: '' }))}>Change</Button>
              </div>
            ) : (
              <Picker label="Find customer" placeholder="Search customers…" search={(t, s) => searchCustomers(client, t, s)} render={(p) => <><span className="font-medium">{p.label}</span> <span className="text-muted-foreground">{p.name !== p.label ? p.name : ''}</span></>} onPick={(p) => edit((f) => ({ ...f, party_name: p.name, party_label: p.label }))} />
            )
          ) : (
            <span className={cn(input, 'flex items-center')}><RecordLink to={`/customers/${encodeURIComponent(form.party_name)}`}>{form.party_label}</RecordLink></span>
          )}
        </Field>
        <Field label="Contact">
          <select className={input} disabled={!editable || !form.party_name} value={form.contact_person} onChange={(e) => edit((f) => ({ ...f, contact_person: e.target.value }))}>
            <option value="">—</option>
            {party.contacts.map((c) => <option key={c.name} value={c.name}>{c.label}</option>)}
          </select>
        </Field>
        <Field label="Billing address">
          <select className={input} disabled={!editable || !form.party_name} value={form.customer_address} onChange={(e) => edit((f) => ({ ...f, customer_address: e.target.value }))}>
            <option value="">Customer default</option>
            {party.addresses.map((c) => <option key={c.name} value={c.name}>{c.label}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date"><input type="date" className={input} disabled={!editable} value={form.transaction_date} onChange={(e) => edit((f) => ({ ...f, transaction_date: e.target.value }))} /></Field>
          <Field label="Valid till"><input type="date" className={input} disabled={!editable} value={form.valid_till} onChange={(e) => edit((f) => ({ ...f, valid_till: e.target.value }))} /></Field>
        </div>
      </section>

      <div className="grid gap-4 xl:grid-cols-12">
        <section className="overflow-hidden rounded-xl border border-border bg-background xl:col-span-9">
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
            <h2 className="m-0 text-[14px] font-semibold">Products</h2>
            {editable && (
              <div className="w-96 max-w-full">
                <Picker<ProductHit>
                  label="Add product"
                  placeholder="Add product: search code, name or brand…"
                  search={(t, s) => searchProducts(client, t, s)}
                  render={(p) => <div className="flex justify-between gap-3"><span><span className="font-medium">{p.item_code}</span> <span className="text-muted-foreground">{p.item_name}</span></span>{p.has_serial_no && <span className="text-[11px] text-muted-foreground">serial</span>}</div>}
                  onPick={(p) => edit((f) => ({ ...f, lines: [...f.lines, { key: key(), item_code: p.item_code, item_name: p.item_name, qty: 1, uom: p.stock_uom, uom_label: p.stock_uom }] }))}
                />
              </div>
            )}
          </div>
          {form.lines.length === 0 ? (
            <p className="m-0 p-6 text-center text-[13px] text-muted-foreground">{editable ? 'Add the first product with the search box above.' : 'No products.'}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="bg-muted text-left text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                    <th className="static bg-transparent px-3 py-2">Product</th>
                    <th className="static bg-transparent px-3 py-2 text-right">Qty</th>
                    <th className="static bg-transparent px-3 py-2">Unit</th>
                    <th className="static bg-transparent px-3 py-2 text-right">Rate</th>
                    <th className="static bg-transparent px-3 py-2 text-right">Disc. %</th>
                    <th className="static bg-transparent px-3 py-2 text-right">Amount</th>
                    <th className="static bg-transparent px-3 py-2">Availability</th>
                    {editable && <th className="static bg-transparent px-3 py-2" />}
                  </tr>
                </thead>
                <tbody>
                  {form.lines.map((l, i) => {
                    const server = !dirty ? doc?.items[i] : undefined
                    const set = (patch: Partial<Line>) => edit((f) => ({ ...f, lines: f.lines.map((x) => (x.key === l.key ? { ...x, ...patch } : x)) }))
                    return (
                      <tr key={l.key} className="border-t border-border align-top">
                        <td className="max-w-72 px-3 py-2"><RecordLink to={recordPath('Item', l.item_code)} className="font-medium">{l.item_code}</RecordLink><div className="truncate text-xs text-muted-foreground">{l.item_name}</div></td>
                        <td className="px-3 py-2 text-right">{editable ? <input type="number" min={0} step="any" aria-label={`Quantity for ${l.item_code}`} className={cn(input, 'w-20 text-right')} value={l.qty} onChange={(e) => set({ qty: Number(e.target.value) })} /> : qty(l.qty)}</td>
                        <td className="px-3 py-2 text-muted-foreground">{l.uom_label}</td>
                        <td className="px-3 py-2 text-right">{editable ? <input type="number" min={0} step="any" aria-label={`Rate for ${l.item_code}`} placeholder="price list" className={cn(input, 'w-28 text-right')} value={l.rate ?? ''} onChange={(e) => set({ rate: e.target.value === '' ? undefined : Number(e.target.value) })} /> : money(l.rate)}</td>
                        <td className="px-3 py-2 text-right">{editable ? <input type="number" min={0} max={100} step="any" aria-label={`Discount for ${l.item_code}`} className={cn(input, 'w-20 text-right')} value={l.discount_percentage ?? ''} onChange={(e) => set({ discount_percentage: e.target.value === '' ? undefined : Number(e.target.value) })} /> : (l.discount_percentage ?? 0) + '%'}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{server ? money(server.amount) : <span className="text-xs text-muted-foreground">on save</span>}</td>
                        <td className="px-3 py-2"><AvailabilityCell a={stock === null ? null : stock?.[l.item_code]} needed={l.qty} /></td>
                        {editable && <td className="px-2 py-2"><Button variant="ghost" size="icon" aria-label={`Remove ${l.item_code}`} onClick={() => edit((f) => ({ ...f, lines: f.lines.filter((x) => x.key !== l.key) }))}><Trash2 /></Button></td>}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          {editable && problems.length > 0 && form.lines.length > 0 && <p className="m-0 border-t border-border px-4 py-2 text-xs text-warning">{problems.join(' ')}</p>}
          <p className="m-0 border-t border-border px-4 py-2 text-[11px] text-muted-foreground">Availability = in stock minus reserved for submitted orders, across warehouses (hover for detail). It is a guide, not a reservation.</p>
        </section>

        <aside className="flex flex-col gap-4 xl:col-span-3">
          <section className="rounded-xl border border-border bg-background p-4">
            <h2 className="m-0 mb-3 text-[14px] font-semibold">Totals</h2>
            {!doc || dirty ? (
              <p className="m-0 text-[13px] text-muted-foreground">{isNew ? 'Save the draft to let ERPNext calculate prices, GST and totals.' : 'You have unsaved changes. Save to recalculate in ERPNext.'}</p>
            ) : (
              <dl className="m-0 flex flex-col gap-1.5 text-[13px]">
                <div className="flex justify-between"><dt className="text-muted-foreground">Net total</dt><dd className="m-0 tabular-nums">{money(doc.net_total)}</dd></div>
                {doc.taxes.map((t, i) => <div key={i} className="flex justify-between"><dt className="text-muted-foreground">{t.description} ({t.rate}%)</dt><dd className="m-0 tabular-nums">{money(t.tax_amount)}</dd></div>)}
                {doc.taxes.length === 0 && <div className="text-xs text-muted-foreground">No tax template applied.</div>}
                <div className="mt-1 flex justify-between border-t border-border pt-2 text-[15px] font-semibold"><dt>Grand total</dt><dd className="m-0 tabular-nums">{money(doc.grand_total)}</dd></div>
                {doc.taxes_and_charges && <div className="text-[11px] text-muted-foreground">Tax template: {doc.taxes_and_charges} (chosen by ERPNext for the place of supply)</div>}
              </dl>
            )}
          </section>
          {links.map((g) => (
            <section key={g.label} className="rounded-xl border border-border bg-background p-4">
              <h2 className="m-0 mb-2 text-[13px] font-semibold">{g.label}</h2>
              {g.rows.ok ? (g.rows.value.length ? g.rows.value.map((r) => <div key={r.name} className="flex justify-between gap-2 text-[13px]"><RecordLink to={recordPath(r.doctype, r.name)}>{r.name}</RecordLink><Badge>{r.status}</Badge></div>) : <p className="m-0 text-[13px] text-muted-foreground">None yet.</p>) : <p className="m-0 text-[13px] text-muted-foreground">Not available for your role.</p>}
            </section>
          ))}
          {doc && <Interactions doctype="Quotation" name={doc.name} user={user} />}
          {doc && <RecentChanges doctype="Quotation" name={doc.name} version={doc.modified} />}
          {doc && <p className="m-0 text-[11px] text-muted-foreground">Created {date(doc.transaction_date)} · last saved {doc.modified.slice(0, 16)}</p>}
        </aside>
      </div>
      {editable && <p className="m-0 text-[11px] text-muted-foreground"><Plus className="inline size-3" /> Leave the rate empty to use the price list. Submitting needs the "submit" permission for quotations in ERPNext.</p>}
    </div>
  )
}
