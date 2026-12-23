import assert from 'node:assert/strict'
import test from 'node:test'
import { KEY, claim, release, unowned, type Store } from './local.ts'
import type { ProgressFile } from './progress.ts'

// Intent: the UX audit fixes ask that answers which did not reach the server stay with the student who gave
// them, and never join another account on a shared device.

const COURSE = '106106182'
const Q1 = 'q806bc697f3bc776a532f'
const Q2 = 'q00594af587831ed8f768'

function device(): Store & { values: Map<string, unknown> } {
  const values = new Map<string, unknown>()
  return {
    values,
    get: async (key) => structuredClone(values.get(key)),
    set: async (key, value) => void values.set(key, structuredClone(value)),
    del: async (key) => void values.delete(key),
  }
}

function answered(at: string, ...ids: string[]): ProgressFile {
  const questions = Object.fromEntries(
    ids.map((id) => [id, { updatedAt: at, missed: 0, attempts: [{ at, correct: true, mode: 'practice' }], fsrs: null }]),
  )
  return { app: 'repeats', version: 1, updatedAt: at, courses: { [COURSE]: { examDate: null, dateUpdatedAt: null, openedAt: at, questions } } }
}

const ids = (file: ProgressFile | null) => Object.keys(file?.courses[COURSE]?.questions ?? {}).sort()

test('unsaved answers are hidden after sign-out, never reach another student, and return to their owner', async () => {
  const store = device()
  await claim(store, 'asha')
  await store.set(KEY, answered('2026-12-20T10:00:00.000Z', Q1))
  await release(store, false)

  assert.equal(await unowned(store), null)
  assert.equal(await claim(store, 'ravi'), null)
  await release(store, true)
  assert.deepEqual(ids(await claim(store, 'asha')), [Q1])
})

test('a copy still owned is moved aside when another student signs in', async () => {
  const store = device()
  await claim(store, 'asha')
  await store.set(KEY, answered('2026-12-20T10:00:00.000Z', Q1))

  assert.equal(await unowned(store), null)
  assert.equal(await claim(store, 'ravi'), null)
  assert.equal(await store.get(KEY), undefined)
})

test('answers left aside twice are merged, not replaced', async () => {
  const store = device()
  await claim(store, 'asha')
  await store.set(KEY, answered('2026-12-20T10:00:00.000Z', Q1))
  await release(store, false)
  // A second sign-out before the first copy was taken back, as when another tab still held the account.
  await store.set('repeats-owner', 'asha')
  await store.set(KEY, answered('2026-12-21T10:00:00.000Z', Q2))
  await release(store, false)

  assert.deepEqual(ids(await claim(store, 'asha')), [Q2, Q1].sort())
})

test('a saved copy is dropped at sign-out', async () => {
  const store = device()
  await claim(store, 'asha')
  await store.set(KEY, answered('2026-12-20T10:00:00.000Z', Q1))
  await release(store, true)

  assert.equal(store.values.size, 0)
})

test('a copy nobody owns is taken by the student who signs in', async () => {
  const store = device()
  await store.set(KEY, answered('2026-12-20T10:00:00.000Z', Q1))

  assert.deepEqual(ids(await unowned(store)), [Q1])
  assert.deepEqual(ids(await claim(store, 'asha')), [Q1])
  assert.equal(await unowned(store), null)
})
