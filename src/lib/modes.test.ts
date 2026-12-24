import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { weekAnswer, weekQuestions, type BankQuestion, type QuestionRecord } from './modes.ts'

// Intent: a week holds every question asked in that week. The questions are real ones from the Python course
// bank.

const bank: BankQuestion[] = JSON.parse(readFileSync(new URL('../../data/106106182.json', import.meta.url), 'utf8')).questions

test('a week holds the questions asked in it', () => {
  const week = weekQuestions(bank, 2)
  assert.equal(week.length, 10)
  assert.ok(week.every((q) => q.runs.some((r) => r.week === 2)))
})

// Intent: week progress counts only answers given in the week, not Quick recall self-marks.
test('a Quick recall self-mark is not an answer to the week', () => {
  const recall = { at: '2026-12-21T10:00:00.000Z', correct: true, mode: 'recall' }
  const inWeek = { at: '2026-12-20T10:00:00.000Z', correct: false, mode: 'week' }
  const record = (...attempts: QuestionRecord['attempts']): QuestionRecord => ({ updatedAt: recall.at, missed: 0, attempts, fsrs: null })
  assert.equal(weekAnswer(record(recall)), undefined)
  assert.deepEqual(weekAnswer(record(inWeek, recall)), inWeek)
})
