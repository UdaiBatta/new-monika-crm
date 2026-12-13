import { useParams } from 'react-router-dom'
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react'
import { ApiError } from '@monika/api-client'
import { itemActivity, linkedRecords, type LinkGroup, type LinkRow } from '@monika/domain'
import { useAuth } from '@/auth'
import { date, money, percent, qty, text } from '@/format'
import { useAsync } from '@/hooks'
import { RECORD_TYPES } from '@/routes'
import { Badge, ErrorPanel, Loading, describeError } from '@/ui'
import { RecordLink, recordPath } from '@/workspace'
import { Button } from '@/components/ui/button'
import { Interactions } from './Interactions'
import { EnquiryLabels } from './EnquiryLabels'
import { SerialHistory } from './Inventory'
import { LedgerPanel, LifecycleButtons, PaymentPanel, SalesInvoiceButton } from './Finance'
import { PresenceBar, RecentChanges } from '@/components/Collab'
import { RequirementOrderPanel, SupplierInvoiceButton, SupplierPanels } from './Purchasing'
import { useWorkspace } from '@/workspace'

type Doc = Record<string, unknown>
type Kind = 'text' | 'date' | 'money' | 'percent' | 'qty' | { link: string }
type Field = [label: string, field: string, kind?: Kind]

/** What each record page shows. Only these document types can be opened as record tabs. */
const LAYOUT: Record<string, { subtitle: string; fields: Field[]; items?: Field[] }> = {
  Quotation: {
    subtitle: 'party_name',
    fields: [['Customer', 'party_name'], ['Date', 'transaction_date', 'date'], ['Valid till', 'valid_till', 'date'], ['Net total (excl. GST)', 'net_total', 'money'], ['Taxes', 'total_taxes_and_charges', 'money'], ['Grand total (incl. GST)', 'grand_total', 'money'], ['Prepared by', 'owner']],
    items: [['Item', 'item_code', { link: 'Item' }], ['Description', 'item_name'], ['Qty', 'qty', 'qty'], ['Rate', 'rate', 'money'], ['Amount', 'amount', 'money']],
  },
  'Sales Order': {
    subtitle: 'customer',
    fields: [['Customer', 'customer'], ['Customer PO', 'po_no'], ['Ordered', 'transaction_date', 'date'], ['Promised delivery', 'delivery_date', 'date'], ['Delivered', 'per_delivered', 'percent'], ['Billed', 'per_billed', 'percent'], ['Grand total (incl. GST)', 'grand_total', 'money']],
    items: [['Item', 'item_code', { link: 'Item' }], ['Description', 'item_name'], ['Ordered', 'qty', 'qty'], ['Delivered', 'delivered_qty', 'qty'], ['Warehouse', 'warehouse'], ['Amount', 'amount', 'money']],
  },
  'Delivery Note': {
    subtitle: 'customer',
    fields: [['Customer', 'customer'], ['Date', 'posting_date', 'date'], ['Grand total (incl. GST)', 'grand_total', 'money'], ['Transporter', 'transporter_name'], ['LR / vehicle', 'lr_no']],
    items: [['Item', 'item_code', { link: 'Item' }], ['Description', 'item_name'], ['Qty', 'qty', 'qty'], ['Warehouse', 'warehouse'], ['Serial numbers', 'serial_no']],
  },
  'Sales Invoice': {
    subtitle: 'customer',
    fields: [['Customer', 'customer'], ['Date', 'posting_date', 'date'], ['Due', 'due_date', 'date'], ['Net total (excl. GST)', 'net_total', 'money'], ['GST', 'total_taxes_and_charges', 'money'], ['Grand total', 'grand_total', 'money'], ['Outstanding', 'outstanding_amount', 'money']],
    items: [['Item', 'item_code', { link: 'Item' }], ['Description', 'item_name'], ['Qty', 'qty', 'qty'], ['Rate', 'rate', 'money'], ['Amount', 'amount', 'money']],
  },
  'Payment Entry': {
    subtitle: 'party',
    fields: [['Type', 'payment_type'], ['Party', 'party'], ['Date', 'posting_date', 'date'], ['Amount', 'paid_amount', 'money'], ['Mode', 'mode_of_payment'], ['Reference', 'reference_no'], ['From account', 'paid_from'], ['To account', 'paid_to']],
  },
  'Purchase Order': {
    subtitle: 'supplier',
    fields: [['Supplier', 'supplier', { link: 'Supplier' }], ['Ordered', 'transaction_date', 'date'], ['Expected', 'schedule_date', 'date'], ['Received', 'per_received', 'percent'], ['Billed', 'per_billed', 'percent'], ['Grand total (incl. GST)', 'grand_total', 'money']],
    items: [['Item', 'item_code', { link: 'Item' }], ['Description', 'item_name'], ['Ordered', 'qty', 'qty'], ['Received', 'received_qty', 'qty'], ['Amount', 'amount', 'money']],
  },
  'Purchase Receipt': {
    subtitle: 'supplier',
    fields: [['Supplier', 'supplier', { link: 'Supplier' }], ['Date', 'posting_date', 'date'], ['Grand total (incl. GST)', 'grand_total', 'money']],
    items: [['Item', 'item_code', { link: 'Item' }], ['Description', 'item_name'], ['Accepted', 'qty', 'qty'], ['Warehouse', 'warehouse'], ['Serial numbers', 'serial_no']],
  },
  'Purchase Invoice': {
    subtitle: 'supplier',
    fields: [['Supplier', 'supplier', { link: 'Supplier' }], ['Supplier invoice no.', 'bill_no'], ['Supplier invoice date', 'bill_date', 'date'], ['Posting date', 'posting_date', 'date'], ['Due', 'due_date', 'date'], ['Net total (excl. GST)', 'net_total', 'money'], ['GST', 'total_taxes_and_charges', 'money'], ['Grand total', 'grand_total', 'money'], ['Outstanding', 'outstanding_amount', 'money']],
    items: [['Item', 'item_code', { link: 'Item' }], ['Qty', 'qty', 'qty'], ['Rate', 'rate', 'money'], ['Amount', 'amount', 'money'], ['Purchase order', 'purchase_order'], ['Receipt', 'purchase_receipt']],
  },
  'Material Request': {
    subtitle: 'material_request_type',
    fields: [['Type', 'material_request_type'], ['Date', 'transaction_date', 'date'], ['Needed by', 'schedule_date', 'date'], ['Ordered', 'per_ordered', 'percent'], ['Requested by', 'owner']],
    items: [['Item', 'item_code', { link: 'Item' }], ['Description', 'item_name'], ['Qty', 'qty', 'qty'], ['Ordered', 'ordered_qty', 'qty'], ['Warehouse', 'warehouse']],
  },
  Item: {
    subtitle: 'item_name',
    fields: [['Name', 'item_name'], ['Group', 'item_group'], ['Brand', 'brand'], ['Unit', 'stock_uom'], ['HSN/SAC', 'gst_hsn_code'], ['Serial tracked', 'has_serial_no'], ['Standard rate', 'standard_rate', 'money']],
  },
  'Serial No': {
    subtitle: 'item_name',
    fields: [['Item', 'item_code', { link: 'Item' }], ['Status', 'status'], ['Warehouse', 'warehouse'], ['Last movement', 'reference_name'], ['Warranty period (days)', 'warranty_period']],
  },
  Supplier: { subtitle: 'supplier_name', fields: [['Name', 'supplier_name'], ['Group', 'supplier_group'], ['Country', 'country'], ['GSTIN', 'gstin'], ['GST category', 'gst_category']] },
  'CRM Lead': {
    subtitle: 'organization',
    fields: [['Contact', 'lead_name'], ['Organisation', 'organization'], ['Email', 'email'], ['Mobile', 'mobile_no'], ['Source', 'source'], ['Status', 'status'], ['Owner', 'lead_owner'], ['Created', 'creation', 'date']],
  },
  'CRM Deal': {
    subtitle: 'organization',
    fields: [['Organisation', 'organization'], ['Contact', 'lead_name'], ['Status', 'status'], ['Expected value', 'deal_value', 'money'], ['Chance', 'probability', 'percent'], ['Expected close', 'expected_closure_date', 'date'], ['Owner', 'deal_owner']],
  },
}

