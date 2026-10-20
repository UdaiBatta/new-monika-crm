import type { FilterTuple } from '@monika/api-client'
import {
  listWith, notificationSpec, paymentSpec, purchaseInvoiceSpec, purchaseReceiptSpec, serialSpec, stockMoveSpec, supplierSpec, todoSpec,
  type NotificationRow, type PaymentRow, type PurchaseInvoiceRow, type PurchaseReceiptRow, type SerialRow, type StockMoveRow, type SupplierRow, type TodoRow,
} from '@monika/domain'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '@/auth'
import { ListPage, type Column } from '@/ListPage'
import { date, money, qty, text } from '@/format'
import { useTheme } from '@/shell/theme'
import { Badge, PageHeader } from '@/ui'
import { recordPath, useWorkspace } from '@/workspace'

const withFilters = <R,>(fetch: ReturnType<typeof listWith<R>>, filters: FilterTuple[]): ReturnType<typeof listWith<R>> => (c, q, s) => fetch(c, { ...q, filters: [...(q.filters ?? []), ...filters] }, s)

export function Suppliers() {
  const { openTab } = useWorkspace()
  const columns: Column<SupplierRow>[] = [
    { header: 'Supplier', sortField: 'supplier_name', render: (r) => <strong>{text(r.supplier_name ?? r.name)}</strong> },
    { header: 'Group', sortField: 'supplier_group', render: (r) => text(r.supplier_group) },
    { header: 'Country', render: (r) => text(r.country) },
    { header: 'Status', render: (r) => (r.disabled ? <Badge tone="warning">Disabled</Badge> : <Badge tone="success">Active</Badge>) },
  ]
  return <ListPage title="Suppliers" subtitle="Companies you buy from" searchPlaceholder="Search supplier" columns={columns} defaultSort={supplierSpec.defaultSort} fetch={listWith(supplierSpec)} rowKey={(r) => r.name} onOpen={(r) => openTab(recordPath('Supplier', r.name))} emptyTitle="No suppliers" emptyHint="Suppliers appear here once created in ERPNext." />
}

export function GoodsReceipts() {
  const { openTab } = useWorkspace()
  const columns: Column<PurchaseReceiptRow>[] = [
    { header: 'Receipt', sortField: 'name', render: (r) => <strong>{r.name}</strong> },
    { header: 'Supplier', render: (r) => text(r.supplier_name ?? r.supplier) },
    { header: 'Date', sortField: 'posting_date', render: (r) => date(r.posting_date) },
    { header: 'Value (incl. GST)', sortField: 'grand_total', align: 'right', render: (r) => money(r.grand_total) },
    { header: 'Status', sortField: 'status', render: (r) => <Badge>{text(r.status)}</Badge> },
  ]
  return <ListPage title="Goods receipts" subtitle="Stock received from suppliers" searchPlaceholder="Search receipt or supplier" columns={columns} defaultSort={purchaseReceiptSpec.defaultSort} fetch={withFilters(listWith(purchaseReceiptSpec), [['docstatus', '<', 2]])} rowKey={(r) => r.name} onOpen={(r) => openTab(recordPath('Purchase Receipt', r.name))} emptyTitle="No goods receipts" emptyHint="Receipts against purchase orders appear here." />
}

