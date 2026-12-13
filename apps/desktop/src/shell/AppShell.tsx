import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { AnimatePresence, Reorder, motion } from 'framer-motion'
import { ChevronRight, LogOut, Moon, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Plus, Search, Sun, X } from 'lucide-react'
import { useAuth } from '@/auth'
import { cn } from '@/lib/utils'
import { NAV, describe, moduleOf, type NavItem } from '@/routes'
import { forgetWorkspace, useWorkspace } from '@/workspace'
import type { WorkspaceTab } from '@/workspace-model'
import { Button } from '@/components/ui/button'
import {
  Avatar, ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger, DropdownMenu, DropdownMenuContent,
  DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from '@/components/ui/menus'
import { PageErrorBoundary } from './PageErrorBoundary'
import { QuickSearch } from './QuickSearch'
import { useNavPermissions } from './permissions'
import { useTheme } from './theme'
import { Guide, guideKey } from './Guide'

// Adapted from docs/reference/Pasted-text-3-sidebar-with-chrome-like-tabs.txt (SidebarWithTabs): dark sidebar,
// Chrome-like tabs and a rounded workspace. Changes from the reference: tabs are real workspace places (routes and
// records), the sidebar collapses only by an explicit control (remembered), the close button is a real button,
// "new tab" is a keyboard-usable menu instead of a hover card, and only modules the user may read are listed.

const SIDEBAR_KEY = 'monika.sidebar.collapsed'
const spring = { type: 'spring', stiffness: 320, damping: 32 } as const

function readCollapsed() {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === '1'
  } catch {
    return false
  }
}

function SidebarItem({ item, active, collapsed, onOpen }: { item: NavItem; active: boolean; collapsed: boolean; onOpen: (item: NavItem, newTab: boolean) => void }) {
  const click = (e: MouseEvent) => {
    e.preventDefault()
    onOpen(item, e.ctrlKey || e.metaKey || e.button === 1)
  }
  const link = (
    <a
      href={`#${item.path}`}
      data-guide-nav={item.path}
      onClick={click}
      onAuxClick={(e) => e.button === 1 && click(e)}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'relative flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] no-underline transition-colors duration-150 outline-none hover:no-underline focus-visible:ring-2 focus-visible:ring-sidebar-ring',
        active ? 'bg-sidebar-accent text-sidebar-accent-foreground' : 'text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
        collapsed && 'justify-center px-0',
      )}
    >
      {active && !collapsed && <motion.span layoutId="activeNavIndicator" className="absolute top-1/2 left-0 h-5 w-1 -translate-y-1/2 rounded-r-full bg-sidebar-primary" transition={spring} />}
      <item.icon className={cn('size-[18px] shrink-0', active ? 'text-sidebar-accent-foreground' : 'text-sidebar-muted')} aria-hidden />
      {!collapsed && <span className="truncate font-medium">{item.label}</span>}
    </a>
  )
  if (!collapsed) return link
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{item.label}</TooltipContent>
    </Tooltip>
  )
}