const LIFECYCLE = ['Sales Order', 'Delivery Note', 'Sales Invoice', 'Purchase Receipt', 'Purchase Invoice', 'Payment Entry', 'Material Request']
const LEDGER = ['Sales Invoice', 'Purchase Invoice', 'Payment Entry', 'Purchase Receipt', 'Delivery Note']

function show(v: unknown, kind: Kind = 'text') {
  if (v === null || v === undefined || v === '') return '—'
  if (typeof kind === 'object') return <RecordLink to={recordPath(kind.link, String(v))}>{String(v)}</RecordLink>
  if (kind === 'date') return date(String(v))
  if (kind === 'money') return money(Number(v))
  if (kind === 'percent') return percent(Number(v))
  if (kind === 'qty') return qty(Number(v))
  if (v === 0 || v === 1) return v === 1 ? 'Yes' : 'No'
  return text(String(v))
}

function LinkTable({ rows }: { rows: LinkRow[] }) {
  return (
    <ul className="m-0 flex list-none flex-col p-0">
      {rows.map((r) => (
        <li key={r.name} className="flex items-center justify-between gap-3 border-b border-border py-2 text-[13px] last:border-0">
          <div className="min-w-0">
            <RecordLink to={recordPath(r.doctype, r.name)} className="font-medium">{r.name}</RecordLink>
            <div className="truncate text-xs text-muted-foreground">{[r.title, date(r.date)].filter((x) => x && x !== '—').join(' · ')}</div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {r.amount !== null && <span className="tabular-nums">{money(r.amount)}</span>}
            {r.status && <Badge>{r.status}</Badge>}
          </div>
        </li>
      ))}
    </ul>
  )
}

