import assert from 'node:assert/strict'
import test from 'node:test'
import { byRepeats, repeatedAtLeast, type BankQuestion } from './modes.ts'

// Intent: the approved revision-site spec. Most-repeated mode serves questions seen in 3 or more runs first,
// and does not invent repeats the bank does not have.

function question(id: string, runs: number): BankQuestion {
  return {
    id,
    type: 'single',
    stem: id,
    options: [{ id: 'a', text: 'a' }],
    accepted: ['a'],
    runs: Array.from({ length: runs }, (_, i) => ({ run: `run-${i + 1}`, week: 1, number: i + 1 })),
    sourceUrl: 'https://archive.nptel.ac.in/example.pdf',
    images: [],
    credit: 'NPTEL',
  }
}

test('most repeated puts three runs before two before one', () => {
  const questions = [question('once', 1), question('thrice', 3), question('twice', 2)]
  assert.deepEqual(byRepeats(questions).map((q) => q.id), ['thrice', 'twice', 'once'])
  assert.deepEqual(repeatedAtLeast(questions, 3).map((q) => q.id), ['thrice'])
  assert.equal(repeatedAtLeast(questions, 2).length, 2)
})