function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const { state, signOut, serverUrl } = useAuth()
  const ws = useWorkspace()
  const allowed = useNavPermissions()
  const { theme, toggle } = useTheme()
  const current = moduleOf(ws.active.path)
  const user = state.status === 'signed-in' ? state.user : { email: '', fullName: '' }
  const open = (item: NavItem, newTab: boolean) => (newTab || ws.active.dirty ? ws.openTab(item.path) : ws.navigate(item.path))

  return (
    <motion.aside initial={false} animate={{ width: collapsed ? 64 : 240 }} transition={spring} className="flex shrink-0 flex-col overflow-clip bg-sidebar text-sidebar-foreground" aria-label="Main navigation">
      <div className={cn('flex h-[52px] shrink-0 items-center border-b border-sidebar-border px-3', collapsed ? 'justify-center' : 'justify-between')}>
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary text-sm font-bold text-white">M</div>
          {!collapsed && <span className="truncate text-sm font-semibold tracking-tight">Monika Engineers</span>}
        </div>
        {!collapsed && (
          <Button variant="ghost" size="icon" onClick={onToggle} aria-label="Collapse sidebar" className="size-8 text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground">
            <PanelLeftClose />
          </Button>
        )}
      </div>
      {collapsed && (
        <div className="flex justify-center border-b border-sidebar-border py-2">
          <Button variant="ghost" size="icon" onClick={onToggle} aria-label="Expand sidebar" className="size-8 text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground">
            <PanelLeftOpen />
          </Button>
        </div>
      )}

      <nav className="scrollbar-hide flex-1 overflow-y-auto px-3 py-3">
        {NAV.map((section) => {
          const items = section.items.filter((i) => !i.doctype || allowed(i.doctype))
          if (items.length === 0) return null
          return (
            <div key={section.label} className="mb-3">
              {collapsed ? <div className="mx-2 mb-2 h-px bg-sidebar-border" /> : <div className="px-3 pb-1 text-[11px] font-semibold tracking-wider text-sidebar-muted/70 uppercase">{section.label}</div>}
              <div className="flex flex-col gap-0.5">
                {items.map((item) => (
                  <SidebarItem key={item.path} item={item} active={current === item.path} collapsed={collapsed} onOpen={open} />
                ))}
              </div>
            </div>
          )
        })}
      </nav>

      <div className="shrink-0 border-t border-sidebar-border p-3">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className={cn('flex w-full items-center gap-3 rounded-lg p-2 text-left outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring', collapsed && 'justify-center p-1')} aria-label="Account menu">
              <Avatar name={user.fullName || user.email} />
              {!collapsed && (
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium">{user.fullName || user.email}</span>
                  <span className="block truncate text-[11px] text-sidebar-muted">{user.email}</span>
                </span>
              )}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-60">
            <DropdownMenuLabel>{user.email}</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => ws.openTab('/settings')}>Settings</DropdownMenuItem>
            <DropdownMenuItem onSelect={toggle}>{theme === 'dark' ? <Sun /> : <Moon />} {theme === 'dark' ? 'Light theme' : 'Dark theme'}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => { forgetWorkspace(user.email, serverUrl); void signOut() }} className="text-danger">
              <LogOut /> Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </motion.aside>
  )
}

function TabView({ tab, active, index, count, hasRightNeighborActive }: { tab: WorkspaceTab; active: boolean; index: number; count: number; hasRightNeighborActive: boolean }) {
  const ws = useWorkspace()
  const place = describe(tab.path)
  const Icon = place.icon
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (active) ref.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [active])

  const onKeyDown = (e: KeyboardEvent) => {
    const tabs = (e.currentTarget.closest('[role="tablist"]')?.querySelectorAll<HTMLElement>('[role="tab"]')) ?? []
    const i = [...tabs].indexOf(e.currentTarget as HTMLElement)
    if (e.key === 'ArrowRight') tabs[Math.min(i + 1, tabs.length - 1)]?.focus()
    else if (e.key === 'ArrowLeft') tabs[Math.max(i - 1, 0)]?.focus()
    else if (e.key === 'Enter' || e.key === ' ') ws.activate(tab.id)
    else if (e.key === 'Delete') ws.close(tab.id)
    else return
    e.preventDefault()
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          ref={ref}
          role="tab"
          aria-selected={active}
          tabIndex={active ? 0 : -1}
          title={place.title}
          onClick={() => ws.activate(tab.id)}
          onAuxClick={(e) => e.button === 1 && ws.close(tab.id)}
          onKeyDown={onKeyDown}
          className={cn(
            'group relative flex min-w-[140px] max-w-[240px] cursor-pointer items-center gap-2 px-3.5 py-2 text-[13px] outline-none select-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
            active ? 'text-foreground' : 'text-sidebar-muted hover:text-sidebar-foreground',
          )}
        >
          {active && (
            <motion.div className="absolute inset-0 rounded-t-xl bg-background" layoutId="activeTabBg" transition={{ type: 'spring', bounce: 0.15, duration: 0.35 }}>
              <div className="absolute bottom-0 -left-3 size-3 overflow-hidden">
                <div className="absolute inset-0 bg-background" />
                <div className="absolute right-0 bottom-0 size-6 rounded-full bg-sidebar" />
              </div>
              <div className="absolute -right-3 bottom-0 size-3 overflow-hidden">
                <div className="absolute inset-0 bg-background" />
                <div className="absolute bottom-0 left-0 size-6 rounded-full bg-sidebar" />
              </div>
            </motion.div>
          )}
          <span className="relative flex min-w-0 flex-1 items-center gap-2">
            <Icon className="size-4 shrink-0" aria-hidden />
            <span className="truncate font-medium">{place.title}</span>
            {tab.dirty && <span className="size-1.5 shrink-0 rounded-full bg-warning" aria-label="Unsaved changes" />}
            <button
              type="button"
              aria-label={`Close ${place.title}`}
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation()
                ws.close(tab.id)
              }}
              className={cn(
                'flex size-5 shrink-0 items-center justify-center rounded-full transition-colors',
                active ? 'text-muted-foreground hover:bg-muted hover:text-foreground' : 'opacity-0 group-hover:opacity-100 hover:bg-sidebar-accent',
              )}
            >
              <X className="size-3" />
            </button>
          </span>
          {!active && !hasRightNeighborActive && <span className="absolute top-1/2 right-0 h-4 w-px -translate-y-1/2 bg-sidebar-border" />}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-52">
        <ContextMenuItem onSelect={() => ws.close(tab.id)}>Close tab</ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => ws.closeOthers(tab.id)} disabled={count < 2}>Close other tabs</ContextMenuItem>
        <ContextMenuItem onSelect={() => ws.closeToRight(tab.id)} disabled={index === count - 1}>
          <ChevronRight /> Close tabs to the right
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

