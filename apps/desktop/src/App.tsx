import { HashRouter, Navigate, Route, Routes, useParams } from 'react-router-dom'
import { useAuth } from './auth'
import { Customers, Enquiries, Opportunities, Products } from './pages/Lists'
import { DeliveryNotes, PurchaseOrders, Quotations, Requirements, SalesInvoices, SalesOrders } from './pages/Documents'
import { GoodsReceipts, MyTasks, Notifications, Payables, Payments, SerialUnits, SettingsPage, StockMovements, Suppliers } from './pages/Modules'
import { CustomerDetail } from './pages/CustomerDetail'
import { Dashboard } from './pages/Dashboard'
import { Login } from './pages/Login'
import { RecordPage } from './pages/Record'
import { QuotationWorkspace } from './pages/QuotationWorkspace'
import { SalesOverview } from './pages/SalesOverview'
import { InventoryOverview, StockWork } from './pages/Inventory'
import { NewRequirement, PurchaseOrderWorkspace, PurchasingOverview, SupplierForm } from './pages/Purchasing'
import { FinanceOverview, ReportPage } from './pages/Finance'
import { PeopleAndAccess } from './pages/People'
import { NewEnquiry, PossibleDuplicates } from './pages/Enquiries'
import { AppShell } from './shell/AppShell'
import { WorkspaceProvider } from './workspace'
import { Loading } from './ui'

/** Record tabs: documents with their own editor, everything else on the generic record page. */
function RecordRoute() {
  const p = useParams()
  const doctype = decodeURIComponent(p['doctype'] ?? '')
  const isNew = p['name'] === 'new'
  if (doctype === 'Purchase Order') return <PurchaseOrderWorkspace />
  if (doctype === 'Material Request' && isNew) return <NewRequirement />
  if (doctype === 'Supplier' && isNew) return <SupplierForm />
  if (doctype === 'CRM Lead' && isNew) return <NewEnquiry />
  return <RecordPage />
}

function Workspace() {
  return (
    <Routes>
      <Route path="/" element={<Dashboard />} />
      <Route path="/tasks" element={<MyTasks />} />
      <Route path="/notifications" element={<Notifications />} />
      <Route path="/enquiries" element={<Enquiries />} />
      <Route path="/opportunities" element={<Opportunities />} />
      <Route path="/customers" element={<Customers />} />
      <Route path="/customers/:name" element={<CustomerDetail />} />
      <Route path="/sales" element={<SalesOverview />} />
      <Route path="/quotations" element={<Quotations />} />
      <Route path="/orders" element={<SalesOrders />} />
      <Route path="/delivery-notes" element={<DeliveryNotes />} />
      <Route path="/inventory" element={<InventoryOverview />} />
      <Route path="/receive/:name" element={<StockWork kind="receive" />} />
      <Route path="/dispatch/:name" element={<StockWork kind="dispatch" />} />
      <Route path="/products" element={<Products />} />
      <Route path="/serials" element={<SerialUnits />} />
      <Route path="/stock-moves" element={<StockMovements />} />
      <Route path="/purchasing" element={<PurchasingOverview />} />
      <Route path="/requirements" element={<Requirements />} />
      <Route path="/suppliers" element={<Suppliers />} />
      <Route path="/suppliers/:name/edit" element={<SupplierForm />} />
      <Route path="/finance" element={<FinanceOverview />} />
      <Route path="/reports/:key" element={<ReportPage />} />
      <Route path="/purchase-orders" element={<PurchaseOrders />} />
      <Route path="/receipts" element={<GoodsReceipts />} />
      <Route path="/invoices" element={<SalesInvoices />} />
      <Route path="/payments" element={<Payments />} />
      <Route path="/payables" element={<Payables />} />
      <Route path="/people" element={<PeopleAndAccess />} />
      <Route path="/duplicates" element={<PossibleDuplicates />} />
      <Route path="/settings" element={<SettingsPage />} />
      <Route path="/r/Quotation/:name" element={<QuotationWorkspace />} />
      <Route path="/r/:doctype/:name" element={<RecordRoute />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export function App() {
  const { state, serverUrl } = useAuth()
  if (state.status === 'restoring') return <main className="login"><Loading label="Starting…" /></main>
  if (state.status !== 'signed-in') return <Login />
  return (
    <HashRouter>
      <WorkspaceProvider key={state.user.email} user={state.user.email} server={serverUrl}>
        <AppShell>
          <Workspace />
        </AppShell>
      </WorkspaceProvider>
    </HashRouter>
  )
}
