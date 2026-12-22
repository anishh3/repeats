import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js'
import { useEffect, useState } from 'preact/hooks'
import type { ProgressFile } from './progress'

// Replaced at build time from PUBLIC_SUPABASE_URL and PUBLIC_SUPABASE_ANON_KEY (see scripts/app-options.mjs).
// Only the public anon key is bundled; row-level security in schema/supabase.sql is what protects the data.
declare const __SUPABASE_URL__: string
declare const __SUPABASE_ANON_KEY__: string

export type Account = { userId: string; firstName: string }

export const accountsEnabled = Boolean(__SUPABASE_URL__ && __SUPABASE_ANON_KEY__)

let client: SupabaseClient | null = null
function supabase(): SupabaseClient {
  client ??= createClient(__SUPABASE_URL__, __SUPABASE_ANON_KEY__, { auth: { flowType: 'pkce' } })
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
  const auth = supabase().auth
  auth.getSession().then(({ data }) => publish(toAccount(data.session?.user)))
  auth.onAuthStateChange((_event, session) => {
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

export async function signInWithGoogle(): Promise<void> {
  await supabase().auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.href } })
}

export async function signOut(): Promise<void> {
  await supabase().auth.signOut()
}

export async function fetchOnline(userId: string): Promise<ProgressFile | null> {
  const { data, error } = await supabase().from('progress').select('data').eq('user_id', userId).maybeSingle()
  if (error) throw error
  const file = data?.data as ProgressFile | undefined
  return file?.app === 'repeats' && file.version === 1 ? file : null
}

export async function saveOnline(userId: string, file: ProgressFile): Promise<void> {
  const { error } = await supabase()
    .from('progress')
    .upsert({ user_id: userId, data: file, updated_at: new Date().toISOString() })
  if (error) throw error
}
