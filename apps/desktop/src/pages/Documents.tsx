import { useSearchParams } from 'react-router-dom'
import { recordPath, useWorkspace } from '../workspace'
import type { FilterTuple, FrappeClient } from '@monika/api-client'
import {
  listDeliveryNotes, listPurchaseOrders, listWith, materialRequestSpec, type MaterialRequestRow, listQuotations, listSalesInvoices, listSalesOrders, localDay,
  type DeliveryNoteRow, type InvoiceListRow, type ListQuery, type Page, type PurchaseOrderListRow, type QuotationRow, type SalesOrderListRow,
} from '@monika/domain'
import { ListPage, type Column } from '../ListPage'
import { date, money, text } from '../format'
import { Badge } from '../ui'
import { Button } from '@/components/ui/button'

type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info'
const TONES: Record<string, Tone> = {
  Paid: 'success', Ordered: 'success', Completed: 'success', Closed: 'success',
  Open: 'info', 'To Deliver and Bill': 'info', 'To Deliver': 'info', 'To Bill': 'info', 'To Receive and Bill': 'info', 'To Receive': 'info', Submitted: 'info',
  Unpaid: 'warning', Pending: 'warning', Draft: 'warning', 'Partially Ordered': 'warning', 'Partly Paid': 'warning', 'Partially Billed': 'warning',
  Overdue: 'danger', Lost: 'danger', Cancelled: 'danger', Expired: 'danger', Return: 'neutral',
}
const status = (s: string | null | undefined) => <Badge tone={TONES[s ?? ''] ?? 'neutral'}>{text(s)}</Badge>

function useView() {
  const [sp] = useSearchParams()
  const { openTab } = useWorkspace()
  return { view: sp.get('view') ?? '', q: sp.get('q') ?? '', item: sp.get('item') ?? '', open: (doctype: string) => (r: { name: string }) => openTab(recordPath(doctype, r.name)) }
}

/** Adds the drill-down filter to whatever the list page asks for (search, sort, page). */
function withFilters<R>(list: (c: FrappeClient, q: ListQuery, s?: AbortSignal) => Promise<Page<R>>, filters: FilterTuple[]) {
  return (c: FrappeClient, q: ListQuery, s?: AbortSignal) => list(c, { ...q, filters: [...(q.filters ?? []), ...filters] }, s)
}

const OPEN_SO = ['To Deliver and Bill', 'To Deliver']
const today = () => localDay(new Date())

export function Quotations() {
  const { view, q, item, open } = useView()
  const { openTab } = useWorkspace()
  void item
  const filters: FilterTuple[] = view === 'open' ? [['docstatus', '=', 1], ['status', '=', 'Open']] : []
  const columns: Column<QuotationRow>[] = [
    { header: 'Quotation', sortField: 'name', render: (r) => <strong>{r.name}</strong> },
    { header: 'Customer', render: (r) => text(r.customer_name ?? r.party_name) },
    { header: 'Date', sortField: 'transaction_date', render: (r) => date(r.transaction_date) },
    { header: 'Valid till', render: (r) => date(r.valid_till) },
    { header: 'Total (incl. GST)', sortField: 'grand_total', align: 'right', render: (r) => money(r.grand_total) },
    { header: 'Status', sortField: 'status', render: (r) => status(r.status) },
  ]
  return <ListPage key={view + q} title="Quotations" subtitle={view === 'open' ? 'Open: submitted and waiting for the customer' : 'All quotations'} searchPlaceholder="Search quotation or customer" columns={columns} defaultSort={{ field: 'transaction_date', dir: 'desc' }} fetch={withFilters(listQuotations, filters)} rowKey={(r) => r.name} onOpen={open('Quotation')} initialSearch={q} emptyTitle="No quotations" emptyHint="Quotations created from enquiries appear here." actions={<Button size="sm" onClick={() => openTab('/r/Quotation/new')}>New quotation</Button>} />
}

