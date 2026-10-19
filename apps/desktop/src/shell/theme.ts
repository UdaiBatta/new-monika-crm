import { useCallback, useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'
const KEY = 'monika.theme'
const listeners = new Set<() => void>()

function stored(): Theme {
  try {
    return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

let current: Theme = stored()
const apply = () => document.documentElement.classList.toggle('dark', current === 'dark')
apply()

export function useTheme() {
  const theme = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => current,
  )
  const toggle = useCallback(() => {
    current = current === 'dark' ? 'light' : 'dark'
    try {
      localStorage.setItem(KEY, current)
    } catch {
      /* not remembered */
    }
    apply()
    listeners.forEach((l) => l())
  }, [])
  return { theme, toggle }
}
