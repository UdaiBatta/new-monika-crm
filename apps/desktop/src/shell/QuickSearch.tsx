import { useEffect, useState, type KeyboardEvent } from 'react'
import { Dialog } from 'radix-ui'
import { Search } from 'lucide-react'
import { useAuth } from '@/auth'
import { useDebounced } from '@/hooks'
import { cn } from '@/lib/utils'
import { NAV, RECORD_TYPES } from '@/routes'
import { recordPath, useWorkspace } from '@/workspace'

interface Hit {
  key: string
  label: string
  detail: string
  group: string
  path: string
}

/** Searches by name across the main record types; each type is searched with the user's own permissions. */
const SOURCES: { doctype: string; title: string; path: (name: string) => string }[] = [
  { doctype: 'Customer', title: 'customer_name', path: (n) => `/customers/${encodeURIComponent(n)}` },
  { doctype: 'Item', title: 'item_name', path: (n) => recordPath('Item', n) },
  { doctype: 'Quotation', title: 'party_name', path: (n) => recordPath('Quotation', n) },
  { doctype: 'Sales Order', title: 'customer', path: (n) => recordPath('Sales Order', n) },
  { doctype: 'Sales Invoice', title: 'customer', path: (n) => recordPath('Sales Invoice', n) },
  { doctype: 'Purchase Order', title: 'supplier', path: (n) => recordPath('Purchase Order', n) },
  { doctype: 'Supplier', title: 'supplier_name', path: (n) => recordPath('Supplier', n) },
]

export function QuickSearch({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { client } = useAuth()
  const ws = useWorkspace()
  const [text, setText] = useState('')
  const term = useDebounced(text.trim(), 200)
  const [hits, setHits] = useState<Hit[]>([])
  const [busy, setBusy] = useState(false)
  const [cursor, setCursor] = useState(0)

  useEffect(() => {
    if (!open) setText('')
  }, [open])

  useEffect(() => {
    const pages: Hit[] = NAV.flatMap((s) => s.items)
      .filter((i) => term && i.label.toLowerCase().includes(term.toLowerCase()))
      .map((i) => ({ key: `page:${i.path}`, label: i.label, detail: 'Open module', group: 'Modules', path: i.path }))
    if (term.length < 2) {
      setHits(pages)
      return
    }
    const ctl = new AbortController()
    setBusy(true)
    void Promise.allSettled(
      SOURCES.map((s) =>
        client
          .list<Record<string, unknown>>(s.doctype, { fields: ['name', s.title], orFilters: [['name', 'like', `%${term}%`], [s.title, 'like', `%${term}%`]], pageLength: 5 }, ctl.signal)
          .then((rows) => rows.map((r) => ({ key: `${s.doctype}:${String(r['name'])}`, label: String(r['name']), detail: String(r[s.title] ?? ''), group: RECORD_TYPES[s.doctype]?.label ?? s.doctype, path: s.path(String(r['name'])) }))),
      ),
    ).then((results) => {
      if (ctl.signal.aborted) return
      setHits([...pages, ...results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))])
      setCursor(0)
      setBusy(false)
    })
    return () => ctl.abort()
  }, [term, client])

  const choose = (h: Hit) => {
    onOpenChange(false)
    if (h.group === 'Modules') ws.navigate(h.path)
    else ws.openTab(h.path)
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') setCursor((c) => Math.min(c + 1, hits.length - 1))
    else if (e.key === 'ArrowUp') setCursor((c) => Math.max(c - 1, 0))
    else if (e.key === 'Enter' && hits[cursor]) choose(hits[cursor]!)
    else return
    e.preventDefault()
  }

  let lastGroup = ''
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/30" />
        <Dialog.Content className="fixed top-[12vh] left-1/2 z-50 w-[560px] max-w-[92vw] -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl" aria-describedby={undefined}>
          <Dialog.Title className="sr-only">Search records</Dialog.Title>
          <div className="flex items-center gap-2 border-b border-border px-4">
            <Search className="size-4 text-muted-foreground" />
            <input
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Search customers, products, quotations, orders, invoices…"
              className="h-12 flex-1 border-0 bg-transparent text-sm outline-none"
              aria-label="Search records"
            />
          </div>
          <div className="max-h-[50vh] overflow-y-auto p-2" role="listbox" aria-label="Results">
            {term.length < 2 && hits.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted-foreground">Type at least two letters. Results open in their own tab.</p>}
            {term.length >= 2 && !busy && hits.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted-foreground">Nothing matches “{term}”.</p>}
            {hits.map((h, i) => {
              const header = h.group !== lastGroup ? h.group : null
              lastGroup = h.group
              return (
                <div key={h.key}>
                  {header && <div className="px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{header}</div>}
                  <button
                    role="option"
                    aria-selected={i === cursor}
                    onMouseEnter={() => setCursor(i)}
                    onClick={() => choose(h)}
                    className={cn('flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm', i === cursor && 'bg-accent')}
                  >
                    <span className="truncate font-medium">{h.label}</span>
                    <span className="truncate text-xs text-muted-foreground">{h.detail}</span>
                  </button>
                </div>
              )
            })}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
