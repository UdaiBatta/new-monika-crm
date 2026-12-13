import { useState } from 'react'
import { PauseCircle } from 'lucide-react'
import { isApiError } from '@monika/api-client'
import { enquiryKinds, localDay, readWork, updateWork, workStages, type EnquiryWork } from '@monika/domain'
import { useAuth } from '@/auth'
import { useTabMemory, useWorkspace } from '@/workspace'
import { Button } from '@/components/ui/button'

const control = 'mt-1 block w-full rounded-lg border border-border bg-background px-3 py-2 text-base font-normal text-foreground focus-visible:ring-2 focus-visible:ring-ring'
export function EnquiryLabels({ doc, reload }: { doc: Record<string, unknown>; reload: () => void }) {
  const ws = useWorkspace()
  const { client } = useAuth()
  const name = String(doc['name'])
  const version = String(doc['modified'] ?? '')
  const [draft, setDraft] = useTabMemory<(EnquiryWork & { version: string }) | null>('work:' + name, null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState<{ result: EnquiryWork; prior: string }>()
  const work = draft ?? (saved?.prior === version ? saved.result : readWork(doc))
  const stale = draft && draft.version !== version
  function change(patch: Partial<EnquiryWork>) {
    setSaved(undefined)
    setError('')
    setDraft({ ...work, version: draft?.version ?? version, ...patch })
    ws.setDirty(true)
  }
  function reset() {
    setDraft(null)
    ws.setDirty(false)
    setError('')
  }
  async function save() {
    if (!draft || stale || busy) return
    setBusy(true)
    try {
      const result = await updateWork(client, name, draft.version, draft)
      reset()
      setSaved({ result, prior: version })
      reload()
    } catch (e) {
      setError(isApiError(e) ? e.message : 'Could not confirm the update. Reload to check the enquiry.')
    } finally { setBusy(false) }
  }
  return <section className="rounded-xl border border-border bg-background p-4 text-base">
    <h2 className="m-0 text-lg font-semibold">Enquiry labels</h2>
    <p className="mt-1 mb-3 text-sm text-muted-foreground">These labels track your work. They do not send messages, bill customers or move stock.</p>
    <fieldset disabled={busy} className="m-0 grid min-w-0 gap-3 border-0 p-0 font-medium sm:grid-cols-2">
      <label>Enquiry type
        <select className={control} value={work.kind} onChange={e => change({ kind: e.target.value })}>
          <option value="" disabled>Choose a type</option>
          {enquiryKinds.map(k => <option key={k}>{k}</option>)}
        </select>
      </label>
      {work.kind === 'Business enquiry' && <label>Work stage
        <select className={control} value={work.stage} onChange={e => change({ stage: e.target.value })}>
          <option value="" disabled>Choose a stage</option>
          {workStages.map(s => <option key={s}>{s}</option>)}
        </select>
      </label>}
      <label className="col-span-full">Customer request
        <textarea className={control} rows={2} placeholder="What does the customer need? Include model and quantity." value={work.request} onChange={e => change({ request: e.target.value })} />
      </label>
      <label data-hold-control="" className="col-span-full flex w-fit items-center gap-2">
        <input className="size-5 focus-visible:ring-2 focus-visible:ring-ring" type="checkbox" checked={work.hold} onChange={e => change({ hold: e.target.checked })} />
        <PauseCircle size={18} /> On hold
      </label>
      {work.hold && <>
        <label>Reason for hold<input className={control} value={work.reason} onChange={e => change({ reason: e.target.value })} /></label>
        <label>Next review<input type="date" className={control} value={work.review} onChange={e => change({ review: e.target.value })} /></label>
        {work.review && work.review <= localDay(new Date()) && <strong className="col-span-full text-danger">Review due · Check the delay with the person responsible.</strong>}
      </>}
    </fieldset>
    {stale && <p role="alert" className="text-danger">This record changed. Copy your edits, discard them and check the latest details.</p>}
    {error && <p role="alert" className="text-danger">{error}</p>}
    {saved && <p role="status" className="text-success">Labels saved</p>}
    {draft && <div className="mt-3 flex justify-end gap-2">
      <Button variant="outline" disabled={busy} onClick={() => { if (window.confirm('Discard these label changes?')) reset() }}>Discard</Button>
      <Button disabled={busy || !!stale} onClick={save}>{busy ? 'Saving…' : 'Save labels'}</Button>
    </div>}
  </section>
}