function TabStrip() {
  const ws = useWorkspace()
  const allowed = useNavPermissions()
  const { tabs, activeId } = ws.state
  const ids = useMemo(() => tabs.map((t) => t.id), [tabs])
  return (
    <div className="flex items-end bg-sidebar pt-2">
      <div className="scrollbar-hide flex flex-1 items-end overflow-x-auto">
        <Reorder.Group as="div" axis="x" values={ids} onReorder={ws.reorder} className="flex items-end" role="tablist" aria-label="Open tabs">
          <AnimatePresence initial={false}>
            {tabs.map((tab, i) => (
              <Reorder.Item
                key={tab.id}
                value={tab.id}
                as="div"
                initial={{ opacity: 0, width: 0 }}
                animate={{ opacity: 1, width: 'auto' }}
                exit={{ opacity: 0, width: 0 }}
                transition={{ duration: 0.18 }}
                className="relative shrink-0"
                style={{ zIndex: tab.id === activeId ? 10 : 1 }}
              >
                <TabView tab={tab} active={tab.id === activeId} index={i} count={tabs.length} hasRightNeighborActive={tabs[i + 1]?.id === activeId} />
              </Reorder.Item>
            ))}
          </AnimatePresence>
        </Reorder.Group>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="mb-0.5 ml-1 flex size-8 shrink-0 items-center justify-center rounded-md text-sidebar-muted outline-none hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring" aria-label="Open a new tab">
              <Plus className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-[70vh] w-56 overflow-y-auto">
            <DropdownMenuLabel>Open in a new tab</DropdownMenuLabel>
            {NAV.flatMap((s) => s.items)
              .filter((i) => !i.doctype || allowed(i.doctype))
              .map((i) => (
                <DropdownMenuItem key={i.path} onSelect={() => ws.openTab(i.path)}>
                  <i.icon className="text-muted-foreground" /> {i.label}
                </DropdownMenuItem>
              ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className="mr-2 mb-0.5 flex size-8 shrink-0 items-center justify-center rounded-md text-sidebar-muted outline-none hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring" aria-label="Tab options">
            <MoreHorizontal className="size-5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuItem onSelect={() => ws.openTab('/')}><Plus /> New dashboard tab</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => ws.closeOthers(activeId)} disabled={tabs.length < 2}>Close other tabs</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

function TopBar({ onSearch }: { onSearch: () => void }) {
  const ws = useWorkspace()
  const { serverUrl, state } = useAuth()
  const place = describe(ws.active.path)
  const local = /^http:\/\/(127\.|localhost)/.test(serverUrl)
  return (
    <div className="flex h-12 shrink-0 items-center gap-3 border-b border-border px-5">
      <nav aria-label="Breadcrumb" className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px]">
        {place.crumbs.map((c, i) => (
          <span key={i} className="flex min-w-0 items-center gap-1.5">
            {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-fg-subtle" aria-hidden />}
            {c.path && i < place.crumbs.length - 1 ? (
              <button className="truncate text-muted-foreground hover:text-foreground" onClick={() => ws.navigate(c.path!)}>{c.label}</button>
            ) : (
              <span className={cn('truncate', i === place.crumbs.length - 1 ? 'font-medium text-foreground' : 'text-muted-foreground')}>{c.label}</span>
            )}
          </span>
        ))}
      </nav>
      {local && <span className="rounded-full border border-warning/40 bg-warning-soft px-2.5 py-0.5 text-sm font-medium text-warning" title={`Server: ${serverUrl}`}>Local · test data</span>}
      {state.status === 'signed-in' && <Guide accountKey={guideKey(state.user.email, serverUrl)} />}
      <button data-guide-search="" onClick={onSearch} className="flex h-8 w-64 items-center gap-2 rounded-md border border-border bg-muted px-2.5 text-[13px] text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
        <Search className="size-4" /> Search records…
        <kbd className="ml-auto rounded border border-border bg-background px-1.5 text-[11px]">Ctrl K</kbd>
      </button>
    </div>
  )
}

/** The desktop frame: sidebar, tabs, and the workspace that shows the active tab. */
export function AppShell({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const [searching, setSearching] = useState(false)
  const ws = useWorkspace()
  const first = ws.state.tabs[0]?.id === ws.state.activeId
  const scroller = useRef<HTMLDivElement>(null)
  const scrollMemory = useRef(new Map<string, number>())

  const toggle = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(SIDEBAR_KEY, c ? '0' : '1')
      } catch {
        /* preference not saved */
      }
      return !c
    })
  }

  // Keep each tab's scroll position while switching between tabs.
  useEffect(() => {
    const id = ws.state.activeId
    const el = scroller.current
    if (el) el.scrollTop = scrollMemory.current.get(id) ?? 0
    return () => {
      if (el) scrollMemory.current.set(id, el.scrollTop)
    }
  }, [ws.state.activeId])

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!e.ctrlKey || document.querySelector('[data-guide]')) return
      const k = e.key.toLowerCase()
      if (k === 'k') setSearching(true)
      else if (k === 'w') ws.close(ws.state.activeId)
      else if (k === 't') ws.openTab('/')
      else if (k === 'tab') {
        const { tabs, activeId } = ws.state
        const i = tabs.findIndex((t) => t.id === activeId)
        const next = tabs[(i + (e.shiftKey ? tabs.length - 1 : 1)) % tabs.length]
        if (next) ws.activate(next.id)
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ws])

  return (
    <TooltipProvider delayDuration={200}>
      <div className="flex h-screen w-full overflow-clip bg-sidebar">
        <Sidebar collapsed={collapsed} onToggle={toggle} />
        <div className="relative flex min-w-0 flex-1 flex-col overflow-clip">
          <TabStrip />
          {/* Let this flex item shrink below its content height so the workspace can scroll. */}
          <main className="min-h-0 flex-1 overflow-clip bg-sidebar pr-3 pb-3">
            <div className={cn('flex h-full flex-col overflow-clip rounded-b-2xl rounded-tr-2xl bg-background', !first && 'rounded-tl-2xl')}>
              <TopBar onSearch={() => setSearching(true)} />
              <div ref={scroller} className="workspace min-h-0 flex-1 overflow-auto" key={ws.state.activeId}>
                <PageErrorBoundary>{children}</PageErrorBoundary>
              </div>
            </div>
          </main>
        </div>
      </div>
      <QuickSearch open={searching} onOpenChange={setSearching} />
    </TooltipProvider>
  )
}
