const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 })
const num = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 })

export const dash = '—'

export function money(v: number | null | undefined, currency?: string | null): string {
  if (v == null) return dash
  if (currency && currency !== 'INR') return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 2 }).format(v)
  return inr.format(v)
}

export const qty = (v: number | null | undefined): string => (v == null ? dash : num.format(v))

export const text = (v: string | null | undefined): string => (v && v.trim() ? v : dash)

/** Frappe sends `YYYY-MM-DD` or `YYYY-MM-DD HH:mm:ss(.ffffff)` in server time; show it as a plain date. */
export function date(v: string | null | undefined): string {
  if (!v) return dash
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v)
  if (!m) return v
  return new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

export const percent = (v: number | null | undefined): string => (v == null ? dash : `${Math.round(v)}%`)