export function Payables() {
  const { openTab } = useWorkspace()
  const view = useSearchParams()[0].get('view') ?? ''
  const filters: FilterTuple[] = view === 'outstanding' ? [['docstatus', '=', 1], ['outstanding_amount', '>', 0]] : view === 'draft' ? [['docstatus', '=', 0]] : [['docstatus', '<', 2]]
  const columns: Column<PurchaseInvoiceRow>[] = [
    { header: 'Supplier invoice', sortField: 'name', render: (r) => <strong>{r.name}</strong> },
    { header: 'Supplier', render: (r) => text(r.supplier_name ?? r.supplier) },
    { header: 'Date', sortField: 'posting_date', render: (r) => date(r.posting_date) },
    { header: 'Due', sortField: 'due_date', render: (r) => date(r.due_date) },
    { header: 'Total', sortField: 'grand_total', align: 'right', render: (r) => money(r.grand_total) },
    { header: 'Outstanding', sortField: 'outstanding_amount', align: 'right', render: (r) => money(r.outstanding_amount) },
    { header: 'Status', sortField: 'status', render: (r) => <Badge>{text(r.status)}</Badge> },
  ]
  return <ListPage key={view} title="Supplier invoices" subtitle={view === 'outstanding' ? 'Unpaid supplier invoices' : view === 'draft' ? 'Drafts' : 'All supplier invoices (cancelled hidden)'} searchPlaceholder="Search invoice or supplier" columns={columns} defaultSort={purchaseInvoiceSpec.defaultSort} fetch={withFilters(listWith(purchaseInvoiceSpec), filters)} rowKey={(r) => r.name} onOpen={(r) => openTab(recordPath('Purchase Invoice', r.name))} emptyTitle="No supplier invoices" emptyHint="Supplier invoices appear here once submitted." />
}

export function Payments() {
  const { openTab } = useWorkspace()
  const columns: Column<PaymentRow>[] = [
    { header: 'Payment', sortField: 'name', render: (r) => <strong>{r.name}</strong> },
    { header: 'Type', render: (r) => text(r.payment_type) },
    { header: 'Party', render: (r) => text(r.party_name ?? r.party) },
    { header: 'Date', sortField: 'posting_date', render: (r) => date(r.posting_date) },
    { header: 'Mode', render: (r) => text(r.mode_of_payment) },
    { header: 'Amount', sortField: 'paid_amount', align: 'right', render: (r) => money(r.paid_amount) },
    { header: 'Status', sortField: 'status', render: (r) => <Badge tone={r.docstatus === 2 ? 'danger' : r.docstatus === 0 ? 'warning' : 'success'}>{text(r.status)}</Badge> },
  ]
  return <ListPage title="Payments" subtitle="Money received and paid" searchPlaceholder="Search payment or party" columns={columns} defaultSort={paymentSpec.defaultSort} fetch={listWith(paymentSpec)} rowKey={(r) => r.name} onOpen={(r) => openTab(recordPath('Payment Entry', r.name))} emptyTitle="No payments" emptyHint="Payment entries appear here." />
}

export function SerialUnits() {
  const { openTab } = useWorkspace()
  const columns: Column<SerialRow>[] = [
    { header: 'Serial number', sortField: 'name', render: (r) => <strong>{r.name}</strong> },
    { header: 'Item', sortField: 'item_code', render: (r) => text(r.item_code) },
    { header: 'Description', render: (r) => text(r.item_name) },
    { header: 'Warehouse', render: (r) => text(r.warehouse) },
    { header: 'Status', sortField: 'status', render: (r) => <Badge tone={r.status === 'Active' ? 'success' : r.status === 'Delivered' ? 'info' : 'neutral'}>{text(r.status)}</Badge> },
  ]
  return <ListPage title="Serialized units" subtitle="Every individually tracked unit, from the stock ledger" searchPlaceholder="Search serial, item or warehouse" columns={columns} defaultSort={serialSpec.defaultSort} fetch={listWith(serialSpec)} rowKey={(r) => r.name} onOpen={(r) => openTab(recordPath('Serial No', r.name))} emptyTitle="No serial numbers" emptyHint="Serial numbers appear when serial-tracked stock is received." />
}

export function StockMovements() {
  const { openTab } = useWorkspace()
  const columns: Column<StockMoveRow>[] = [
    { header: 'Date', sortField: 'posting_date', render: (r) => `${date(r.posting_date)} ${r.posting_time?.slice(0, 5) ?? ''}` },
    { header: 'Item', sortField: 'item_code', render: (r) => <strong>{text(r.item_code)}</strong> },
    { header: 'Warehouse', sortField: 'warehouse', render: (r) => text(r.warehouse) },
    { header: 'In / out', align: 'right', render: (r) => <span className={(r.actual_qty ?? 0) < 0 ? 'down' : 'up'}>{(r.actual_qty ?? 0) > 0 ? '+' : ''}{qty(r.actual_qty)}</span> },
    { header: 'Balance after', align: 'right', render: (r) => qty(r.qty_after_transaction) },
    { header: 'Document', render: (r) => `${text(r.voucher_type)} ${r.voucher_no ?? ''}` },
  ]
  return <ListPage title="Stock movements" subtitle="The stock ledger: every quantity in or out, newest first" searchPlaceholder="Search item, warehouse or document" columns={columns} defaultSort={stockMoveSpec.defaultSort} fetch={withFilters(listWith(stockMoveSpec), [['is_cancelled', '=', 0]])} rowKey={(r) => r.name} onOpen={(r) => r.item_code && openTab(recordPath('Item', r.item_code))} emptyTitle="No stock movements" emptyHint="Receipts, deliveries and transfers appear here." />
}

