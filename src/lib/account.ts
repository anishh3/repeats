import { useEffect, useState } from 'preact/hooks'
import type { ProgressFile } from './progress'

// The Supabase library lives in its own script, public/build/account.js, which this page loads only for
// a student who signs in, comes back from signing in, or still holds a stored session. Everyone else
// downloads nothing extra. Its address carries a content hash, set by Base.astro, so a cached app.js
// never pairs with a different account.js.
type Backend = typeof import('./supabase-backend')

export type Account = { userId: string; firstName: string }

let scriptUrl = ''
let backend: Promise<Backend> | null = null

export function configureAccounts(url: string | undefined) {
  scriptUrl = url || ''
}

export const accountsEnabled = () => Boolean(scriptUrl)

function load(): Promise<Backend> {
  backend ??= import(/* variable address, so the bundler leaves it for the browser */ scriptUrl) as Promise<Backend>
  return backend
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

// Supabase keeps its session in localStorage under sb-<project>-auth-token, also while it cannot refresh it
// (offline, or the project is paused). A sign-in that was backed out of leaves only a longer key,
// sb-<project>-auth-token-code-verifier, which is not a session.
export function hasStoredSession(): boolean {
  try {
    return Object.keys(window.localStorage).some((key) => /^sb-.+-auth-token$/.test(key))
  } catch {
    return false
  }
}

// A sign-in return carries ?code=.
export const mayBeSignedIn = () => new URLSearchParams(window.location.search).has('code') || hasStoredSession()

let started = false
export function startAccounts() {
  if (!accountsEnabled() || started) return
  started = true
  if (!mayBeSignedIn()) {
    publish(null)
    return
  }
  load().then(
    (b) =>
      b.onAccount((next) => {
        if (next?.userId !== current?.userId || !known) publish(next)
      }),
    () => publish(null),
  )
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
    const b = await load()
    return await b.signInWithGoogle()
  } catch {
    return 'Sign-in did not start. Check your connection and try again.'
  }
}

export async function signOut(): Promise<string | null> {
  try {
    return await (await load()).signOut()
  } catch {
    return 'Sign-out did not finish. Check your connection and try again.'
  }
}

export async function fetchOnline(userId: string): Promise<ProgressFile | null> {
  return (await load()).fetchOnline(userId)
}

export async function fetchStamp(userId: string): Promise<number | null> {
  return (await load()).fetchStamp(userId)
}

export async function saveOnline(userId: string, file: ProgressFile): Promise<number> {
  return (await load()).saveOnline(userId, file)
}
