import { ApiError, type FrappeClient } from '@monika/api-client'

/**
 * People and access, on Frappe's own users and Role Profiles (verified on Frappe 16.52):
 *  - a working group is a Role Profile (a named set of roles); a person can be in several
 *  - a person's roles are exactly the union of their groups' roles. Frappe keeps old roles when a group is
 *    removed, so the app always sends the roles too.
 *  - only a user with System Manager may do this; the server refuses everyone else
 *  - Frappe allows disabling yourself (which ends your own session at once); the app refuses it
 * Every module and record stays protected by the server's permissions; the app only shows what the role may read.
 */

type Row = Record<string, unknown>
const s = (v: unknown) => (typeof v === 'string' ? v : '')

/** Roles the owner can put into working groups, with plain descriptions. Others stay managed in ERPNext. */
export const ASSIGNABLE_ROLES: { role: string; label: string; area: string }[] = [
  { role: 'Sales User', label: 'Enquiries, quotations, sales orders', area: 'Sales' },
  { role: 'Sales Manager', label: 'Sales, plus price lists and settings', area: 'Sales' },
  { role: 'Stock User', label: 'Stock, receiving and dispatch', area: 'Store' },
  { role: 'Stock Manager', label: 'Stock, plus warehouses and adjustments', area: 'Store' },
  { role: 'Item Manager', label: 'Create and edit products', area: 'Store' },
  { role: 'Purchase User', label: 'Requirements and purchase orders', area: 'Purchasing' },
  { role: 'Purchase Manager', label: 'Purchasing, plus approvals and settings', area: 'Purchasing' },
  { role: 'Purchase Master Manager', label: 'Create and edit suppliers', area: 'Purchasing' },
  { role: 'Accounts User', label: 'Invoices, payments, ledger and reports', area: 'Accounts' },
  { role: 'Accounts Manager', label: 'Accounts, plus closing and settings', area: 'Accounts' },
  { role: 'System Manager', label: 'Full administration: people, access and system settings', area: 'Administration' },
]

export interface WorkingGroup {
  name: string
  roles: string[]
}

export interface Person {
  email: string
  name: string
  enabled: boolean
  groups: string[]
  roles: string[]
  lastLogin: string
}

export async function listWorkingGroups(c: FrappeClient, signal?: AbortSignal): Promise<WorkingGroup[]> {
  const rows = await c.list<Row>('Role Profile', { fields: ['name', 'roles.role as role'], orderBy: 'name asc', pageLength: 0 }, signal)
  const map = new Map<string, string[]>()
  for (const r of rows) {
    const list = map.get(s(r['name'])) ?? []
    if (s(r['role'])) list.push(s(r['role']))
    map.set(s(r['name']), list)
  }
  return [...map].map(([name, roles]) => ({ name, roles: roles.sort() }))
}

export async function listPeople(c: FrappeClient, signal?: AbortSignal): Promise<Person[]> {
  const base = await c.list<Row>('User', { fields: ['name', 'full_name', 'enabled', 'last_login'], filters: [['user_type', '=', 'System User'], ['name', 'not in', ['Administrator', 'Guest']]], orderBy: 'full_name asc', pageLength: 0 }, signal)
  const [groups, roles] = await Promise.all([
    c.list<Row>('User', { fields: ['name', 'role_profiles.role_profile as g'], filters: [['user_type', '=', 'System User']], pageLength: 0 }, signal),
    c.list<Row>('User', { fields: ['name', 'roles.role as r'], filters: [['user_type', '=', 'System User']], pageLength: 0 }, signal),
  ])
  const collect = (rows: Row[], field: string) => {
    const m = new Map<string, string[]>()
    for (const r of rows) if (s(r[field])) m.set(s(r['name']), [...(m.get(s(r['name'])) ?? []), s(r[field])])
    return m
  }
  const g = collect(groups, 'g')
  const rl = collect(roles, 'r')
  return base.map((u) => ({ email: s(u['name']), name: s(u['full_name']) || s(u['name']), enabled: !!u['enabled'], groups: (g.get(s(u['name'])) ?? []).sort(), roles: (rl.get(s(u['name'])) ?? []).sort(), lastLogin: s(u['last_login']) }))
}

/** The roles a person gets from a set of groups. */
export const rolesFor = (groups: string[], all: WorkingGroup[]): string[] => [...new Set(all.filter((g) => groups.includes(g.name)).flatMap((g) => g.roles))].sort()