export function MyTasks() {
  const { state } = useAuth()
  const { openTab } = useWorkspace()
  const me = state.status === 'signed-in' ? state.user.email : ''
  const columns: Column<TodoRow>[] = [
    { header: 'Task', render: (r) => <span>{text((r.description ?? '').replace(/<[^>]*>/g, ''))}</span> },
    { header: 'Due', sortField: 'date', render: (r) => date(r.date) },
    { header: 'Priority', sortField: 'priority', render: (r) => <Badge tone={r.priority === 'High' ? 'danger' : r.priority === 'Medium' ? 'warning' : 'neutral'}>{text(r.priority)}</Badge> },
    { header: 'About', render: (r) => (r.reference_type && r.reference_name ? `${r.reference_type} ${r.reference_name}` : '—') },
    { header: 'Status', sortField: 'status', render: (r) => <Badge>{text(r.status)}</Badge> },
  ]
  return <ListPage title="My tasks" subtitle="Open tasks assigned to you" searchPlaceholder="Search tasks" columns={columns} defaultSort={todoSpec.defaultSort} fetch={withFilters(listWith(todoSpec), [['allocated_to', '=', me], ['status', '=', 'Open']])} rowKey={(r) => r.name} onOpen={(r) => r.reference_type && r.reference_name && openTab(recordPath(r.reference_type, r.reference_name))} emptyTitle="No open tasks" emptyHint="Tasks assigned to you in ERPNext appear here." />
}

export function Notifications() {
  const { openTab } = useWorkspace()
  const columns: Column<NotificationRow>[] = [
    { header: 'Notification', render: (r) => <span className={r.read ? '' : 'font-semibold'}>{text((r.subject ?? '').replace(/<[^>]*>/g, ''))}</span> },
    { header: 'Type', render: (r) => text(r.type) },
    { header: 'About', render: (r) => (r.document_type ? `${r.document_type} ${r.document_name ?? ''}` : '—') },
    { header: 'When', sortField: 'creation', render: (r) => date(r.creation) },
  ]
  return <ListPage title="Notifications" subtitle="Messages from ERPNext addressed to you" searchPlaceholder="Search notifications" columns={columns} defaultSort={notificationSpec.defaultSort} fetch={listWith(notificationSpec)} rowKey={(r) => r.name} onOpen={(r) => r.document_type && r.document_name && openTab(recordPath(r.document_type, r.document_name))} emptyTitle="No notifications" emptyHint="Assignments, mentions and alerts appear here." />
}

export function SettingsPage() {
  const { state, serverUrl } = useAuth()
  const { theme, toggle } = useTheme()
  const user = state.status === 'signed-in' ? state.user : null
  return (
    <section className="page">
      <PageHeader title="Settings" subtitle="Preferences for this computer. Company configuration stays in ERPNext and needs administrator rights." />
      <div className="panel">
        <h2>Appearance</h2>
        <p className="muted">Theme: {theme === 'dark' ? 'Dark' : 'Light'}</p>
        <button className="btn" onClick={toggle}>Switch to {theme === 'dark' ? 'light' : 'dark'} theme</button>
      </div>
      <div className="panel">
        <h2>Account</h2>
        <p>{user?.fullName} · {user?.email}</p>
        <p className="muted">Server: {serverUrl}</p>
        <p className="muted small">Open tabs are remembered on this computer for your account only (their addresses, not their contents) and are cleared when you sign out.</p>
      </div>
    </section>
  )
}
