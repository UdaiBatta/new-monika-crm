/** Server address handling. The address always comes from configuration, never from business logic. */

const PRIVATE_V4 = [/^10\./, /^127\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./]

export function isLocalOrPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  return h === 'localhost' || h.endsWith('.localhost') || h === '::1' || PRIVATE_V4.some((re) => re.test(h))
}

export class ServerUrlError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ServerUrlError'
  }
}

/**
 * Normalises what a person typed or an environment file contains into `scheme://host[:port]`.
 * Plain http is accepted only for this machine or a private network (development); everything else must be https.
 */
export function normalizeServerUrl(input: string, opts: { allowInsecureLocal: boolean } = { allowInsecureLocal: true }): string {
  const trimmed = input.trim()
  if (!trimmed) throw new ServerUrlError('Enter the server address.')
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`)
  } catch {
    throw new ServerUrlError('That does not look like a valid server address.')
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new ServerUrlError('The server address must start with https://')
  if (url.username || url.password) throw new ServerUrlError('Do not put a user name or password in the server address.')
  if (url.protocol === 'http:' && !(opts.allowInsecureLocal && isLocalOrPrivateHost(url.hostname)))
    throw new ServerUrlError('Plain http:// is only allowed for this computer or a private network. Use https://')
  return `${url.protocol}//${url.host}`
}