function Group({ g }: { g: LinkGroup }) {
  const Icon = g.direction === 'from' ? ArrowDownLeft : ArrowUpRight
  return (
    <section className="rounded-xl border border-border bg-background p-4">
      <h3 className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold"><Icon className="size-4 text-muted-foreground" /> {g.label}</h3>
      {g.rows.ok ? (g.rows.value.length ? <LinkTable rows={g.rows.value} /> : <p className="text-[13px] text-muted-foreground">None yet.</p>) : <p className="text-[13px] text-muted-foreground">{describeError(g.rows.error).title}{g.rows.error.code === 'forbidden' ? ': your role cannot see these.' : ''}</p>}
    </section>
  )
}

function ItemPanels({ code }: { code: string }) {
  const { client } = useAuth()
  const [a] = useAsync((s) => itemActivity(client, code, s), [client, code])
  if (a.status !== 'ok') return a.status === 'loading' ? <Loading /> : <ErrorPanel error={a.error} />
  const { stock, openOrders, serials } = a.data
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <section className="rounded-xl border border-border bg-background p-4">
        <h3 className="mb-1 text-[13px] font-semibold">Stock by warehouse</h3>
        <p className="mb-2 text-xs text-muted-foreground">Reserved = quantity on submitted sales orders not yet delivered. Projected = on hand + on order from suppliers − reserved.</p>
        {stock.ok ? (
          stock.value.length === 0 ? <p className="text-[13px] text-muted-foreground">No stock records.</p> : (
            <table className="w-full text-[13px]">
              <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 font-medium">Warehouse</th><th className="py-1 text-right font-medium">On hand</th><th className="py-1 text-right font-medium">Reserved</th><th className="py-1 text-right font-medium">On order</th><th className="py-1 text-right font-medium">Projected</th></tr></thead>
              <tbody>{stock.value.map((w) => <tr key={w.warehouse} className="border-t border-border"><td className="py-1.5">{w.warehouse}</td><td className="py-1.5 text-right tabular-nums">{qty(w.onHand)}</td><td className="py-1.5 text-right tabular-nums">{qty(w.reserved)}</td><td className="py-1.5 text-right tabular-nums">{qty(w.ordered)}</td><td className={`py-1.5 text-right tabular-nums ${w.projected < 0 ? 'font-semibold text-danger' : ''}`}>{qty(w.projected)}</td></tr>)}</tbody>
            </table>
          )
        ) : <p className="text-[13px] text-muted-foreground">{describeError(stock.error).title}</p>}
        {serials.ok && serials.value.length > 0 && <p className="mt-3 text-[13px] text-muted-foreground">Serial numbers: {serials.value.map((s) => `${s.count} ${s.status.toLowerCase()}`).join(' · ')}</p>}
      </section>
      <section className="rounded-xl border border-border bg-background p-4">
        <h3 className="mb-2 text-[13px] font-semibold">Open sales orders that need this item</h3>
        {openOrders.ok ? (openOrders.value.length ? <LinkTable rows={openOrders.value} /> : <p className="text-[13px] text-muted-foreground">No open orders.</p>) : <p className="text-[13px] text-muted-foreground">{describeError(openOrders.error).title}</p>}
      </section>
    </div>
  )
}

