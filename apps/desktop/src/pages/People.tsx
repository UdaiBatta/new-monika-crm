import { useState } from 'react'
import { Copy, KeyRound, Loader2, Plus, RefreshCw, Save, UserPlus, Users } from 'lucide-react'
import { isApiError } from '@monika/api-client'
import {
  ASSIGNABLE_ROLES, addPerson, generatePassword, listPeople, listWorkingGroups, resetPassword, rolesFor, saveWorkingGroup, setEnabled, setGroups,
  type Person, type WorkingGroup,
} from '@monika/domain'
import { useAuth } from '@/auth'
import { Button } from '@/components/ui/button'
import { date } from '@/format'
import { useAsync } from '@/hooks'
import { cn } from '@/lib/utils'
import { Badge, ErrorPanel } from '@/ui'
import { Field, input } from './QuotationWorkspace'
import { Messages } from './Purchasing'

const errorText = (e: unknown) => (isApiError(e) ? (e.code === 'forbidden' ? 'Only an administrator (System Manager) can change people and access.' : e.message) : 'Nothing was changed.')

function GroupPicker({ groups, value, onChange }: { groups: WorkingGroup[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {groups.map((g) => {
        const on = value.includes(g.name)
        return (
          <button key={g.name} type="button" aria-pressed={on} title={g.roles.join(', ')} onClick={() => onChange(on ? value.filter((x) => x !== g.name) : [...value, g.name])}
            className={cn('rounded-full border px-2.5 py-1 text-xs', on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-foreground hover:border-primary')}>
            {g.name}
          </button>
        )
      })}
    </div>
  )
}

/** Shown once after a password is set: the owner hands it over; the app keeps no copy. */
function OneTimePassword({ who, password, onDone }: { who: string; password: string; onDone: () => void }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg border border-warning/40 bg-warning-soft px-3 py-2 text-[13px]">
      <KeyRound className="size-4" /> Password for <strong>{who}</strong>: <code className="rounded bg-background px-2 py-0.5 font-mono">{password}</code>
      <Button size="sm" variant="outline" onClick={() => void navigator.clipboard?.writeText(password)}><Copy /> Copy</Button>
      <span className="text-xs text-muted-foreground">Give it to them in person; it is not shown again. They can change it after signing in.</span>
      <Button size="sm" variant="ghost" onClick={onDone}>Done</Button>
    </div>
  )
}

export function PeopleAndAccess() {
  const { client, state } = useAuth()
  const me = state.status === 'signed-in' ? state.user.email : ''
  const [data, reload] = useAsync(async (s) => {
    const [groups, people] = await Promise.all([listWorkingGroups(client, s), listPeople(client, s)])
    return { groups, people }
  }, [client])
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const [shown, setShown] = useState<{ who: string; password: string }>()
  const [editing, setEditing] = useState<{ email: string; groups: string[] }>()
  const [adding, setAdding] = useState(false)
  const [np, setNp] = useState({ first_name: '', last_name: '', email: '', groups: [] as string[], password: generatePassword() })
  const [groupEdit, setGroupEdit] = useState<WorkingGroup & { isNew?: boolean }>()
  const [showDisabled, setShowDisabled] = useState(false)

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label)
    setError(undefined)
    setNotice(undefined)
    try {
      await fn()
      reload()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(undefined)
    }
  }

  return (
    <div className="mx-auto flex max-w-[1400px] flex-col gap-4 p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="m-0 text-[22px] font-semibold tracking-tight">People and access</h1>
          <p className="m-0 mt-0.5 text-[13px] text-muted-foreground">Who can sign in, and what each working group may see and do. ERPNext enforces it on every request; menus only show what a person may open.</p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => setAdding((a) => !a)}><UserPlus /> Add person</Button>
          <Button size="sm" variant="outline" onClick={reload}><RefreshCw /> Refresh</Button>
        </div>
      </header>
      <Messages error={error} notice={notice} />
      {shown && <OneTimePassword who={shown.who} password={shown.password} onDone={() => setShown(undefined)} />}
      {data.status === 'loading' && <div className="h-40 animate-pulse rounded-xl bg-muted" />}
      {data.status === 'error' && (data.error.code === 'forbidden' ? <p className="rounded-lg bg-muted p-4 text-[13px] text-muted-foreground">Only an administrator (System Manager) can manage people and access.</p> : <ErrorPanel error={data.error} onRetry={reload} />)}
      {data.status === 'ok' && (() => {
        const { groups, people } = data.data
        const visible = people.filter((p) => showDisabled || p.enabled)
        return (
          <>
            {adding && (
              <section className="flex flex-col gap-3 rounded-xl border border-primary/30 bg-brand-soft p-4">
                <h2 className="m-0 text-[14px] font-semibold">Add a person</h2>
                <div className="grid gap-3 md:grid-cols-3">
                  <Field label="First name"><input className={input} value={np.first_name} onChange={(e) => setNp({ ...np, first_name: e.target.value })} /></Field>
                  <Field label="Last name"><input className={input} value={np.last_name} onChange={(e) => setNp({ ...np, last_name: e.target.value })} /></Field>
                  <Field label="Work email (their sign-in)"><input type="email" className={input} value={np.email} onChange={(e) => setNp({ ...np, email: e.target.value })} /></Field>
                </div>
                <div className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Working groups<GroupPicker groups={groups} value={np.groups} onChange={(g) => setNp({ ...np, groups: g })} /></div>
                {np.groups.length > 0 && <p className="m-0 text-xs text-muted-foreground">They will get: {rolesFor(np.groups, groups).join(', ')}</p>}
                <div className="flex flex-wrap items-end gap-2">
                  <Field label="First password"><input className={cn(input, 'w-72 font-mono')} value={np.password} onChange={(e) => setNp({ ...np, password: e.target.value })} /></Field>
                  <Button variant="outline" onClick={() => setNp({ ...np, password: generatePassword() })}>New suggestion</Button>
                  <Button disabled={!!busy || !np.email || !np.first_name || !np.groups.length || !np.password} onClick={() => run('add', async () => {
                    const name = await addPerson(client, np, groups)
                    setShown({ who: name, password: np.password })
                    setAdding(false)
                    setNp({ first_name: '', last_name: '', email: '', groups: [], password: generatePassword() })
                    setNotice(`${name} can now sign in.`)
                  })}>{busy === 'add' ? <Loader2 className="animate-spin" /> : <Plus />} Create account</Button>
                </div>
                <p className="m-0 text-[11px] text-muted-foreground">No email is sent. ERPNext checks the password's strength. If the account is created but the password is refused, use "New password" on their row.</p>
              </section>
            )}

            <section className="overflow-x-auto rounded-xl border border-border bg-background">
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <h2 className="m-0 flex items-center gap-1.5 text-[14px] font-semibold"><Users className="size-4" /> People ({visible.length})</h2>
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground"><input type="checkbox" checked={showDisabled} onChange={(e) => setShowDisabled(e.target.checked)} /> Show disabled</label>
              </div>
              <table className="w-full text-[13px]">
                <thead><tr className="bg-muted text-left text-xs text-muted-foreground"><th className="px-4 py-2 font-medium">Person</th><th className="px-4 py-2 font-medium">Working groups</th><th className="px-4 py-2 font-medium">Last sign-in</th><th className="px-4 py-2 font-medium">Status</th><th className="px-4 py-2" /></tr></thead>
                <tbody>
                  {visible.map((p: Person) => {
                    const isMe = p.email.toLowerCase() === me.toLowerCase()
                    const edit = editing?.email === p.email
                    return (
                      <tr key={p.email} className="border-t border-border align-top">
                        <td className="px-4 py-2"><div className="font-medium">{p.name}{isMe && <span className="ml-1 text-xs text-muted-foreground">(you)</span>}</div><div className="text-xs text-muted-foreground">{p.email}</div></td>
                        <td className="max-w-[520px] px-4 py-2">
                          {edit ? (
                            <div className="flex flex-col gap-2">
                              <GroupPicker groups={groups} value={editing.groups} onChange={(g) => setEditing({ email: p.email, groups: g })} />
                              <p className="m-0 text-xs text-muted-foreground">Roles: {rolesFor(editing.groups, groups).join(', ') || '—'}</p>
                              <div className="flex gap-2">
                                <Button size="sm" disabled={!!busy} onClick={() => run('groups', async () => { await setGroups(client, me, p.email, editing.groups, groups); setEditing(undefined); setNotice(`Access for ${p.name} updated. It applies from their next request.`) })}><Save /> Save</Button>
                                <Button size="sm" variant="ghost" onClick={() => setEditing(undefined)}>Cancel</Button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex flex-wrap gap-1" title={p.roles.join(', ')}>{p.groups.length ? p.groups.map((g) => <Badge key={g} tone="info">{g}</Badge>) : <span className="text-xs text-muted-foreground">No group · roles: {p.roles.filter((r) => ASSIGNABLE_ROLES.some((a) => a.role === r)).join(', ') || 'none'}</span>}</div>
                          )}
                        </td>
                        <td className="px-4 py-2 text-muted-foreground">{p.lastLogin ? date(p.lastLogin.slice(0, 10)) : 'never'}</td>
                        <td className="px-4 py-2">{p.enabled ? <Badge tone="success">Active</Badge> : <Badge tone="danger">Disabled</Badge>}</td>
                        <td className="px-4 py-2">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {!edit && <Button size="sm" variant="outline" onClick={() => setEditing({ email: p.email, groups: p.groups })}>Change access</Button>}
                            <Button size="sm" variant="outline" disabled={!!busy} onClick={() => {
                              const pw = generatePassword()
                              if (window.confirm(`Set a new password for ${p.name}? Their current password stops working.`)) void run('pw', async () => { await resetPassword(client, p.email, pw); setShown({ who: p.email, password: pw }) })
                            }}><KeyRound /> New password</Button>
                            {!isMe && (p.enabled
                              ? <Button size="sm" variant="outline" disabled={!!busy} onClick={() => window.confirm(`Disable ${p.name}? They are signed out everywhere at once and cannot sign in. Their records stay.`) && run('dis', async () => { await setEnabled(client, me, p.email, false); setNotice(`${p.name} is disabled.`) })}>Disable</Button>
                              : <Button size="sm" variant="outline" disabled={!!busy} onClick={() => run('en', async () => { await setEnabled(client, me, p.email, true); setNotice(`${p.name} can sign in again.`) })}>Enable</Button>)}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </section>

            <section className="flex flex-col gap-3 rounded-xl border border-border bg-background p-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="m-0 text-[14px] font-semibold">Working groups</h2>
                  <p className="m-0 text-xs text-muted-foreground">A group is a set of roles. Changing a group changes access for everyone in it.</p>
                </div>
                <Button size="sm" variant="outline" onClick={() => setGroupEdit({ name: '', roles: [], isNew: true })}><Plus /> New group</Button>
              </div>
              {groupEdit && (
                <div className="flex flex-col gap-3 rounded-lg border border-primary/30 bg-brand-soft p-3">
                  {groupEdit.isNew ? <Field label="Group name" className="max-w-72"><input className={input} value={groupEdit.name} onChange={(e) => setGroupEdit({ ...groupEdit, name: e.target.value })} /></Field> : <h3 className="m-0 text-[13px] font-semibold">Edit “{groupEdit.name}”</h3>}
                  <div className="grid gap-1.5 md:grid-cols-2">
                    {ASSIGNABLE_ROLES.map((r) => (
                      <label key={r.role} className="flex items-start gap-2 text-[13px]">
                        <input type="checkbox" className="mt-0.5" checked={groupEdit.roles.includes(r.role)} onChange={(e) => setGroupEdit({ ...groupEdit, roles: e.target.checked ? [...groupEdit.roles, r.role] : groupEdit.roles.filter((x) => x !== r.role) })} />
                        <span><strong>{r.role}</strong> <span className="text-muted-foreground">· {r.area}: {r.label}</span></span>
                      </label>
                    ))}
                  </div>
                  {groupEdit.roles.filter((r) => !ASSIGNABLE_ROLES.some((a) => a.role === r)).length > 0 && <p className="m-0 text-xs text-muted-foreground">Also kept (managed in ERPNext): {groupEdit.roles.filter((r) => !ASSIGNABLE_ROLES.some((a) => a.role === r)).join(', ')}</p>}
                  {groupEdit.roles.includes('System Manager') && <p className="m-0 text-xs text-warning">System Manager gives full control, including people, access and system settings. Give it only to people you trust with that.</p>}
                  <div className="flex gap-2">
                    <Button size="sm" disabled={!!busy || !groupEdit.name.trim() || !groupEdit.roles.length} onClick={() => run('group', async () => {
                      const affected = people.filter((p) => p.groups.includes(groupEdit.name)).length
                      if (affected && !window.confirm(`Apply to the ${affected} people in "${groupEdit.name}"?`)) return
                      await saveWorkingGroup(client, me, groupEdit, groups, people)
                      setGroupEdit(undefined)
                      setNotice(`Working group "${groupEdit.name}" saved${affected ? ` and applied to ${affected} people` : ''}.`)
                    })}>{busy === 'group' ? <Loader2 className="animate-spin" /> : <Save />} Save group</Button>
                    <Button size="sm" variant="ghost" onClick={() => setGroupEdit(undefined)}>Cancel</Button>
                  </div>
                </div>
              )}
              <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                {groups.map((g) => (
                  <button key={g.name} type="button" onClick={() => setGroupEdit({ name: g.name, roles: g.roles })} className="flex flex-col items-start gap-1 rounded-lg border border-border p-3 text-left hover:border-primary">
                    <span className="text-[13px] font-semibold">{g.name} <span className="font-normal text-muted-foreground">· {people.filter((p) => p.groups.includes(g.name)).length} people</span></span>
                    <span className="text-xs text-muted-foreground">{g.roles.join(', ') || 'no roles'}</span>
                  </button>
                ))}
              </div>
            </section>
          </>
        )
      })()}
    </div>
  )
}
