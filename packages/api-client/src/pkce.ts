/** PKCE (RFC 7636, S256). Uses Web Crypto, available in WebView2, Node 24 and (with a polyfill) React Native. */

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function randomBase64Url(byteLength: number, random: (n: number) => Uint8Array = defaultRandom): string {
  return base64UrlEncode(random(byteLength))
}

function defaultRandom(n: number): Uint8Array {
  const out = new Uint8Array(n)
  globalThis.crypto.getRandomValues(out)
  return out
}

/** 32 random bytes -> 43 characters, within the 43..128 range RFC 7636 requires. */
export const generateCodeVerifier = (random?: (n: number) => Uint8Array) => randomBase64Url(32, random)

export const generateState = (random?: (n: number) => Uint8Array) => randomBase64Url(16, random)

export async function codeChallengeS256(verifier: string, subtle: SubtleCrypto = globalThis.crypto.subtle): Promise<string> {
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return base64UrlEncode(new Uint8Array(digest))
}
