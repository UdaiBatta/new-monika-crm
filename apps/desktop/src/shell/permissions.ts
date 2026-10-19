import { useEffect, useState } from 'react'
import { isApiError, type FrappeClient } from '@monika/api-client'
import { NAV } from '@/routes'
import { useAuth } from '@/auth'

/**
 * Which modules to list: a module is shown when the user can read at least one record list of its type.
 * This only tidies the menu. The server still checks every request, so a hidden module is never the protection.
 */
const cache = new WeakMap<FrappeClient, Promise<Set<string>>>()

function probe(client: FrappeClient): Promise<Set<string>> {
  const doctypes = [...new Set(NAV.flatMap((s) => s.items).map((i) => i.doctype).filter((d): d is string => !!d))]
  return Promise.all(
    doctypes.map((d) =>
      client.list(d, { fields: ['name'], pageLength: 1 }).then(
        () => d,
        (e) => (isApiError(e) && (e.code === 'forbidden' || e.code === 'not_found') ? null : d), // a network failure is not a refusal
      ),
    ),
  ).then((ok) => new Set(ok.filter((d): d is string => !!d)))
}

export function useNavPermissions(): (doctype: string) => boolean {
  const { client } = useAuth()
  const [allowed, setAllowed] = useState<Set<string> | null>(null)
  useEffect(() => {
    let p = cache.get(client)
    if (!p) cache.set(client, (p = probe(client)))
    let live = true
    void p.then((s) => live && setAllowed(s))
    return () => {
      live = false
    }
  }, [client])
  return (d) => allowed === null || allowed.has(d)
}
