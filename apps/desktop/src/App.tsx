import { HashRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './auth'
import { Customers, Enquiries, Opportunities, Products } from './pages/Lists'
import { CustomerDetail } from './pages/CustomerDetail'
import { Dashboard } from './pages/Dashboard'
import { Login } from './pages/Login'
import { Loading } from './ui'

const NAV = [
  { to: '/', label: 'Dashboard', icon: 'M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z' },
  { to: '/customers', label: 'Customers', icon: 'M16 11a4 4 0 1 0-8 0 4 4 0 0 0 8 0zM4 21a8 8 0 0 1 16 0z' },
  { to: '/enquiries', label: 'Enquiries', icon: 'M3 5h18v11H8l-5 4z' },
  { to: '/opportunities', label: 'Opportunities', icon: 'M3 17l6-6 4 4 8-9M15 6h6v6' },
  { to: '/products', label: 'Products & stock', icon: 'M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8' },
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
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => (isActive ? 'nav active' : 'nav')}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
                <path d={n.icon} />
              </svg>
              {n.label}
            </NavLink>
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