export function SalesOrders() {
  const { view, q, item, open } = useView()
  const filters: FilterTuple[] =
    view === 'late' ? [['docstatus', '=', 1], ['status', 'in', OPEN_SO], ['per_delivered', '<', 100], ['delivery_date', '<', today()]]
    : view === 'open' ? [['docstatus', '=', 1], ['status', 'in', OPEN_SO]]
    : [['docstatus', '=', 1]]
  if (item) filters.push(['Sales Order Item', 'item_code', '=', item])
  const columns: Column<SalesOrderListRow>[] = [
    { header: 'Order', sortField: 'name', render: (r) => <strong>{r.name}</strong> },
    { header: 'Customer', render: (r) => text(r.customer_name ?? r.customer) },
    { header: 'Ordered', sortField: 'transaction_date', render: (r) => date(r.transaction_date) },
    { header: 'Promised', sortField: 'delivery_date', render: (r) => date(r.delivery_date) },
    { header: 'Delivered', align: 'right', render: (r) => `${Math.round(r.per_delivered ?? 0)}%` },
    { header: 'Billed', align: 'right', render: (r) => `${Math.round(r.per_billed ?? 0)}%` },
    { header: 'Total (incl. GST)', sortField: 'grand_total', align: 'right', render: (r) => money(r.grand_total) },
    { header: 'Status', sortField: 'status', render: (r) => status(r.status) },
  ]
  const sub = (view === 'late' ? 'Past the promised delivery date and not fully delivered' : view === 'open' ? 'Confirmed and still to deliver' : 'All confirmed sales orders') + (item ? ` · containing ${item}` : '')
  return <ListPage key={view + q + item} title="Sales orders" subtitle={sub} searchPlaceholder="Search order or customer" columns={columns} defaultSort={{ field: 'delivery_date', dir: 'asc' }} fetch={withFilters(listSalesOrders, filters)} rowKey={(r) => r.name} onOpen={open('Sales Order')} initialSearch={q} emptyTitle="No sales orders" emptyHint="Confirmed orders appear here." />
}

export function SalesInvoices() {
  const { view, q, item, open } = useView()
  const filters: FilterTuple[] =
    view === 'overdue' ? [['docstatus', '=', 1], ['outstanding_amount', '>', 0], ['due_date', '<', today()]]
    : view === 'outstanding' ? [['docstatus', '=', 1], ['outstanding_amount', '>', 0]]
    : view === 'draft' ? [['docstatus', '=', 0]]
    : [['docstatus', '<', 2]]
  const columns: Column<InvoiceListRow>[] = [
    { header: 'Invoice', sortField: 'name', render: (r) => <strong>{r.name}</strong> },
    { header: 'Customer', render: (r) => text(r.customer_name ?? r.customer) },
    { header: 'Date', sortField: 'posting_date', render: (r) => date(r.posting_date) },
    { header: 'Due', sortField: 'due_date', render: (r) => date(r.due_date) },
    { header: 'Total (incl. GST)', sortField: 'grand_total', align: 'right', render: (r) => money(r.grand_total) },
    { header: 'Outstanding', sortField: 'outstanding_amount', align: 'right', render: (r) => money(r.outstanding_amount) },
    { header: 'Status', sortField: 'status', render: (r) => status(r.status) },
  ]
  const sub = view === 'overdue' ? 'Unpaid and past the due date' : view === 'outstanding' ? 'Unpaid invoices' : view === 'draft' ? 'Drafts: not yet submitted' : 'All invoices, drafts included (cancelled hidden)'
  return <ListPage key={view + q} title="Sales invoices" subtitle={sub} searchPlaceholder="Search invoice or customer" columns={columns} defaultSort={{ field: 'due_date', dir: 'asc' }} fetch={withFilters(listSalesInvoices, filters)} rowKey={(r) => r.name} onOpen={open('Sales Invoice')} initialSearch={q} emptyTitle="No invoices" emptyHint="Submitted invoices appear here." />
}