export interface NewPerson {
  email: string
  first_name: string
  last_name?: string
  groups: string[]
  password: string // initial password the owner hands over; sent to Frappe once, never stored by the app
}

export async function addPerson(c: FrappeClient, p: NewPerson, all: WorkingGroup[]): Promise<string> {
  const email = p.email.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError('validation', 'Enter a valid email address.')
  if (!p.first_name.trim()) throw new ApiError('validation', 'Enter the first name.')
  if (!p.groups.length) throw new ApiError('validation', 'Choose at least one working group.')
  const body = {
    email, first_name: p.first_name.trim(), last_name: p.last_name?.trim() || null, user_type: 'System User', send_welcome_email: 0, enabled: 1,
    role_profiles: p.groups.map((role_profile) => ({ role_profile })), roles: rolesFor(p.groups, all).map((role) => ({ role })),
  }
  const created = await c.request<{ data: Row }>('POST', '/api/resource/User', { body })
  const name = s(created.data['name'])
  // the password goes in a second call so a weak one is refused by Frappe's policy without losing the new person
  await c.request('PUT', `/api/resource/User/${encodeURIComponent(name)}`, { body: { new_password: p.password } })
  return name
}

function guardSelf(me: string, person: string, what: string) {
  if (me.toLowerCase() === person.toLowerCase()) throw new ApiError('validation', `You cannot ${what} your own account here (you would lock yourself out). Ask another administrator.`)
}

export async function setGroups(c: FrappeClient, me: string, person: string, groups: string[], all: WorkingGroup[]): Promise<void> {
  if (!groups.length) throw new ApiError('validation', 'Choose at least one working group, or disable the person instead.')
  const roles = rolesFor(groups, all)
  if (me.toLowerCase() === person.toLowerCase() && !roles.includes('System Manager')) guardSelf(me, person, 'remove full administration from')
  await c.request('PUT', `/api/resource/User/${encodeURIComponent(person)}`, { body: { role_profiles: groups.map((role_profile) => ({ role_profile })), roles: roles.map((role) => ({ role })) } })
}

/** Disabling ends the person's sessions at once (Frappe); enabling lets them sign in again. */
export async function setEnabled(c: FrappeClient, me: string, person: string, enabled: boolean): Promise<void> {
  if (!enabled) guardSelf(me, person, 'disable')
  await c.request('PUT', `/api/resource/User/${encodeURIComponent(person)}`, { body: { enabled: enabled ? 1 : 0 } })
}

export async function resetPassword(c: FrappeClient, person: string, password: string): Promise<void> {
  await c.request('PUT', `/api/resource/User/${encodeURIComponent(person)}`, { body: { new_password: password } })
}

/** Changes which roles a working group gives, and re-applies it to everyone in the group. */
export async function saveWorkingGroup(c: FrappeClient, me: string, group: WorkingGroup, all: WorkingGroup[], people: Person[]): Promise<void> {
  const name = group.name.trim()
  if (!name) throw new ApiError('validation', 'Name the working group.')
  if (!group.roles.length) throw new ApiError('validation', 'Give the group at least one role.')
  const exists = all.some((g) => g.name === name)
  const updated = [...all.filter((g) => g.name !== name), { name, roles: group.roles }]
  const mine = people.find((p) => p.email.toLowerCase() === me.toLowerCase())
  if (mine?.groups.includes(name) && !rolesFor(mine.groups, updated).includes('System Manager')) guardSelf(me, me, 'remove full administration from')
  const body = { role_profile: name, roles: group.roles.map((role) => ({ role })) }
  if (exists) await c.request('PUT', `/api/resource/Role Profile/${encodeURIComponent(name)}`, { body })
  else await c.request('POST', '/api/resource/Role Profile', { body })
  for (const p of people.filter((x) => x.groups.includes(name))) await setGroups(c, me, p.email, p.groups, updated)
}

/** A readable random password for handing over once (Web Crypto; nothing is stored). */
export function generatePassword(): string {
  const words = 'amber cedar delta ember falcon granite harbor indigo jasper kestrel lumen maple nova onyx pepper quartz river saffron tundra umber violet willow'.split(' ')
  const r = crypto.getRandomValues(new Uint32Array(5))
  return `${[0, 1, 2, 3].map((i) => words[r[i]! % words.length]).join("-")}-${(r[4]! % 9000) + 1000}!`
}
