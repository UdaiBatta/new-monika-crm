import { HashRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './auth'
import { Customers, Enquiries, Opportunities, Products } from './pages/Lists'
import { DeliveryNotes, PurchaseOrders, Quotations, SalesInvoices, SalesOrders } from './pages/Documents'
import { CustomerDetail } from './pages/CustomerDetail'
import { Dashboard } from './pages/Dashboard'
import { Login } from './pages/Login'
import { Loading } from './ui'

const NAV: { section?: string; items: { to: string; label: string; icon: string }[] }[] = [
  { items: [{ to: '/', label: 'Overview', icon: 'M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z' }] },
  {
    section: 'CRM',
    items: [
      { to: '/enquiries', label: 'Enquiries', icon: 'M3 5h18v11H8l-5 4z' },
      { to: '/opportunities', label: 'Opportunities', icon: 'M3 17l6-6 4 4 8-9M15 6h6v6' },
      { to: '/customers', label: 'Customers', icon: 'M16 11a4 4 0 1 0-8 0 4 4 0 0 0 8 0zM4 21a8 8 0 0 1 16 0z' },
    ],
  },
  {
    section: 'Sales',
    items: [
      { to: '/quotations', label: 'Quotations', icon: 'M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7' },
      { to: '/orders', label: 'Sales orders', icon: 'M4 4h16v16H4zM4 9h16M9 4v16' },
      { to: '/delivery-notes', label: 'Deliveries', icon: 'M2 6h12v10H2zM14 9h4l4 3v4h-8M6 19a1 1 0 1 0 0-.01M18 19a1 1 0 1 0 0-.01' },
    ],
  },
  { section: 'Inventory', items: [{ to: '/products', label: 'Products & stock', icon: 'M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8' }] },
  { section: 'Purchasing', items: [{ to: '/purchase-orders', label: 'Purchase orders', icon: 'M6 6h15l-2 9H8zM6 6L5 3H2M9 20a1 1 0 1 0 0-.01M18 20a1 1 0 1 0 0-.01' }] },
  { section: 'Finance', items: [{ to: '/invoices', label: 'Sales invoices', icon: 'M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6' }] },
]

function Shell() {
  const { state, signOut, serverUrl } = useAuth()
  if (state.status !== 'signed-in') return null
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <span className="brand-mark small" aria-hidden>M</span> Monika Engineers
        </div>
        <nav aria-label="Main">
          {NAV.map((g, gi) => (
            <div className="nav-group" key={gi}>
              {g.section && <div className="nav-section">{g.section}</div>}
              {g.items.map((n) => (
                <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => (isActive ? 'nav active' : 'nav')}>
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
                    <path d={n.icon} />
                  </svg>
                  {n.label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="user" title={state.user.email}>
            <strong>{state.user.fullName || state.user.email}</strong>
            <span className="muted">{state.user.email}</span>
            <span className="muted small">{serverUrl}</span>
          </div>
          <button className="btn" onClick={() => void signOut()}>Sign out</button>
        </div>
      </aside>
      <main className="content">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/customers" element={<Customers />} />
          <Route path="/customers/:name" element={<CustomerDetail />} />
          <Route path="/enquiries" element={<Enquiries />} />
          <Route path="/opportunities" element={<Opportunities />} />
          <Route path="/products" element={<Products />} />
          <Route path="/quotations" element={<Quotations />} />
          <Route path="/orders" element={<SalesOrders />} />
          <Route path="/delivery-notes" element={<DeliveryNotes />} />
          <Route path="/purchase-orders" element={<PurchaseOrders />} />
          <Route path="/invoices" element={<SalesInvoices />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  )
}

export function App() {
  const { state } = useAuth()
  if (state.status === 'restoring') return <main className="login"><Loading label="Starting…" /></main>
  if (state.status !== 'signed-in') return <Login />
  return (
    <HashRouter>
      <Shell />
    </HashRouter>
  )
}
