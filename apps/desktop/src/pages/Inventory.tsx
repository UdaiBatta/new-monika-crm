import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CheckCircle2, ChevronRight, Loader2, PackageCheck, RefreshCw, ScanBarcode, Send, Truck } from 'lucide-react'
import { isApiError } from '@monika/api-client'
import {
  createStockDraft, findSerial, inrCompact, loadInventoryOverview, localDay, openLines, serialHistory, serialsInStock, submitStockDocument, validateEntries,
  type LineEntry, type Metric, type StockLine,
} from '@monika/domain'
import { useAuth } from '@/auth'
import { Button } from '@/components/ui/button'
import { date, qty } from '@/format'
import { useAsync } from '@/hooks'
import { cn } from '@/lib/utils'
import { Badge, ErrorPanel, describeError } from '@/ui'
import { RecordLink, recordPath, useWorkspace } from '@/workspace'

export function Card({ title, note, to, children, className }: { title: string; note?: string; to?: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn('flex min-w-0 flex-col rounded-xl border border-border bg-background p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)]', className)}>
      <header className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h2 data-guide-card={title} className="m-0 text-[14px] font-semibold text-foreground">{title}</h2>
          {note && <p className="m-0 mt-0.5 text-xs text-muted-foreground">{note}</p>}
        </div>
        {to && <Link to={to} className="flex shrink-0 items-center gap-0.5 text-xs font-medium no-underline hover:underline">View all <ChevronRight className="size-3.5" /></Link>}
      </header>
      {children}
    </section>
  )
}

export function Show<T>({ m, children }: { m: Metric<T>; children: (v: T) => ReactNode }) {
  if (m.ok) return <>{children(m.value)}</>
  return <p className="m-0 text-[13px] text-muted-foreground">{describeError(m.error).title}{m.error.code === 'forbidden' ? ': not available for your role.' : '.'}</p>
}
export const Empty = ({ children }: { children: ReactNode }) => <p className="m-0 rounded-lg bg-muted px-3 py-4 text-center text-[13px] text-muted-foreground">{children}</p>