export function RecordPage() {
  const params = useParams()
  const doctype = decodeURIComponent(params['doctype'] ?? '')
  const name = decodeURIComponent(params['name'] ?? '')
  const { client, state } = useAuth()
  const user = state.status === 'signed-in' ? state.user.email : ''
  const ws = useWorkspace()
  const layout = LAYOUT[doctype]
  const [doc, reload] = useAsync(async (s) => {
    if (!layout) return null
    const d = (await client.get<Doc>(doctype, name, s)) as Doc
    return { doc: d, links: await linkedRecords(client, doctype, d, s) }
  }, [client, doctype, name])

  if (!layout) return <div className="p-6"><ErrorPanel error={new ApiError('not_found', 'This kind of record cannot be opened here.')} /></div>
  const label = RECORD_TYPES[doctype]?.label ?? doctype
  return (
    <div className="mx-auto max-w-[1400px] p-6">
      {doc.status === 'loading' && <Loading />}
      {doc.status === 'error' && <ErrorPanel error={doc.error} onRetry={reload} />}
      {doc.status === 'ok' && doc.data && (() => {
        const d = doc.data.doc
        const submittable = !['Item', 'Supplier', 'Serial No', 'CRM Lead', 'CRM Deal'].includes(doctype)
        const status = typeof d['status'] === 'string' ? d['status'] : !submittable ? '' : d['docstatus'] === 0 ? 'Draft' : d['docstatus'] === 2 ? 'Cancelled' : ''
        const items = Array.isArray(d['items']) ? (d['items'] as Doc[]) : []
        return (
          <div className="flex flex-col gap-4">
            <header className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</p>
                <h1 className="text-xl font-semibold text-foreground">{doctype === 'CRM Lead' && d['lead_name'] ? String(d['lead_name']) : name}</h1>
                {doctype === 'CRM Lead' && !!d['lead_name'] && <div className="text-sm text-muted-foreground">{name}</div>}
                {typeof d[layout.subtitle] === 'string' && d[layout.subtitle] !== name && <p className="text-[13px] text-muted-foreground">{String(d[layout.subtitle])}</p>}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                {status && doctype !== 'CRM Lead' && <Badge tone={/cancel|lost|overdue/i.test(status) ? 'danger' : /draft|unpaid|to /i.test(status) ? 'warning' : 'info'}>{status}</Badge>}
                {doctype === 'Purchase Order' && d['docstatus'] === 1 && Number(d['per_received']) < 100 && <Button onClick={() => ws.openTab(`/receive/${encodeURIComponent(name)}`)}>Receive goods</Button>}
                {doctype === 'Sales Order' && d['docstatus'] === 1 && Number(d['per_delivered']) < 100 && <Button onClick={() => ws.openTab(`/dispatch/${encodeURIComponent(name)}`)}>Dispatch</Button>}
                {(doctype === 'Sales Order' || doctype === 'Delivery Note') && d['docstatus'] === 1 && Number(d['per_billed']) < 100 && <SalesInvoiceButton from={doctype} source={name} />}
                {doctype === 'Purchase Receipt' && d['docstatus'] === 1 && Number(d['per_billed']) < 100 && <SupplierInvoiceButton from="Purchase Receipt" source={name} />}
                {LIFECYCLE.includes(doctype) && <LifecycleButtons doctype={doctype} name={name} docstatus={Number(d['docstatus'])} onChanged={reload} />}
              </div>
            </header>
            <PresenceBar doctype={doctype} name={name} editing={!!ws.active.dirty} opened={typeof d['modified'] === 'string' ? d['modified'] : undefined} onReload={reload} />
            {doctype === 'CRM Lead' && <EnquiryLabels doc={d} reload={reload} />}
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl border border-border bg-background p-4 lg:grid-cols-4">
              {layout.fields.map(([l, f, k]) => (
                <div key={f} className="min-w-0">
                  <dt className="text-sm text-muted-foreground">{doctype === 'CRM Lead' && f === 'status' ? 'CRM status' : l}</dt>
                  <dd className="m-0 text-base text-foreground [overflow-wrap:anywhere]">{show(d[f], k)}</dd>
                </div>
              ))}
            </dl>
            {layout.items && items.length > 0 && (
              <section className="overflow-x-auto rounded-xl border border-border bg-background">
                <table className="w-full text-[13px]">
                  <thead><tr className="bg-muted text-left text-xs text-muted-foreground">{layout.items.map(([l, , k]) => <th key={l} className={`px-3 py-2 font-medium ${k === 'money' || k === 'qty' ? 'text-right' : ''}`}>{l}</th>)}</tr></thead>
                  <tbody>{items.map((it, i) => <tr key={i} className="border-t border-border">{layout.items!.map(([l, f, k]) => <td key={l} className={`px-3 py-2 ${k === 'money' || k === 'qty' ? 'text-right tabular-nums' : ''}`}>{show(it[f], k)}</td>)}</tr>)}</tbody>
                </table>
              </section>
            )}
            {(doctype === 'Sales Invoice' || doctype === 'Purchase Invoice') && d['docstatus'] === 1 && Number(d['outstanding_amount']) > 0 && <PaymentPanel doctype={doctype} invoice={name} outstanding={Number(d['outstanding_amount'])} />}
            {doctype === 'Material Request' && d['docstatus'] === 1 && d['material_request_type'] === 'Purchase' && Number(d['per_ordered']) < 100 && <RequirementOrderPanel requirement={name} />}
            {doctype === 'Supplier' && <SupplierPanels supplier={name} />}
            {LEDGER.includes(doctype) && d['docstatus'] === 1 && <LedgerPanel voucherType={doctype} voucherNo={name} />}
            {doctype === 'Item' && <ItemPanels code={name} />}
            {doctype === 'Serial No' && <SerialHistory serial={name} />}
            {(doctype === 'CRM Lead' || doctype === 'CRM Deal' || doctype === 'Sales Order' || doctype === 'Supplier') && <Interactions doctype={doctype} name={name} user={user} />}
            {doc.data.links.length > 0 && <div className="grid gap-4 xl:grid-cols-2">{doc.data.links.map((g) => <Group key={g.label} g={g} />)}</div>}
            <RecentChanges doctype={doctype} name={name} version={String(d['modified'] ?? '')} />
          </div>
        )
      })()}
    </div>
  )
}
