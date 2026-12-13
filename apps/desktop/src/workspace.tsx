import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import * as M from './workspace-model'

interface WorkspaceApi {
  memory: Map<string, unknown>
  state: M.WorkspaceState
  active: M.WorkspaceTab
  /** Go somewhere inside the current tab (sidebar modules, filters). */
  navigate(path: string): void
  /** Open a place in its own tab, re-using the tab if it is already open. */
  openTab(path: string): void
  activate(id: string): void
  close(id: string): void
  closeOthers(id: string): void
  closeToRight(id: string): void
  reorder(ids: string[]): void
  /** Pages with unsaved edits call this so closing the tab asks first. */
  setDirty(dirty: boolean): void
}

const Ctx = createContext<WorkspaceApi | null>(null)

export const useWorkspace = (): WorkspaceApi => {
  const v = useContext(Ctx)
  if (!v) throw new Error('useWorkspace outside WorkspaceProvider')
  return v
}

const read = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
const write = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    /* storage unavailable: the workspace simply is not restored next time */
  }
}

/** Removes a user's saved tabs (called on sign-out so the next person starts clean). */
export const forgetWorkspace = (user: string, server: string) => write(M.storageKey(user, server), null)

const pathOf = (l: { pathname: string; search: string }) => l.pathname + l.search

export function WorkspaceProvider({ user, server, children }: { user: string; server: string; children: ReactNode }) {
  const key = M.storageKey(user, server)
  const memory = useMemo(() => new Map<string, unknown>(), [key])
  const location = useLocation()
  const go = useNavigate()
  const [state, setState] = useState<M.WorkspaceState>(() => M.deserialize(read(key)) ?? M.initialState(pathOf(location)))
  const stateRef = useRef(state)
  useEffect(() => {
    const open = new Set(state.tabs.map(t => t.id))
    for (const k of memory.keys()) if (!open.has(k.split(':')[0]!)) memory.delete(k)
  }, [state.tabs, memory])
  stateRef.current = state

  // On start, show the restored active tab.
  useEffect(() => {
    const target = M.activeTab(stateRef.current).path
    if (target !== pathOf(location)) go(target, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Navigation that did not come from the tab bar (links, back/forward) belongs to the active tab.
  useEffect(() => {
    const p = pathOf(location)
    setState((s) => M.navigateActive(s, p))
  }, [location])

  // Persist routes only, shortly after changes.
  useEffect(() => {
    const t = setTimeout(() => write(key, M.serialize(state)), 300)
    return () => clearTimeout(t)
  }, [state, key])

  const here = useRef(pathOf(location))
  here.current = pathOf(location)

  const apply = useCallback(
    (next: M.WorkspaceState) => {
      setState(next)
      const target = M.activeTab(next).path
      if (target !== here.current) go(target)
    },
    [go],
  )

  const api = useMemo<WorkspaceApi>(() => {
    const s = () => stateRef.current
    const confirmClose = (ids: string[]) => {
      const dirty = s().tabs.filter((t) => ids.includes(t.id) && t.dirty)
      return dirty.length === 0 || window.confirm('A tab you are closing has unsaved changes. Close it anyway?')
    }
    return {
      memory,
      state,
      active: M.activeTab(state),
      navigate: (path) => {
        // a place already open in another tab is shown there instead of being opened twice
        const other = s().tabs.find((t) => t.id !== s().activeId && M.tabKey(t.path) === M.tabKey(path))
        if (other) apply(M.activate(s(), other.id))
        else go(path)
      },
      openTab: (path) => apply(M.openInTab(s(), path)),
      activate: (id) => apply(M.activate(s(), id)),
      close: (id) => confirmClose([id]) && apply(M.closeTab(s(), id)),
      closeOthers: (id) => confirmClose(s().tabs.filter((t) => t.id !== id).map((t) => t.id)) && apply(M.closeOthers(s(), id)),
      closeToRight: (id) => {
        const i = s().tabs.findIndex((t) => t.id === id)
        return confirmClose(s().tabs.slice(i + 1).map((t) => t.id)) && apply(M.closeToRight(s(), id))
      },
      reorder: (ids) => setState(M.reorder(s(), ids)),
      setDirty: (dirty) => setState(current => M.setDirty(current, state.activeId, dirty)),
    }
  }, [state, go, apply, memory])

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>
}

/** Per-tab view memory (search text, sort, page): kept in memory only, dropped when the app closes. */
export function useTabMemory<T>(name: string, initial: T): [T, (v: T) => void] {
  const { active, memory } = useWorkspace()
  const k = `${active.id}:${name}`
  const [value, setValue] = useState<T>(() => (memory.has(k) ? (memory.get(k) as T) : initial))
  const set = useCallback(
    (v: T) => {
      memory.set(k, v)
      setValue(v)
    },
    [k, memory],
  )
  return [value, set]
}

/** A link to a business record: opens (or re-activates) the record's own tab. */
export function RecordLink({ to, children, className }: { to: string; children: ReactNode; className?: string }) {
  const { openTab } = useWorkspace()
  const onClick = (e: MouseEvent) => {
    e.preventDefault()
    openTab(to)
  }
  return (
    <a href={`#${to}`} onClick={onClick} className={className}>
      {children}
    </a>
  )
}

export const recordPath = (doctype: string, name: string) => `/r/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`
