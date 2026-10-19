import { useState } from 'react'

/** Small dependency-free charts. One hue for magnitude; value and label text stay in normal text colours. */

export interface Bar {
  label: string
  value: number
}

export function BarChart({ data, format, height = 150 }: { data: Bar[]; format: (v: number) => string; height?: number }) {
  const [hover, setHover] = useState<number>()
  const max = Math.max(1, ...data.map((d) => d.value))
  const w = 100 / Math.max(1, data.length)
  const active = hover === undefined ? undefined : data[hover]
  return (
    <div className="chart" role="img" aria-label={`Bar chart, ${data.length} days. ${active ? `${active.label}: ${format(active.value)}` : ''}`}>
      <div className="chart-readout">{active ? <><strong>{format(active.value)}</strong> <span className="muted">{active.label}</span></> : <span className="muted">Hover a bar for the day's figure</span>}</div>
      <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" style={{ width: '100%', height }} onMouseLeave={() => setHover(undefined)}>
        <line x1="0" x2="100" y1={height - 0.5} y2={height - 0.5} className="chart-axis" />
        {data.map((d, i) => {
          const h = d.value <= 0 ? 0 : Math.max(2, (d.value / max) * (height - 6))
          return (
            <g key={d.label} onMouseEnter={() => setHover(i)}>
              <rect x={i * w} y={0} width={w} height={height} fill="transparent" />
              {h > 0 && <rect x={i * w + w * 0.14} y={height - h} width={w * 0.72} height={h} rx="0.6" className={`bar${hover === i ? ' active' : ''}`} />}
            </g>
          )
        })}
      </svg>
      <div className="chart-ends muted">
        <span>{data[0]?.label}</span>
        <span>{data[data.length - 1]?.label}</span>
      </div>
    </div>
  )
}

/** Horizontal bars with the figure written next to each (no colour-only meaning). */
export function HBars({ rows, format, empty = 'Nothing to show.' }: { rows: { label: string; value: number; sub?: string }[]; format: (v: number) => string; empty?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  if (rows.length === 0) return <p className="muted small">{empty}</p>
  return (
    <ul className="hbars">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="hbar-top">
            <span className="hbar-label" title={r.label}>{r.label}</span>
            <span className="hbar-value">{format(r.value)}</span>
          </div>
          <div className="hbar-track" aria-hidden><div className="hbar-fill" style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} /></div>
          {r.sub && <div className="muted small">{r.sub}</div>}
        </li>
      ))}
    </ul>
  )
}

/** Every calendar day of the period, with zero for days without sales. */
export function fillDays(from: string, to: string, daily: { date: string; total: number }[]): Bar[] {
  const byDate = new Map(daily.map((d) => [d.date, d.total]))
  const out: Bar[] = []
  const end = new Date(to + 'T00:00:00')
  for (let d = new Date(from + 'T00:00:00'); d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    out.push({ label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }), value: byDate.get(key) ?? 0 })
  }
  return out
}
