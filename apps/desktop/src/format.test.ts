import { describe, expect, it } from 'vitest'
import { dash, date, money, percent, qty, text } from './format'

describe('format', () => {
  it('shows rupees with Indian digit grouping', () => {
    expect(money(1234567.5)).toBe('₹12,34,567.50')
    expect(money(null)).toBe(dash)
  })
  it('keeps a non-rupee currency as it is', () => {
    expect(money(10, 'USD')).toContain('10.00')
    expect(money(10, 'USD')).not.toContain('₹')
  })
  it('formats Frappe dates and timestamps without shifting the day', () => {
    expect(date('2026-10-19')).toBe('19 Oct 2026')
    expect(date('2026-10-19 23:59:59.123456')).toBe('19 Oct 2026')
    expect(date(null)).toBe(dash)
  })
  it('shows a dash for missing values', () => {
    expect(text('')).toBe(dash)
    expect(text('  ')).toBe(dash)
    expect(qty(undefined)).toBe(dash)
    expect(percent(null)).toBe(dash)
    expect(percent(66.6)).toBe('67%')
  })
})
