// User's ask (own-address sign-in): a fresh nonce per try, SHA-256 hex to Google, raw to Supabase.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { newNonce } from './nonce.ts'

test('each try gets its own nonce, and Google is given its SHA-256 hex', async () => {
  const first = await newNonce()
  const second = await newNonce()
  assert.notEqual(first.raw, second.raw)
  for (const { raw, hashed } of [first, second]) assert.equal(hashed, createHash('sha256').update(raw).digest('hex'))
})
