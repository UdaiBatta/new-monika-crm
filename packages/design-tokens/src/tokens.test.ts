import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { toCssVariables, tokens } from './index'

describe('design tokens', () => {
  it('the shipped tokens.css is exactly what the token object generates', () => {
    const shipped = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8')
    expect(shipped).toBe(toCssVariables())
  })
  it('keeps text readable on the main surfaces (WCAG AA 4.5:1)', () => {
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number]
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const ratio = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)
    expect(ratio(tokens.color.text, tokens.color.surface)).toBeGreaterThan(4.5)
    expect(ratio(tokens.color.textMuted, tokens.color.surface)).toBeGreaterThan(4.5)
    expect(ratio('#ffffff', tokens.color.brand)).toBeGreaterThan(4.5)
    expect(ratio(tokens.color.danger, tokens.color.dangerSoft)).toBeGreaterThan(4.5)
  })
})
