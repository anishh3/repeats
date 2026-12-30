// Google puts the value it is given into its token as it is; Supabase hashes the value it is given and
// compares the two. So Google gets the SHA-256 hex and Supabase gets the raw value.
export async function newNonce(): Promise<{ raw: string; hashed: string }> {
  const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  const raw = hex(crypto.getRandomValues(new Uint8Array(32)))
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw))
  return { raw, hashed: hex(new Uint8Array(digest)) }
}
