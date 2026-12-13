import assert from 'node:assert/strict'
import test from 'node:test'
import { byRepeats, repeatedAtLeast, upNext, type BankQuestion, type QuestionRecord } from './modes.ts'

// Intent: the approved revision-site spec and REPE-3 Up next rule. Most-repeated mode serves questions
// seen in 3 or more runs first; Up next picks daily review when due, else weak weeks, else most repeated,
// and never shows 0 due.

function question(id: string, runs: number, week = 1): BankQuestion {
  return {
    id,
    type: 'single',
    stem: id,
    options: [{ id: 'a', text: 'a' }],
    accepted: ['a'],
    runs: Array.from({ length: runs }, (_, i) => ({ run: `run-${i + 1}`, week, number: i + 1 })),
    sourceUrl: 'https://archive.nptel.ac.in/example.pdf',
    images: [],
    credit: 'NPTEL',
  }
}

function record(correct: boolean, due?: string): QuestionRecord {
  return {
    updatedAt: '2026-12-13T00:00:00.000Z',
    missed: correct ? 0 : 1,
    attempts: [{ at: '2026-12-13T00:00:00.000Z', correct, mode: 'week' }],
    fsrs: due ? { due } : null,
  }
}

test('most repeated puts three runs before two before one', () => {
  const questions = [question('once', 1), question('thrice', 3), question('twice', 2)]
  assert.deepEqual(byRepeats(questions).map((q) => q.id), ['thrice', 'twice', 'once'])
  assert.deepEqual(repeatedAtLeast(questions, 3).map((q) => q.id), ['thrice'])
  assert.equal(repeatedAtLeast(questions, 2).length, 2)
})

test('upNext picks daily review when questions are due', () => {
  const now = new Date('2026-12-13T12:00:00.000Z')
  const questions = [question('q1', 1, 1), question('q2', 1, 1)]
  const records = { q1: record(false, '2026-12-13T10:00:00.000Z') }
  const next = upNext(questions, records, now, 'smart')
  assert.equal(next.mode, 'daily')
  assert.equal(next.button, 'Start daily review')
  assert.match(next.heading, /^1 question is due/)
})

test('upNext suggests weak weeks when nothing is due and a week is under 60%', () => {
  const now = new Date('2026-12-13T12:00:00.000Z')
  const questions = [question('q1', 1, 1), question('q2', 1, 1), question('q3', 1, 3)]
  const records = {
    q1: record(false, '2026-12-20T10:00:00.000Z'),
    q2: record(false, '2026-12-20T10:00:00.000Z'),
    q3: record(false, '2026-12-20T10:00:00.000Z'),
  }
  const next = upNext(questions, records, now, 'smart')
  assert.equal(next.mode, 'weak')
  assert.equal(next.button, 'Practise weak weeks')
  assert.equal(next.heading, 'Week 1 and 3 are under 60%')
  assert.match(next.body, /3 questions you missed/)
})

test('upNext suggests most repeated when nothing is due and no week is weak', () => {
  const now = new Date('2026-12-13T12:00:00.000Z')
  const questions = [question('q1', 1, 1), question('q2', 1, 2)]
  const next = upNext(questions, {}, now, 'smart')
  assert.equal(next.mode, 'repeated')
  assert.equal(next.button, 'Start practising')
  assert.equal(next.heading, 'Start with the most repeated questions')
  assert.doesNotMatch(next.heading + next.body, /0 due/i)
})

test('upNext in daily strategy says nothing is due without a button', () => {
  const now = new Date('2026-12-13T12:00:00.000Z')
  const questions = [question('q1', 1, 1)]
  const fresh = upNext(questions, {}, now, 'daily')
  assert.equal(fresh.mode, null)
  assert.equal(fresh.button, null)
  assert.equal(fresh.heading, 'Nothing to review yet')

  const tried = upNext(questions, { q1: record(true, '2026-12-20T10:00:00.000Z') }, now, 'daily')
  assert.equal(tried.mode, null)
  assert.equal(tried.button, null)
  assert.equal(tried.heading, 'Nothing is due today')
})
