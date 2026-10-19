import { useState } from 'react'
import { MessageSquarePlus } from 'lucide-react'
import { isApiError } from '@monika/api-client'
import { addInteraction, listInteractions } from '@monika/domain'
import { useAuth } from '@/auth'
import { Button } from '@/components/ui/button'
import { useAsync } from '@/hooks'
import { describeError } from '@/ui'

/** Calls, visits and notes on a record, kept in the record's own Frappe timeline. */
export function Interactions({ doctype, name, user }: { doctype: string; name: string; user: string }) {
  const { client } = useAuth()
  const [list, reload] = useAsync((s) => listInteractions(client, doctype, name, s), [client, doctype, name])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const add = async () => {
    setBusy(true)
    setError(undefined)
    try {
      await addInteraction(client, doctype, name, text, user)
      setText('')
      reload()
    } catch (e) {
      setError(isApiError(e) ? e.message : 'The note was not saved.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="rounded-xl border border-border bg-background p-4">
      <h2 className="m-0 mb-2 text-[13px] font-semibold">Interactions</h2>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="Record a call, visit or follow-up…" aria-label="New interaction" className="w-full resize-y rounded-md border border-border bg-background p-2 text-[13px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring" />
      <div className="mt-2 flex items-center justify-between gap-2">
        {error ? <span className="text-xs text-danger">{error}</span> : <span className="text-[11px] text-muted-foreground">Saved to the record's timeline in ERPNext.</span>}
        <Button size="sm" onClick={add} disabled={!text.trim() || busy}><MessageSquarePlus /> Add</Button>
      </div>
      <ul className="m-0 mt-3 flex list-none flex-col gap-2 p-0">
        {list.status === 'ok' && list.data.length === 0 && <li className="text-[13px] text-muted-foreground">No interactions recorded yet.</li>}
        {list.status === 'error' && <li className="text-[13px] text-muted-foreground">{describeError(list.error).title}</li>}
        {list.status === 'ok' && list.data.map((i) => (
          <li key={i.name} className="border-t border-border pt-2 text-[13px]">
            <p className="m-0 whitespace-pre-wrap text-foreground">{i.content}</p>
            <p className="m-0 text-[11px] text-muted-foreground">{i.by} · {i.when.slice(0, 16)}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}
