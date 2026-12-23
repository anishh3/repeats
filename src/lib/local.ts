import { mergeProgress } from './backup.ts'
import type { ProgressFile } from './progress'

// The progress kept on this device. A signed-in student's copy is tagged with their id, so answers that did
// not reach the server stay theirs: nobody else on the device reads them or saves them as their own.
export type Store = {
  get: (key: string) => Promise<unknown>
  set: (key: string, value: unknown) => Promise<void>
  del: (key: string) => Promise<void>
}

export const KEY = 'repeats-progress'
const OWNER = 'repeats-owner'
const aside = (userId: string) => `${KEY}:${userId}`

async function read(store: Store, key: string): Promise<ProgressFile | null> {
  const file = (await store.get(key)) as ProgressFile | undefined
  return file?.app === 'repeats' && file.version === 1 ? file : null
}

async function setAside(store: Store, userId: string, file: ProgressFile): Promise<void> {
  const earlier = await read(store, aside(userId))
  await store.set(aside(userId), earlier ? mergeProgress(file, earlier) : file)
}

/** The copy to start from before anyone is known: only one that no student owns. */
export async function unowned(store: Store): Promise<ProgressFile | null> {
  return (await store.get(OWNER)) ? null : read(store, KEY)
}

/**
 * Make the device copy this student's: put another student's copy aside under their id, bring back what was
 * put aside for this one, and return the result.
 */
export async function claim(store: Store, userId: string): Promise<ProgressFile | null> {
  const owner = (await store.get(OWNER)) as string | undefined
  let mine = await read(store, KEY)
  if (owner && owner !== userId) {
    if (mine) await setAside(store, owner, mine)
    await store.del(KEY)
    mine = null
  }
  const kept = await read(store, aside(userId))
  if (kept) mine = mine ? mergeProgress(mine, kept) : kept
  if (mine) await store.set(KEY, mine)
  await store.set(OWNER, userId)
  if (kept) await store.del(aside(userId))
  return mine
}

/** After signing out: drop the copy when it is saved online, otherwise put it aside for its owner. */
export async function release(store: Store, saved: boolean): Promise<void> {
  const owner = (await store.get(OWNER)) as string | undefined
  const file = await read(store, KEY)
  if (owner && file && !saved) await setAside(store, owner, file)
  await store.del(KEY)
  await store.del(OWNER)
}
