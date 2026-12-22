import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js'
import { useEffect, useState } from 'preact/hooks'
import type { ProgressFile } from './progress'

// Replaced at build time from PUBLIC_SUPABASE_URL and PUBLIC_SUPABASE_PUBLISHABLE_KEY (see scripts/app-options.mjs).
// Only the public publishable key is bundled; row-level security in schema/supabase.sql is what protects the data.
declare const __SUPABASE_URL__: string
declare const __SUPABASE_KEY__: string

export type Account = { userId: string; firstName: string }

export const accountsEnabled = Boolean(__SUPABASE_URL__ && __SUPABASE_KEY__)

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
  return { userId: user.id, firstName: first }
}

type Listener = (account: Account | null) => void
const listeners = new Set<Listener>()
let current: Account | null = null
let known = false

function publish(account: Account | null) {
  current = account
  known = true
  for (const listener of listeners) listener(account)
}

let started = false
// Reads the stored session once and then follows sign-in and sign-out for the rest of the page's life.
export function startAccounts() {
  if (!accountsEnabled || started) return
  started = true
  // The first event is INITIAL_SESSION, which carries the stored session (or none).
  supabase().auth.onAuthStateChange((_event, session) => {
    const next = toAccount(session?.user)
    if (next?.userId !== current?.userId || !known) publish(next)
  })
}

// `account` is undefined until the stored session has been read, so the header never flashes the wrong button.
export function useAccount(): Account | null | undefined {
  const [account, setAccount] = useState<Account | null | undefined>(known ? current : undefined)
  useEffect(() => {
    const listener: Listener = (next) => setAccount(next)
    listeners.add(listener)
    if (known) setAccount(current)
    return () => {
      listeners.delete(listener)
    }
  }, [])
  return account
}

export type SyncState = 'idle' | 'ok' | 'failed'
const syncListeners = new Set<(state: SyncState) => void>()
let syncState: SyncState = 'idle'

export function setSync(state: SyncState) {
  syncState = state
  for (const listener of syncListeners) listener(state)
}

export const lastSaveSucceeded = () => syncState === 'ok'

export function useSync(): SyncState {
  const [state, setState] = useState<SyncState>(syncState)
  useEffect(() => {
    syncListeners.add(setState)
    setState(syncState)
    return () => {
      syncListeners.delete(setState)
    }
  }, [])
  return state
}

// Both return a short message when Supabase or the network refuses, and null when they worked.
export async function signInWithGoogle(): Promise<string | null> {
  try {
    const { error } = await supabase().auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.href } })
    return error ? 'Sign-in did not start. Try again.' : null
  } catch {
    return 'Sign-in did not start. Check your connection and try again.'
  }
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

export async function fetchOnline(userId: string): Promise<{ file: ProgressFile | null; stamp: number } | null> {
  const { data, error } = await supabase().from('progress').select('data, updated_at').eq('user_id', userId).maybeSingle()
  if (error) throw error
  if (!data) return null
  const file = data.data as ProgressFile | undefined
  return { file: file?.app === 'repeats' && file.version === 1 ? file : null, stamp: asTime(data.updated_at) }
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
