/**
 * The workspace tab model, kept free of React so it can be tested on its own.
 *
 * A tab is one place in the app (a module list, a dashboard or one business record) identified by its route.
 * Opening a record that already has a tab activates that tab instead of creating a duplicate. Only routes are kept:
 * a tab never holds record contents, and the page re-reads the record (with the user's permissions) when shown.
 */
export interface WorkspaceTab {
  id: string
  path: string // route inside the app, e.g. "/customers/Alpha%20Ltd" or "/orders?view=open"
  dirty?: boolean // the page has unsaved changes
}

export interface WorkspaceState {
  tabs: WorkspaceTab[]
  activeId: string
}

export const MAX_TABS = 15
export const HOME = '/'

let counter = 0
const newId = () => `t${Date.now().toString(36)}${(counter++).toString(36)}`

/** Same place = same tab: path plus query parameters in a stable order. */
export function tabKey(path: string): string {
  const [pathname = '/', search = ''] = path.split('?')
  const params = new URLSearchParams(search)
  const sorted = [...params.entries()].sort(([a], [b]) => a.localeCompare(b))
  const q = new URLSearchParams(sorted).toString()
  return decodeURIComponent(pathname) + (q ? `?${q}` : '')
}

export function initialState(path = HOME): WorkspaceState {
  const id = newId()
  return { tabs: [{ id, path }], activeId: id }
}

export const activeTab = (s: WorkspaceState): WorkspaceTab => s.tabs.find((t) => t.id === s.activeId) ?? s.tabs[0]!

/** Navigation inside the current tab (a sidebar module, a filter link). */
export function navigateActive(s: WorkspaceState, path: string): WorkspaceState {
  const current = activeTab(s)
  if (current.path === path) return s
  return { ...s, tabs: s.tabs.map((t) => (t.id === current.id ? { ...t, path } : t)) }
}

/**
 * Open a place in a tab of its own. If a tab already shows it, that tab becomes active.
 * When the limit is reached the place opens in the current tab instead, so the app never grows unbounded.
 */
export function openInTab(s: WorkspaceState, path: string): WorkspaceState {
  const key = tabKey(path)
  const existing = s.tabs.find((t) => tabKey(t.path) === key)
  if (existing) return { ...s, activeId: existing.id }
  if (s.tabs.length >= MAX_TABS) return navigateActive(s, path)
  const tab = { id: newId(), path }
  const at = s.tabs.findIndex((t) => t.id === s.activeId) + 1
  return { tabs: [...s.tabs.slice(0, at), tab, ...s.tabs.slice(at)], activeId: tab.id }
}

export function activate(s: WorkspaceState, id: string): WorkspaceState {
  return s.tabs.some((t) => t.id === id) ? { ...s, activeId: id } : s
}

/** Closing the last tab leaves the dashboard open, like a browser that always has one tab. */
export function closeTab(s: WorkspaceState, id: string): WorkspaceState {
  const index = s.tabs.findIndex((t) => t.id === id)
  if (index < 0) return s
  const tabs = s.tabs.filter((t) => t.id !== id)
  if (tabs.length === 0) return initialState()
  if (s.activeId !== id) return { ...s, tabs }
  const next = tabs[Math.min(index, tabs.length - 1)]!
  return { tabs, activeId: next.id }
}

export function closeOthers(s: WorkspaceState, id: string): WorkspaceState {
  const keep = s.tabs.find((t) => t.id === id)
  return keep ? { tabs: [keep], activeId: keep.id } : s
}

export function closeToRight(s: WorkspaceState, id: string): WorkspaceState {
  const index = s.tabs.findIndex((t) => t.id === id)
  if (index < 0) return s
  const tabs = s.tabs.slice(0, index + 1)
  return { tabs, activeId: tabs.some((t) => t.id === s.activeId) ? s.activeId : id }
}

/** Reorder by dragging: accept only a permutation of the existing tabs. */
export function reorder(s: WorkspaceState, ids: string[]): WorkspaceState {
  if (ids.length !== s.tabs.length) return s
  const byId = new Map(s.tabs.map((t) => [t.id, t]))
  const tabs = ids.map((id) => byId.get(id)).filter((t): t is WorkspaceTab => !!t)
  return tabs.length === s.tabs.length ? { ...s, tabs } : s
}

export function setDirty(s: WorkspaceState, id: string, dirty: boolean): WorkspaceState {
  return { ...s, tabs: s.tabs.map((t) => (t.id === id ? { ...t, dirty } : t)) }
}

/** What may be written to storage: routes only, never page contents or unsaved edits. */
export function serialize(s: WorkspaceState): string {
  return JSON.stringify({ v: 1, tabs: s.tabs.map((t) => ({ id: t.id, path: t.path })), activeId: s.activeId })
}

/** Restores a saved workspace; anything unexpected yields a fresh workspace. */
export function deserialize(raw: string | null): WorkspaceState | null {
  if (!raw) return null
  try {
    const o = JSON.parse(raw) as { v?: number; tabs?: unknown; activeId?: unknown }
    if (o.v !== 1 || !Array.isArray(o.tabs) || typeof o.activeId !== 'string') return null
    const tabs = o.tabs
      .filter((t): t is { id: string; path: string } => typeof t?.id === 'string' && typeof t?.path === 'string' && t.path.startsWith('/'))
      .slice(0, MAX_TABS)
      .map((t) => ({ id: t.id, path: t.path }))
    if (tabs.length === 0) return null
    return { tabs, activeId: tabs.some((t) => t.id === o.activeId) ? o.activeId : tabs[0]!.id }
  } catch {
    return null
  }
}

/** Storage key per signed-in user and server, so one person's tabs never appear for another. */
export function storageKey(user: string, server: string): string {
  let h = 5381
  for (const ch of `${user}|${server}`) h = ((h << 5) + h + ch.charCodeAt(0)) | 0
  return `monika.workspace.v1.${(h >>> 0).toString(36)}`
}
