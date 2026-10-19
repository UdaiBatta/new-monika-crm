import { Link } from 'react-router-dom'
import { loadDashboard, type DashboardMetrics, type Metric } from '@monika/domain'
import { useAuth } from '../auth'
import { money, qty } from '../format'
import { useAsync } from '../hooks'
import { ErrorPanel, Loading, PageHeader, describeError } from '../ui'

interface CardDef {
  key: keyof DashboardMetrics
  label: string
  to?: string
  show: (n: number) => string
}

const CARDS: CardDef[] = [
  { key: 'customers', label: 'Active customers', to: '/customers', show: (n) => n.toLocaleString('en-IN') },
  { key: 'openLeads', label: 'Open enquiries', to: '/enquiries', show: (n) => n.toLocaleString('en-IN') },
  { key: 'openDeals', label: 'Opportunities', to: '/opportunities', show: (n) => n.toLocaleString('en-IN') },
  { key: 'items', label: 'Active products', to: '/products', show: (n) => n.toLocaleString('en-IN') },
  { key: 'serialItems', label: 'Serial-tracked products', to: '/products', show: (n) => n.toLocaleString('en-IN') },
  { key: 'unitsOnHand', label: 'Units on hand (all warehouses)', show: qty },
  { key: 'receivables', label: 'Outstanding receivables', show: (n) => money(n) },
]

function Card({ def, metric }: { def: CardDef; metric: Metric<number> }) {
  const body = metric.ok ? (
    <span className="figure">{def.show(metric.value)}</span>
  ) : (
    <span className="figure-error" data-code={metric.error.code}>
      {describeError(metric.error).title}
    </span>
  )
  const inner = (
    <>
      <span className="label">{def.label}</span>
      {body}
    </>
  )
  return def.to && metric.ok ? (
    <Link className="card" to={def.to}>
      {inner}
    </Link>
  ) : (
    <div className="card">{inner}</div>
  )
}

export function Dashboard() {
  const { client, state } = useAuth()
  const [result, reload] = useAsync((signal) => loadDashboard(client, signal), [client])
  const name = state.status === 'signed-in' ? state.user.fullName || state.user.email : ''
  return (
    <section className="page">
      <PageHeader title="Dashboard" subtitle={name ? `Signed in as ${name}. Every figure is read live from the server.` : undefined} actions={<button className="btn" onClick={reload}>Refresh</button>} />
      {result.status === 'loading' && <Loading />}
      {result.status === 'error' && <ErrorPanel error={result.error} onRetry={reload} />}
      {result.status === 'ok' && (
        <div className="cards">
          {CARDS.map((def) => (
            <Card key={def.key} def={def} metric={result.data[def.key]} />
          ))}
        </div>
      )}
    </section>
  )
}
