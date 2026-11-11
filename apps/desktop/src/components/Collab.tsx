import { useEffect, useState } from 'react'
import { AlertTriangle, Eye, History, PencilLine, RefreshCw } from 'lucide-react'
import { findDuplicates, heartbeat, leaveRecord, recentChanges, sameVersion, type DuplicateHit, type PartyHints, type Presence } from '@monika/domain'
import { useAuth } from '@/auth'
import { Button } from '@/components/ui/button'
import { useAsync, useDebounced } from '@/hooks'
import { cn } from '@/lib/utils'
import { RecordLink, recordPath } from '@/workspace'

const BEAT_MS = 15_000

/** Heartbeat while the record is on screen; null when presence is unavailable (older server, no permission). */
export function usePresence(doctype: string, name: string, editing: boolean) {
  const { client } = useAuth()
  const [p, setP] = useState<Presence | null>(null)
  useEffect(() => {
    if (!name || name === 'new') return
    let alive = true
    const beat = () => heartbeat(client, doctype, name, editing).then((x) => alive && setP(x), () => alive && setP(null))
    void beat()
    const t = setInterval(beat, BEAT_MS)
    return () => {
      alive = false
      clearInterval(t)
      void leaveRecord(client, doctype, name).catch(() => undefined)
    }
  }, [client, doctype, name, editing])
  return p
}

const time = (v: string) => (v ? new Date(v.replace(' ', 'T')).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '')

/**
 * Who else has this record open right now, and a warning when someone saved it after you opened it.
 * `opened` is the record's `modified` when this screen loaded it.
 */
export function PresenceBar({ doctype, name, editing = false, opened, onReload }: { doctype: string; name: string; editing?: boolean; opened?: string | undefined; onReload: () => void }) {
  const { state } = useAuth()
  const me = state.status === 'signed-in' ? state.user.email : ''
  const p = usePresence(doctype, name, editing)
  if (!p) return null
  const changed = !!opened && !!p.modified && !sameVersion(opened, p.modified) && p.modified_by.toLowerCase() !== me.toLowerCase()
  const editors = p.viewers.filter((v) => v.editing)
  if (!changed && p.viewers.length === 0) return null
  return (
    <div className="flex flex-col gap-2" aria-live="polite">
      {changed && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-warning/40 bg-warning-soft px-3 py-2 text-[13px]">
          <AlertTriangle className="size-4 text-warning" />
          <span><strong>{p.modified_by_name || p.modified_by}</strong> saved this at {time(p.modified)}, after you opened it.{editing ? ' Saving now would be refused; reload first (your unsaved changes will be lost).' : ''}</span>
          <Button size="sm" variant="outline" onClick={onReload}><RefreshCw /> Reload</Button>
        </div>
      )}
      {p.viewers.length > 0 && (
        <div className={cn('flex flex-wrap items-center gap-2 rounded-lg border px-3 py-1.5 text-[13px]', editors.length ? 'border-warning/40 bg-warning-soft' : 'border-border bg-muted')}>
          <Eye className="size-4 text-muted-foreground" />
          <span className="text-muted-foreground">Also open now:</span>
          {p.viewers.map((v) => (
            <span key={v.user} title={v.user} className="inline-flex items-center gap-1 rounded-full bg-background px-2 py-0.5 text-xs font-medium">
              {v.editing && <PencilLine className="size-3 text-warning" />}{v.name}{v.editing ? ' (editing)' : ''}
            </span>
          ))}
          {editors.length > 0 && <span className="text-xs text-muted-foreground">If you both save, only the first save is kept; the other is told and nothing is mixed.</span>}
        </div>
      )}
    </div>
  )
}

export function RecentChanges({ doctype, name, version }: { doctype: string; name: string; version?: string | undefined }) {
  const { client } = useAuth()
  const [r] = useAsync((s) => recentChanges(client, doctype, name, s), [client, doctype, name, version])
  if (r.status !== 'ok' || r.data.length === 0) return null
  return (
    <section className="rounded-xl border border-border bg-background p-4">
      <h3 className="m-0 mb-2 flex items-center gap-1.5 text-[13px] font-semibold"><History className="size-4 text-muted-foreground" /> Recent changes</h3>
      <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[13px]">
        {r.data.map((c, i) => (
          <li key={i} className="border-b border-border pb-2 last:border-0 last:pb-0">
            <div className="text-xs text-muted-foreground">{c.by} · {c.when.slice(0, 16)}</div>
            {c.lines.slice(0, 4).map((l, k) => <div key={k} className="truncate" title={l}>{l}</div>)}
            {c.lines.length > 4 && <div className="text-xs text-muted-foreground">and {c.lines.length - 4} more</div>}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Live list of existing records that look like the one being created. Reports the hits to the parent. */
export function DuplicateCheck({ doctype, hints, onHits }: { doctype: 'CRM Lead' | 'Customer' | 'Supplier'; hints: PartyHints; onHits: (hits: DuplicateHit[]) => void }) {
  const { client } = useAuth()
  const key = useDebounced(JSON.stringify(hints), 350)
  const [hits, setHits] = useState<DuplicateHit[]>([])
  useEffect(() => {
    const ctl = new AbortController()
    findDuplicates(client, doctype, JSON.parse(key) as PartyHints, ctl.signal).then((h) => {
      if (ctl.signal.aborted) return
      setHits(h)
      onHits(h)
    }, () => undefined)
    return () => ctl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, doctype, key])
  if (!hits.length) return null
  return (
    <div role="alert" className="flex flex-col gap-1.5 rounded-lg border border-warning/40 bg-warning-soft px-3 py-2 text-[13px]">
      <div className="flex items-center gap-1.5 font-medium"><AlertTriangle className="size-4 text-warning" /> This may already exist:</div>
      {hits.map((h) => (
        <div key={h.name} className="flex flex-wrap items-center gap-2">
          <RecordLink to={doctype === 'Customer' ? `/customers/${encodeURIComponent(h.name)}` : recordPath(doctype, h.name)} className="font-medium">{h.title}</RecordLink>
          <span className="text-xs text-muted-foreground">{h.detail}</span>
          <span className="rounded-full bg-background px-2 py-0.5 text-[11px]">{h.reason}</span>
        </div>
      ))}
    </div>
  )
}
