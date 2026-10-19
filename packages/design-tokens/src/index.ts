/**
 * Design tokens shared by every Monika Engineers client. The desktop app consumes `tokens.css`;
 * the React Native app will consume this object. A test keeps the two in step.
 * Original palette and scale (not derived from any third-party product).
 */
export const tokens = {
  color: {
    brand: '#1d4f91',
    brandHover: '#173f74',
    brandSoft: '#eaf1fb',
    bg: '#f5f6f8',
    surface: '#ffffff',
    surfaceMuted: '#f2f4f7',
    border: '#e4e7ec',
    text: '#101828',
    textMuted: '#475467',
    textSubtle: '#667085',
    success: '#067647',
    successSoft: '#ecfdf3',
    warning: '#b54708',
    warningSoft: '#fffaeb',
    danger: '#b42318',
    dangerSoft: '#fef3f2',
    info: '#175cd3',
    infoSoft: '#eff8ff',
  },
  radius: { sm: '4px', md: '8px', lg: '12px' },
  space: { xs: '4px', sm: '8px', md: '12px', lg: '16px', xl: '24px' },
  font: { family: "'Segoe UI Variable', 'Segoe UI', system-ui, sans-serif", size: { sm: '12px', md: '13px', lg: '15px', xl: '20px' } },
} as const

export type Tokens = typeof tokens

const kebab = (s: string) => s.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)

/** CSS custom properties for the web-based clients. */
export function toCssVariables(t: Tokens = tokens): string {
  const lines: string[] = []
  for (const [k, v] of Object.entries(t.color)) lines.push(`  --mk-color-${kebab(k)}: ${v};`)
  for (const [k, v] of Object.entries(t.radius)) lines.push(`  --mk-radius-${k}: ${v};`)
  for (const [k, v] of Object.entries(t.space)) lines.push(`  --mk-space-${k}: ${v};`)
  lines.push(`  --mk-font-family: ${t.font.family};`)
  for (const [k, v] of Object.entries(t.font.size)) lines.push(`  --mk-font-size-${k}: ${v};`)
  return `:root {\n${lines.join('\n')}\n}\n`
}