export function InventoryOverview() {
  const { client } = useAuth()
  const ws = useWorkspace()
  const [r, reload] = useAsync((s) => loadInventoryOverview(client, s), [client])
  const today = localDay(new Date())
  return (
    <div className="mx-auto max-w-[1500px] px-6 pt-5 pb-8">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="m-0 text-[22px] font-semibold tracking-tight text-foreground">Inventory overview</h1>
          <p className="m-0 mt-0.5 text-[13px] text-muted-foreground">Stock, receiving and dispatch across all warehouses · live from ERPNext</p>
        </div>
        <Button data-guide-refresh="" variant="outline" size="sm" onClick={reload}><RefreshCw /> Refresh</Button>
      </header>
      {r.status === 'loading' && <div className="grid animate-pulse gap-4 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-24 rounded-xl bg-muted" />)}</div>}
      {r.status === 'error' && <ErrorPanel error={r.error} onRetry={reload} />}
      {r.status === 'ok' && (() => {
        const d = r.data
        const tiles: { label: string; value: string; sub?: string; to: string; tone?: string }[] = [
          { label: 'Items in stock', value: d.stock.ok ? String(d.stock.value.items) : '—', sub: d.stock.ok ? `${qty(d.stock.value.units)} units` : '', to: '/products' },
          { label: 'Stock value', value: d.stock.ok ? inrCompact(d.stock.value.value) : '—', to: '/products' },
          { label: 'Items short', value: d.stock.ok ? String(d.stock.value.short.length) : '—', sub: 'reserved beyond available', to: '/products', tone: d.stock.ok && d.stock.value.short.length ? 'text-danger' : '' },
          { label: 'Orders to receive', value: d.toReceive.ok ? String(d.toReceive.value.length) : '—', to: '/purchase-orders?view=open' },
          { label: 'Ready to ship', value: d.toDispatch.ok ? String(d.toDispatch.value.filter((x) => x.ready).length) : '—', sub: d.toDispatch.ok ? `of ${d.toDispatch.value.length} open orders · ${d.toDispatch.value.filter((x) => x.due && x.due < today).length} late` : '', to: '/orders?view=open' },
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
              <Card title="To receive from suppliers" note="Confirmed purchase orders not fully received, earliest expected first" to="/purchase-orders?view=open">
                <Show m={d.toReceive}>{(rows) => rows.length === 0 ? <Empty>Nothing waiting to be received.</Empty> : (
                  <ul className="m-0 flex list-none flex-col p-0">{rows.map((x) => (
                    <li key={x.name} className="flex items-center justify-between gap-3 border-b border-border py-2 text-[13px] last:border-0">
                      <span className="min-w-0"><RecordLink to={recordPath('Purchase Order', x.name)} className="font-medium">{x.name}</RecordLink><span className="block truncate text-xs text-muted-foreground">{x.supplier} · expected {date(x.expected)}{x.expected < today ? ' · overdue' : ''} · {Math.round(x.received)}% received</span></span>
                      <Button size="sm" variant="outline" onClick={() => ws.openTab(`/receive/${encodeURIComponent(x.name)}`)}><PackageCheck /> Receive</Button>
                    </li>))}</ul>
                )}</Show>
              </Card>
              <Card title="To dispatch to customers" note="Earliest promised first. Ready = enough units in the order's warehouse after earlier orders are served (planning view; nothing is allocated)." to="/orders?view=open">
                <Show m={d.toDispatch}>{(rows) => rows.length === 0 ? <Empty>Nothing waiting for dispatch.</Empty> : (
                  <ul className="m-0 flex list-none flex-col p-0">{rows.map((x) => (
                    <li key={x.name} className="flex items-center justify-between gap-3 border-b border-border py-2 text-[13px] last:border-0">
                      <span className="min-w-0"><RecordLink to={recordPath('Sales Order', x.name)} className="font-medium">{x.name}</RecordLink><span className="block truncate text-xs text-muted-foreground">{x.customer} · promised {date(x.due)}{x.due && x.due < today ? ' · late' : ''} · {Math.round(x.delivered)}% delivered{x.short.length ? ` · short: ${x.short.join(', ')}` : ''}</span></span>
                      {x.ready ? <Badge tone="success">Ready</Badge> : <Badge tone="warning">Waiting for stock</Badge>}
                      <Button size="sm" variant="outline" onClick={() => ws.openTab(`/dispatch/${encodeURIComponent(x.name)}`)}><Truck /> Dispatch</Button>
                    </li>))}</ul>
                )}</Show>
              </Card>
              <Card title="Items short of stock" note="Reserved for orders beyond what is in stock or on order" to="/products">
                <Show m={d.stock}>{(st) => st.short.length === 0 ? <Empty>No shortages.</Empty> : (
                  <ul className="m-0 flex list-none flex-col p-0">{st.short.map((x) => (
                    <li key={x.item_code} className="flex items-center justify-between gap-3 border-b border-border py-2 text-[13px] last:border-0">
                      <RecordLink to={recordPath('Item', x.item_code)} className="font-medium">{x.item_code}</RecordLink>
                      <span className="text-xs text-muted-foreground">{qty(x.onHand)} on hand · {qty(x.reserved)} reserved · <span className="font-semibold text-danger">{qty(x.projected)} projected</span></span>
                    </li>))}</ul>
                )}</Show>
              </Card>
              <Card title="Serialized units" note="Every serial number by status" to="/serials">
                <Show m={d.serials}>{(rows) => rows.length === 0 ? <Empty>No serial numbers yet.</Empty> : (
                  <div className="flex flex-wrap gap-2">{rows.map((x) => <span key={x.status} className="rounded-lg bg-muted px-3 py-2 text-[13px]"><strong className="tabular-nums">{x.count}</strong> <span className="text-muted-foreground">{x.status.toLowerCase()}</span></span>)}</div>
                )}</Show>
              </Card>
              <Card title="Latest stock movements" note="From the stock ledger" to="/stock-moves" className="xl:col-span-2">
                <Show m={d.movements}>{(rows) => rows.length === 0 ? <Empty>No movements yet.</Empty> : (
                  <ul className="m-0 flex list-none flex-col p-0">{rows.map((x) => (
                    <li key={x.name} className="grid grid-cols-[110px_1fr_1fr_80px_1.4fr] items-center gap-3 border-b border-border py-1.5 text-[13px] last:border-0">
                      <span className="text-muted-foreground">{date(x.date)}</span>
                      <RecordLink to={recordPath('Item', x.item_code)}>{x.item_code}</RecordLink>
                      <span className="truncate text-muted-foreground">{x.warehouse}</span>
                      <span className={cn('text-right font-semibold tabular-nums', x.qty < 0 ? 'text-danger' : 'text-success')}>{x.qty > 0 ? '+' : ''}{qty(x.qty)}</span>
                      <span className="truncate text-muted-foreground">{x.voucher_type} {x.voucher_no}</span>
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

const input = 'h-9 w-full rounded-md border border-border bg-background px-2.5 text-[13px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring'

/**
 * Receive goods against a purchase order, or dispatch against a sales order, scan-first like a warehouse
 * terminal: scan a serial or an item code into one box and it lands on the right line, with a running count.
 * Typing works the same way for people without a scanner.
 */
export function StockWork({ kind }: { kind: 'receive' | 'dispatch' }) {
  const params = useParams()
  const source = decodeURIComponent(params['name'] ?? '')
  const { client } = useAuth()
  const ws = useWorkspace()
  const [lines, setLines] = useState<StockLine[] | null>(null)
  const [loadError, setLoadError] = useState<string>()
  const [qtys, setQtys] = useState<Record<number, number>>({})
  const [serials, setSerials] = useState<Record<number, string[]>>({})
  const [instock, setInstock] = useState<Record<number, string[]>>({})
  const [active, setActive] = useState<number>()
  const [scan, setScan] = useState('')
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string }>()
  const [draft, setDraft] = useState<string>()
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  const [done, setDone] = useState<string>()
  const scanBox = useRef<HTMLInputElement>(null)
  const doctype = kind === 'receive' ? 'Purchase Receipt' : 'Delivery Note'
  const sourceType = kind === 'receive' ? 'Purchase Order' : 'Sales Order'

  useEffect(() => {
    openLines(client, kind, source).then(
      (l) => {
        setLines(l)
        setQtys(Object.fromEntries(l.map((x) => [x.idx, 0])))
        setActive(l.find((x) => x.serialized)?.idx ?? l[0]?.idx)
        if (kind === 'dispatch') for (const x of l) if (x.serialized) serialsInStock(client, x.item_code, x.warehouse).then((s) => setInstock((m) => ({ ...m, [x.idx]: s })), () => undefined)
      },
      (e) => setLoadError(isApiError(e) ? (e.code === 'forbidden' ? `${e.message} Your role cannot create a ${doctype.toLowerCase()} from this order.` : e.message) : 'Could not load the order.'),
    )
  }, [client, kind, source, doctype])

  const entries: LineEntry[] = (lines ?? []).map((l) => ({ idx: l.idx, qty: qtys[l.idx] ?? 0, serials: serials[l.idx] ?? [] }))
  const problems = lines ? validateEntries(lines, entries) : []
  const dirty = entries.some((e) => e.qty > 0) && !draft
  useEffect(() => ws.setDirty(dirty), [dirty]) // eslint-disable-line react-hooks/exhaustive-deps

  const allSerials = Object.values(serials).flat()
  const addSerial = (idx: number, sn: string) => {
    const line = lines!.find((l) => l.idx === idx)!
    const list = serials[idx] ?? []
    if (allSerials.includes(sn)) return setFeedback({ ok: false, text: `${sn} is already scanned.` })
    if (list.length >= line.pending) return setFeedback({ ok: false, text: `${line.item_code}: all ${line.pending} open units already have a serial number.` })
    const next = [...list, sn]
    setSerials((m) => ({ ...m, [idx]: next }))
    setQtys((m) => ({ ...m, [idx]: next.length }))
    setFeedback({ ok: true, text: `${sn} → ${line.item_code} (${next.length} of ${line.pending})` })
  }
  const removeSerial = (idx: number, sn: string) => {
    const next = (serials[idx] ?? []).filter((x) => x !== sn)
    setSerials((m) => ({ ...m, [idx]: next }))
    setQtys((m) => ({ ...m, [idx]: next.length }))
  }

  const onScan = async () => {
    const code = scan.trim()
    setScan('')
    if (!code || !lines || draft) return
    const byItem = lines.find((l) => l.item_code.toLowerCase() === code.toLowerCase())
    if (byItem) {
      setActive(byItem.idx)
      if (!byItem.serialized) {
        const q = Math.min(byItem.pending, (qtys[byItem.idx] ?? 0) + 1)
        setQtys((m) => ({ ...m, [byItem.idx]: q }))
        setFeedback({ ok: true, text: `${byItem.item_code}: ${q} of ${byItem.pending}` })
      } else setFeedback({ ok: true, text: `${byItem.item_code} selected. Now scan its serial numbers.` })
      return
    }
    if (kind === 'dispatch') {
      // the serial tells us which item it is, where it is and whether it is still in stock
      try {
        const sn = await findSerial(client, code)
        if (!sn) return setFeedback({ ok: false, text: `${code} is not a known serial number or item on this order.` })
        const line = lines.find((l) => l.item_code === sn.item_code && l.serialized)
        if (!line) return setFeedback({ ok: false, text: `${code} is a ${sn.item_code}, which is not on this order.` })
        if (sn.status !== 'Active') return setFeedback({ ok: false, text: `${code} is ${sn.status?.toLowerCase() ?? 'not in stock'}; it cannot be dispatched.` })
        if (line.warehouse && sn.warehouse !== line.warehouse) return setFeedback({ ok: false, text: `${code} is in ${sn.warehouse ?? 'no warehouse'}, not ${line.warehouse}.` })
        setActive(line.idx)
        addSerial(line.idx, code)
      } catch (e) {
        setFeedback({ ok: false, text: isApiError(e) ? e.message : 'Could not check that serial number.' })
      }
      return
    }
    // receiving: a new serial for the selected line (or the only serial-tracked line still open)
    const open = lines.filter((l) => l.serialized && (serials[l.idx]?.length ?? 0) < l.pending)
    const target = lines.find((l) => l.idx === active && l.serialized) ?? (open.length === 1 ? open[0] : undefined)
    if (!target) return setFeedback({ ok: false, text: 'Scan the item code first so the serial goes on the right line.' })
    addSerial(target.idx, code)
  }

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label)
    setError(undefined)
    try {
      await fn()
    } catch (e) {
      setError(isApiError(e) ? e.message : 'Something went wrong. Nothing was posted.')
    } finally {
      setBusy(undefined)
    }
  }

  if (loadError) return <div className="p-8"><p role="alert" className="rounded-lg border border-danger/30 bg-danger-soft p-4 text-[13px] text-danger">{loadError}</p></div>
  if (!lines) return <div className="flex items-center gap-2 p-8 text-[13px] text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Loading the order…</div>

  const totalOpen = lines.reduce((t, l) => t + l.pending, 0)
  const totalNow = entries.reduce((t, e) => t + e.qty, 0)

  return (
    <div className="mx-auto flex max-w-[1300px] flex-col gap-4 p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="m-0 text-xs font-medium tracking-wide text-muted-foreground uppercase">{kind === 'receive' ? 'Receive goods' : 'Dispatch goods'}</p>
          <h1 className="m-0 text-xl font-semibold text-foreground">Against <RecordLink to={recordPath(sourceType, source)}>{source}</RecordLink></h1>
          <p className="m-0 text-[13px] text-muted-foreground">{qty(totalNow)} of {qty(totalOpen)} open units entered</p>
        </div>
        <div className="flex gap-2">
          {!draft && (
            <Button onClick={() => run('draft', async () => { setDraft(await createStockDraft(client, kind, source, entries)) })} disabled={problems.length > 0 || !!busy}>
              {busy === 'draft' ? <Loader2 className="animate-spin" /> : <ScanBarcode />} Create draft {kind === 'receive' ? 'receipt' : 'delivery note'}
            </Button>
          )}
          {draft && !done && (
            <Button onClick={() => window.confirm(`Submit ${draft}? This posts the stock movement in ERPNext${kind === 'dispatch' ? ' and marks the serial numbers as delivered' : ''}.`) && run('submit', async () => { await submitStockDocument(client, doctype, draft); setDone(draft) })} disabled={!!busy}>
              {busy === 'submit' ? <Loader2 className="animate-spin" /> : <Send />} Submit {draft}
            </Button>
          )}
        </div>
      </header>

      {!draft && lines.length > 0 && (
        <section className="rounded-xl border-2 border-primary/40 bg-brand-soft p-4">
          <label className="flex flex-col gap-1.5 text-xs font-semibold tracking-wide text-primary uppercase">
            Scan or type
            <div className="flex gap-2">
              <input
                ref={scanBox}
                autoFocus
                value={scan}
                onChange={(e) => setScan(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), void onScan())}
                placeholder={kind === 'receive' ? 'Item code, then the serial number of each unit' : 'Serial number of each unit to ship (or an item code)'}
                aria-label="Scan"
                className="h-11 flex-1 rounded-md border border-border bg-background px-3 font-mono text-[15px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <Button onClick={() => void onScan()} className="h-11">Add</Button>
            </div>
          </label>
          {feedback && <p role="status" className={cn('m-0 mt-2 text-[13px] font-medium', feedback.ok ? 'text-success' : 'text-danger')}>{feedback.text}</p>}
        </section>
      )}

      {error && <p role="alert" className="m-0 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p>}
      {draft && !done && <p role="status" className="m-0 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-[13px] text-warning">Draft <RecordLink to={recordPath(doctype, draft)}>{draft}</RecordLink> created. Nothing has moved in stock yet. Check it, then submit.</p>}
      {done && <p role="status" className="m-0 flex items-center gap-2 rounded-lg border border-success/30 bg-success-soft px-3 py-2 text-[13px] text-success"><CheckCircle2 className="size-4" /> <RecordLink to={recordPath(doctype, done)}>{done}</RecordLink> submitted. Stock and serial numbers are updated.</p>}

      {lines.length === 0 ? (
        <p className="m-0 rounded-lg bg-muted p-6 text-center text-[13px] text-muted-foreground">Nothing left to {kind === 'receive' ? 'receive' : 'dispatch'} on this order.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {lines.map((l) => {
            const q = qtys[l.idx] ?? 0
            const list = serials[l.idx] ?? []
            const pct = l.pending ? Math.min(100, (q / l.pending) * 100) : 0
            const complete = q === l.pending
            return (
              <section key={l.idx} onClick={() => setActive(l.idx)} className={cn('grid gap-3 rounded-xl border bg-background p-4 md:grid-cols-[1.3fr_150px_1.7fr]', active === l.idx ? 'border-primary ring-1 ring-primary/30' : 'border-border')}>
                <div className="min-w-0">
                  <div className="flex items-center gap-2"><RecordLink to={recordPath('Item', l.item_code)} className="font-medium">{l.item_code}</RecordLink>{complete && <CheckCircle2 className="size-4 text-success" aria-label="Complete" />}</div>
                  <p className="m-0 truncate text-xs text-muted-foreground">{l.item_name}</p>
                  <p className="m-0 mt-1 text-xs text-muted-foreground">{l.warehouse}</p>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className={cn('h-full rounded-full', complete ? 'bg-success' : 'bg-primary')} style={{ width: `${pct}%` }} /></div>
                  <p className="m-0 mt-1 text-[11px] text-muted-foreground">{qty(q)} of {qty(l.pending)} {l.uom} · {l.serialized ? 'serial tracked' : 'counted by quantity'}</p>
                </div>
                <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                  Quantity
                  <input type="number" min={0} max={l.pending} step={l.serialized ? 1 : 'any'} aria-label={`Quantity for ${l.item_code}`} disabled={!!draft || l.serialized} title={l.serialized ? 'Set by the serial numbers scanned' : undefined} className={cn(input, 'text-right')} value={q} onChange={(e) => setQtys((m) => ({ ...m, [l.idx]: Number(e.target.value) }))} />
                  {!l.serialized && !draft && <button type="button" className="self-end text-[11px] text-primary hover:underline" onClick={() => setQtys((m) => ({ ...m, [l.idx]: l.pending }))}>All {qty(l.pending)}</button>}
                </label>
                {l.serialized ? (
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <span className="text-xs font-medium text-muted-foreground">Serial numbers</span>
                    {list.length === 0 ? <p className="m-0 text-[12px] text-muted-foreground">None yet. {kind === 'receive' ? 'Select this line and scan each unit.' : 'Scan each unit or pick from the units in stock.'}</p> : (
                      <div className="flex flex-wrap gap-1">{list.map((sn) => (
                        <span key={sn} className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">{sn}{!draft && <button type="button" aria-label={`Remove ${sn}`} className="text-muted-foreground hover:text-danger" onClick={(e) => (e.stopPropagation(), removeSerial(l.idx, sn))}>×</button>}</span>
                      ))}</div>
                    )}
                    {kind === 'dispatch' && !draft && (instock[l.idx]?.length ?? 0) > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[11px] text-muted-foreground">In stock in {l.warehouse}:</span>
                        {instock[l.idx]!.filter((sn) => !list.includes(sn)).slice(0, 24).map((sn) => (
                          <button key={sn} type="button" onClick={(e) => (e.stopPropagation(), addSerial(l.idx, sn))} className="rounded border border-border px-1.5 py-0.5 font-mono text-[11px] hover:bg-accent">{sn}</button>
                        ))}
                      </div>
                    )}
                    {kind === 'dispatch' && instock[l.idx]?.length === 0 && <p className="m-0 text-[11px] text-danger">No units of this item are in stock in {l.warehouse}.</p>}
                  </div>
                ) : <p className="m-0 text-xs text-muted-foreground">Counted by quantity. How bulk items such as cable reels are tracked is still awaiting a business decision.</p>}
              </section>
            )
          })}
          {problems.length > 0 && entries.some((e) => e.qty > 0) && <p className="m-0 text-xs text-warning">{problems.join(' ')}</p>}
          <p className="m-0 text-[11px] text-muted-foreground">ERPNext checks the serial numbers, stock and permissions again when the document is submitted. Two people dispatching the same units at the same moment can still get a server error (tracked as ISSUE-001).</p>
        </div>
      )}
    </div>
  )
}

/** Where a serial number has been: every receipt, transfer and delivery it appears on. */
export function SerialHistory({ serial }: { serial: string }) {
  const { client } = useAuth()
  const [h] = useAsync((s) => serialHistory(client, serial, s), [client, serial])
  return (
    <section className="rounded-xl border border-border bg-background p-4">
      <h3 className="m-0 mb-2 text-[13px] font-semibold">History of this unit</h3>
      {h.status === 'loading' && <p className="m-0 text-[13px] text-muted-foreground">Loading…</p>}
      {h.status === 'error' && <p className="m-0 text-[13px] text-muted-foreground">{describeError(h.error).title}</p>}
      {h.status === 'ok' && (h.data.length === 0 ? <p className="m-0 text-[13px] text-muted-foreground">No stock movements recorded.</p> : (
        <ol className="m-0 flex list-none flex-col gap-2 p-0">
          {h.data.map((m) => (
            <li key={m.bundle} className="flex items-center gap-3 text-[13px]">
              <Badge tone={m.direction === 'Inward' ? 'success' : 'info'}>{m.direction === 'Inward' ? 'In' : 'Out'}</Badge>
              <RecordLink to={recordPath(m.voucher_type, m.voucher_no)} className="font-medium">{m.voucher_type} {m.voucher_no}</RecordLink>
              <span className="text-muted-foreground">{m.warehouse} · {m.when.slice(0, 16)}</span>
            </li>
          ))}
        </ol>
      ))}
    </section>
  )
}

