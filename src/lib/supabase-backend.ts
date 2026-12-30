import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js'
import type { ProgressFile } from './progress'

// Replaced at build time from PUBLIC_SUPABASE_URL and PUBLIC_SUPABASE_PUBLISHABLE_KEY (see scripts/app-options.mjs).
// Only the public publishable key is bundled; row-level security in schema/supabase.sql is what protects the data.
declare const __SUPABASE_URL__: string
declare const __SUPABASE_KEY__: string

import type { Account } from './account'

let client: SupabaseClient | null = null
function supabase(): SupabaseClient {
  client ??= createClient(__SUPABASE_URL__, __SUPABASE_KEY__, { auth: { flowType: 'pkce' } })
  return client
}

function toAccount(user: User | undefined | null): Account | null {
  if (!user) return null
  const meta = user.user_metadata || {}
  const full: string = meta.full_name || meta.name || ''
  const first = full.trim().split(/\s+/)[0] || (user.email || '').split('@')[0] || 'Student'
  return {
    userId: user.id,
    firstName: first,
    name: full.trim() || first,
    email: user.email || '',
    picture: meta.avatar_url || meta.picture || '',
  }
}

// The first event is INITIAL_SESSION, which carries the stored session (or none).
export function onAccount(listener: (account: Account | null) => void) {
  supabase().auth.onAuthStateChange((_event, session) => listener(toAccount(session?.user)))
}

export async function signInWithGoogle(): Promise<string | null> {
  try {
    // Backing out at Google returns with ?error=... and #error=...; the library refuses any later return that still carries them.
    const back = new URL(window.location.href)
    for (const key of ['error', 'error_code', 'error_description']) back.searchParams.delete(key)
    back.hash = ''
    const { error } = await supabase().auth.signInWithOAuth({ provider: 'google', options: { redirectTo: back.href } })
    return error ? 'Sign-in did not start. Try again.' : null
  } catch {
    return 'Sign-in did not start. Check your connection and try again.'
  }
}

// The token comes from Google's button on this site; Supabase checks it and starts the session.
export async function signInWithGoogleToken(token: string, nonce: string): Promise<boolean> {
  const { error } = await supabase().auth.signInWithIdToken({ provider: 'google', token, nonce })
  return !error
}

export async function signOut(): Promise<string | null> {
  try {
    const { error } = await supabase().auth.signOut()
    return error ? 'Sign-out did not finish. Try again.' : null
  } catch {
    return 'Sign-out did not finish. Check your connection and try again.'
  }
}

// Times are compared as milliseconds because Postgres writes timestamps in its own text format.
const asTime = (stamp: string) => new Date(stamp).getTime()

export async function fetchOnline(userId: string): Promise<ProgressFile | null> {
  const { data, error } = await supabase().from('progress').select('data').eq('user_id', userId).maybeSingle()
  if (error) throw error
  const file = data?.data as ProgressFile | undefined
  return file?.app === 'repeats' && file.version === 1 ? file : null
}

// A few bytes instead of the whole row: lets a save learn whether another device wrote since this page last looked.
export async function fetchStamp(userId: string): Promise<number | null> {
  const { data, error } = await supabase().from('progress').select('updated_at').eq('user_id', userId).maybeSingle()
  if (error) throw error
  return data ? asTime(data.updated_at) : null
}

export async function saveOnline(userId: string, file: ProgressFile): Promise<number> {
  const { data, error } = await supabase()
    .from('progress')
    .upsert({ user_id: userId, data: file, updated_at: new Date().toISOString() })
    .select('updated_at')
    .single()
  if (error) throw error
  return asTime(data.updated_at)
}
