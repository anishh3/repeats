import { useEffect, useState } from 'preact/hooks'
import type { ProgressFile } from './progress'
import { drawGoogleButton, loadGoogle } from './google-button'

// Replaced at build time (see scripts/app-options.mjs). Empty: sign-in leaves the page through Supabase.
declare const __GOOGLE_CLIENT_ID__: string

// The Supabase library lives in its own script, public/build/account.js, which this page loads only for
// a student who signs in, comes back from signing in, or still holds a stored session. Everyone else
// downloads nothing extra. Its address carries a content hash, set by Base.astro, so a cached app.js
// never pairs with a different account.js.
type Backend = typeof import('./supabase-backend')

export type Account = { userId: string; firstName: string; name: string; email: string; picture: string }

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
  if (account) closeGoogle()
  // The server-drawn page and the app both hide guest wording by this class.
  document.documentElement.classList.toggle('signed', Boolean(account))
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

// The student the stored session belongs to, readable before the library has loaded and while offline.
export function sessionUserId(): string | null {
  try {
    const key = Object.keys(window.localStorage).find((k) => /^sb-.+-auth-token$/.test(k))
    return (key && JSON.parse(window.localStorage.getItem(key) || 'null')?.user?.id) || null
  } catch {
    return null
  }
}

let signInProblem: string | null = null
const problemListeners = new Set<(problem: string | null) => void>()

function setSignInProblem(problem: string | null) {
  signInProblem = problem
  for (const listener of problemListeners) listener(problem)
}

export function useSignInProblem(): string | null {
  const [problem, setProblem] = useState(signInProblem)
  useEffect(() => {
    problemListeners.add(setProblem)
    setProblem(signInProblem)
    return () => {
      problemListeners.delete(setProblem)
    }
  }, [])
  return problem
}

const FAILED = 'Google sign-in did not work. You are not signed in. Try again.'
const CANCELLED = 'Sign-in was cancelled. You are not signed in.'

function cleanAddress(names: string[]) {
  const url = new URL(window.location.href)
  for (const name of names) url.searchParams.delete(name)
  if (new URLSearchParams(url.hash.slice(1)).has('error')) url.hash = ''
  window.history.replaceState(window.history.state, '', url)
}

// A return from Google that did not sign in carries error= in the query or the fragment. It is read once
// and taken out of the address, so a reload or a shared link does not repeat the message.
function takeReturnError() {
  const url = new URL(window.location.href)
  const error = url.searchParams.get('error') || new URLSearchParams(url.hash.slice(1)).get('error')
  if (!error) return
  cleanAddress(['error', 'error_code', 'error_description', 'code'])
  setSignInProblem(error === 'access_denied' ? CANCELLED : FAILED)
}

// A sign-in return carries ?code=.
export const mayBeSignedIn = () => new URLSearchParams(window.location.search).has('code') || hasStoredSession()

// A page that started as a guest's has not loaded the library, so a sign-in in Google's window begins this.
let watching = false
function watch(b: Backend, returning: boolean) {
  if (watching) return
  watching = true
  b.onAccount((next) => {
    if (returning && !next && !known) {
      cleanAddress(['code'])
      setSignInProblem(FAILED)
    }
    if (next?.userId !== current?.userId || !known) publish(next)
  })
}

let started = false
export function startAccounts() {
  if (!accountsEnabled() || started) return
  started = true
  takeReturnError()
  const returning = new URLSearchParams(window.location.search).has('code')
  if (!mayBeSignedIn()) {
    publish(null)
    return
  }
  load().then(
    (b) => watch(b, returning),
    () => {
      if (returning) setSignInProblem(FAILED)
      publish(null)
    },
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

export type SyncState = 'idle' | 'saving' | 'ok' | 'failed'
const syncListeners = new Set<(state: SyncState) => void>()
let syncState: SyncState = 'idle'

export function setSync(state: SyncState) {
  syncState = state
  for (const listener of syncListeners) listener(state)
}

export const syncFailed = () => syncState === 'failed'

// The app owns saving; the account menu asks it to save everything before signing out.
let saver: (() => Promise<boolean>) | null = null
export function registerSaver(next: () => Promise<boolean>) {
  saver = next
}
export const saveNow = () => (saver ? saver() : Promise.resolve(false))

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

// Returns a short message when Supabase or the network refuses, and null when it worked.
async function signInWithGoogle(): Promise<string | null> {
  try {
    const b = await load()
    return await b.signInWithGoogle()
  } catch {
    return 'Sign-in did not start. Check your connection and try again.'
  }
}

// Where Google's button stands now: in the first-visit box, the header or the guest notice.
export type GooglePlace = 'box' | 'header' | 'note'
let googlePlace: GooglePlace | null = null
let presses = 0
const placeListeners = new Set<(place: GooglePlace | null) => void>()

function setGooglePlace(place: GooglePlace | null) {
  googlePlace = place
  for (const listener of placeListeners) listener(place)
}

export function useGooglePlace(): GooglePlace | null {
  const [place, setPlace] = useState(googlePlace)
  useEffect(() => {
    placeListeners.add(setPlace)
    setPlace(googlePlace)
    return () => {
      placeListeners.delete(setPlace)
    }
  }, [])
  return place
}

export function closeGoogle() {
  presses += 1
  setGooglePlace(null)
}

// A press on a sign-in button. Google's button is shown at `place`; if it cannot be, the page leaves for
// Google through Supabase instead, and `leaving` says so.
export async function openGoogle(place: GooglePlace): Promise<{ leaving?: boolean; problem?: string }> {
  setSignInProblem(null)
  closeGoogle()
  const press = presses
  if (__GOOGLE_CLIENT_ID__) {
    try {
      await Promise.all([loadGoogle(), load()])
      if (press === presses) setGooglePlace(place)
      return {}
    } catch {
      // The redirect through Supabase, below, takes over.
    }
  }
  // It waits for the library before leaving, and the press can be called off during that wait.
  await load().catch(() => {})
  if (press !== presses) return {}
  const problem = await signInWithGoogle()
  return problem ? { problem } : { leaving: true }
}

export async function drawGoogle(box: HTMLElement): Promise<void> {
  try {
    await drawGoogleButton(box, __GOOGLE_CLIENT_ID__, async (token, nonce) => {
      setSignInProblem(null)
      try {
        const b = await load()
        if (await b.signInWithGoogleToken(token, nonce)) return watch(b, false)
      } catch {
        // No connection ends in the same message as a refusal.
      }
      setSignInProblem(FAILED)
      // The next try needs its own nonce.
      if (box.isConnected) void drawGoogle(box)
    })
  } catch {
    closeGoogle()
    setSignInProblem(FAILED)
  }
}

// Returns a short message when Supabase or the network refuses, and null when it worked.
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