export function PurchaseOrders() {
  const { view, q, item, open } = useView()
  const filters: FilterTuple[] =
    view === 'open' ? [['docstatus', '=', 1], ['status', 'in', ['To Receive and Bill', 'To Receive', 'To Bill']]]
    : view === 'receive' ? [['docstatus', '=', 1], ['status', 'in', ['To Receive and Bill', 'To Receive']]]
    : view === 'draft' ? [['docstatus', '=', 0]]
    : [['docstatus', '<', 2]]
  const columns: Column<PurchaseOrderListRow>[] = [
    { header: 'Purchase order', sortField: 'name', render: (r) => <strong>{r.name}</strong> },
    { header: 'Supplier', render: (r) => text(r.supplier_name ?? r.supplier) },
    { header: 'Ordered', sortField: 'transaction_date', render: (r) => date(r.transaction_date) },
    { header: 'Expected', sortField: 'schedule_date', render: (r) => date(r.schedule_date) },
    { header: 'Received', align: 'right', render: (r) => `${Math.round(r.per_received ?? 0)}%` },
    { header: 'Total (incl. GST)', sortField: 'grand_total', align: 'right', render: (r) => money(r.grand_total) },
    { header: 'Status', sortField: 'status', render: (r) => status(r.status) },
  ]
  const { openTab } = useWorkspace()
  return <ListPage key={view + q} title="Purchase orders" subtitle={view === 'open' ? 'Still to receive or bill' : view === 'receive' ? 'Still to receive' : view === 'draft' ? 'Drafts' : 'All purchase orders (cancelled hidden)'} actions={<Button size="sm" onClick={() => openTab(recordPath('Purchase Order', 'new'))}>New purchase order</Button>} searchPlaceholder="Search order or supplier" columns={columns} defaultSort={{ field: 'schedule_date', dir: 'asc' }} fetch={withFilters(listPurchaseOrders, filters)} rowKey={(r) => r.name} onOpen={open('Purchase Order')} initialSearch={q} emptyTitle="No purchase orders" emptyHint="Orders placed with suppliers appear here." />
}

export function DeliveryNotes() {
  const { view, q, item, open } = useView()
  const filters: FilterTuple[] = view === 'draft' ? [['docstatus', '=', 0]] : [['docstatus', '<', 2]]
  const columns: Column<DeliveryNoteRow>[] = [
    { header: 'Delivery note', sortField: 'name', render: (r) => <strong>{r.name}</strong> },
    { header: 'Customer', render: (r) => text(r.customer_name ?? r.customer) },
    { header: 'Date', sortField: 'posting_date', render: (r) => date(r.posting_date) },
    { header: 'Value', sortField: 'grand_total', align: 'right', render: (r) => money(r.grand_total) },
    { header: 'Status', sortField: 'status', render: (r) => status(r.status) },
  ]
  return <ListPage key={view + q} title="Deliveries" subtitle={view === 'draft' ? 'Drafts: prepared but not dispatched' : 'Delivery notes'} searchPlaceholder="Search delivery note or customer" columns={columns} defaultSort={{ field: 'modified', dir: 'desc' }} fetch={withFilters(listDeliveryNotes, filters)} rowKey={(r) => r.name} onOpen={open('Delivery Note')} initialSearch={q} emptyTitle="No delivery notes" emptyHint="Dispatches to customers appear here." />
}

export function Requirements() {
  const { view, q, open } = useView()
  const { openTab } = useWorkspace()
  const filters: FilterTuple[] = view === 'open' ? [['docstatus', '=', 1], ['status', 'in', ['Pending', 'Partially Ordered']]] : [['docstatus', '<', 2]]
  const columns: Column<MaterialRequestRow>[] = [
    { header: 'Requirement', sortField: 'name', render: (r) => <strong>{r.name}</strong> },
    { header: 'Type', render: (r) => text(r.material_request_type) },
    { header: 'Date', sortField: 'transaction_date', render: (r) => date(r.transaction_date) },
    { header: 'Needed by', sortField: 'schedule_date', render: (r) => date(r.schedule_date) },
    { header: 'Ordered', align: 'right', render: (r) => `${Math.round(r.per_ordered ?? 0)}%` },
    { header: 'Status', sortField: 'status', render: (r) => status(r.docstatus === 0 ? 'Draft' : r.status) },
  ]
  return <ListPage key={view + q} title="Requirements" subtitle="What must be bought (ERPNext Material Requests). Purchase orders are created from them explicitly." searchPlaceholder="Search requirement" columns={columns} defaultSort={{ field: 'schedule_date', dir: 'asc' }} fetch={withFilters(listWith(materialRequestSpec), filters)} rowKey={(r) => r.name} onOpen={open('Material Request')} initialSearch={q} emptyTitle="No requirements" emptyHint="Raise one from a shortage or with New requirement." actions={<Button size="sm" onClick={() => openTab('/r/Material%20Request/new')}>New requirement</Button>} />
}
