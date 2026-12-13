import { useState } from 'react'
import { Loader2, Plus, RefreshCw } from 'lucide-react'
import { isApiError } from '@monika/api-client'
import { createEnquiry, isDuplicateRefusal, possibleDuplicates, type DuplicateHit } from '@monika/domain'
import { useAuth } from '@/auth'
import { DuplicateCheck } from '@/components/Collab'
import { Button } from '@/components/ui/button'
import { useAsync } from '@/hooks'
import { Badge, ErrorPanel } from '@/ui'
import { RecordLink, recordPath, useWorkspace, useTabMemory } from '@/workspace'
import { Field, input } from './QuotationWorkspace'
import { CreateAnyway, Messages } from './Purchasing'

export function NewEnquiry() {
  const { client, state } = useAuth()
  const ws = useWorkspace()
  const [f, setF] = useTabMemory('new-enquiry', { first_name: '', last_name: '', organization: '', email: '', mobile_no: '', request: '' })
  const [hits, setHits] = useState<DuplicateHit[]>([])
  const [anyway, setAnyway] = useState(false)
  const [refused, setRefused] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const set = (patch: Partial<typeof f>) => (setF({ ...f, ...patch }), setAnyway(false), setRefused(false), ws.setDirty(true))
  const create = async (allowDuplicate: boolean) => {
    setBusy(true)
    setError(undefined)
    setRefused(false)
    try {
      if (state.status !== 'signed-in') return
      const name = await createEnquiry(client, { ...f, lead_owner: state.user.email }, allowDuplicate)
      setF({ first_name: '', last_name: '', organization: '', email: '', mobile_no: '', request: '' })
      ws.setDirty(false)
      ws.navigate(recordPath('CRM Lead', name))
    } catch (e) {
      setRefused(isDuplicateRefusal(e))
      setError(isApiError(e) ? e.message : 'The enquiry was not created.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mx-auto flex max-w-[860px] flex-col gap-4 p-6">
      <header>
        <p className="m-0 text-xs font-medium tracking-wide text-muted-foreground uppercase">Enquiry</p>
        <h1 className="m-0 text-xl font-semibold">New enquiry</h1>
        <p className="m-0 text-base text-muted-foreground">You will be assigned this enquiry. Check for a matching request before creating it.</p>
      </header>
      <section className="grid gap-3 rounded-xl border border-border bg-background p-4 md:grid-cols-2 [&_label]:text-sm [&_input]:text-base [&_textarea]:h-20 [&_textarea]:text-base">
        <Field label="First name"><input className={input} value={f.first_name} onChange={(e) => set({ first_name: e.target.value })} /></Field>
        <Field label="Last name"><input className={input} value={f.last_name} onChange={(e) => set({ last_name: e.target.value })} /></Field>
        <Field label="Organisation" className="md:col-span-2"><input className={input} value={f.organization} onChange={(e) => set({ organization: e.target.value })} /></Field>
        <Field label="Email"><input type="email" className={input} value={f.email} onChange={(e) => set({ email: e.target.value })} /></Field>
        <Field label="Mobile"><input className={input} value={f.mobile_no} onChange={(e) => set({ mobile_no: e.target.value })} /></Field>
        <Field label="Customer request" className="md:col-span-2"><textarea className={input} placeholder="Include the model and quantity" value={f.request} onChange={(e) => set({ request: e.target.value })} /></Field>
        <div className="md:col-span-2"><DuplicateCheck doctype="CRM Lead" hints={{ organization: f.organization, email: f.email, phone: f.mobile_no }} onHits={setHits} /></div>
        {hits.length > 0 && (
          <label className="flex items-center gap-2 text-[13px] md:col-span-2">
            <input type="checkbox" checked={anyway} onChange={(e) => setAnyway(e.target.checked)} /> I checked these: this is a different enquiry
          </label>
        )}
        <div className="md:col-span-2">
          <Button disabled={busy || !f.first_name.trim() || (hits.length > 0 && !anyway)} onClick={() => create(false)}>{busy ? <Loader2 className="animate-spin" /> : <Plus />} Create enquiry</Button>
        </div>
        <div className="md:col-span-2"><Messages error={error} /></div>
        <div className="md:col-span-2"><CreateAnyway refused={refused} busy={busy} onClick={() => create(true)} /></div>
      </section>
    </div>
  )
}

const LINK: Record<string, (name: string) => string> = {
  'CRM Lead': (n) => recordPath('CRM Lead', n),
  Customer: (n) => `/customers/${encodeURIComponent(n)}`,
  Supplier: (n) => recordPath('Supplier', n),
}
const KIND: Record<string, string> = { 'CRM Lead': 'Enquiries', Customer: 'Customers', Supplier: 'Suppliers' }

export function PossibleDuplicates() {
  const { client } = useAuth()
  const [r, reload] = useAsync((s) => possibleDuplicates(client, s), [client])
  return (
    <div className="mx-auto flex max-w-[1100px] flex-col gap-4 p-6">
      <header className="flex items-end justify-between gap-3">
        <div>
          <h1 className="m-0 text-[22px] font-semibold">Possible duplicates</h1>
          <p className="m-0 text-[13px] text-muted-foreground">Records you can see that share an email, phone number or GSTIN. Open them to decide which one to keep; nothing is merged automatically.</p>
        </div>
        <Button variant="outline" size="sm" onClick={reload}><RefreshCw /> Refresh</Button>
      </header>
      {r.status === 'loading' && <div className="h-32 animate-pulse rounded-xl bg-muted" />}
      {r.status === 'error' && <ErrorPanel error={r.error} onRetry={reload} />}
      {r.status === 'ok' && (r.data.length === 0 ? <p className="rounded-lg bg-muted p-4 text-center text-[13px] text-muted-foreground">No duplicates found.</p> : (
        <section className="overflow-hidden rounded-xl border border-border bg-background">
          <table className="w-full text-[13px]">
            <thead><tr className="bg-muted text-left text-xs text-muted-foreground"><th className="px-4 py-2 font-medium">Area</th><th className="px-4 py-2 font-medium">Why</th><th className="px-4 py-2 font-medium">Shared value</th><th className="px-4 py-2 font-medium">Records</th></tr></thead>
            <tbody>{r.data.map((g) => (
              <tr key={g.doctype + g.reason + g.key} className="border-t border-border align-top">
                <td className="px-4 py-2">{KIND[g.doctype] ?? g.doctype}</td>
                <td className="px-4 py-2"><Badge tone="warning">{g.reason}</Badge></td>
                <td className="px-4 py-2 font-mono text-xs">{g.key}</td>
                <td className="px-4 py-2"><div className="flex flex-wrap gap-2">{g.names.map((n) => <RecordLink key={n} to={LINK[g.doctype]!(n)}>{n}</RecordLink>)}</div></td>
              </tr>
            ))}</tbody>
          </table>
        </section>
      ))}
    </div>
  )
}
