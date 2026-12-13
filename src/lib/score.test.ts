import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { isCorrect, round1, scoreMock } from './score.ts'

// Intent: the approved revision-site spec. The 25/75 final score is separate
// from the 60-70% share of exam questions taken from assignments.
// 40/50 at 65% is 52/100, times 0.75 is 39, plus 21.5 is 60.5.
// A perfect mock with no assignment marks floors at 48.75, not 75 and not 100.

test('a 40 of 50 mock at the default share totals 60.5 and stays a floor', () => {
  const scored = scoreMock({ share: 0.65, correct: 40, asked: 50, assignmentMarks: 21.5 })
  assert.equal(scored.examOutOf100, 52)
  assert.equal(scored.examOutOf75, 39)
  assert.equal(scored.total, 60.5)
  assert.equal(scored.band, 'Elite')
  assert.equal(scored.assignmentMinimumMet, true)
  assert.equal(scored.examMinimumMet, true)
  assert.equal(round1(scored.maxExamFromAssignments), 48.8)
})

test('a perfect mock does not become a full exam mark', () => {
  const scored = scoreMock({ share: 0.65, correct: 50, asked: 50, assignmentMarks: 0 })
  assert.equal(scored.examOutOf75, 48.75)
  assert.equal(scored.total, 48.75)
  assert.notEqual(scored.total, 75)
  assert.notEqual(scored.total, 100)
  assert.equal(scored.band, 'Pass')
  assert.equal(scored.examMinimumMet, true)
  assert.equal(scored.assignmentMinimumMet, false)
})

test('grading uses the option id, not the display position', () => {
  const bank = JSON.parse(readFileSync('data/106106182.json', 'utf8')) as {
    questions: { id: string; type: string; accepted: string[] }[]
  }
  const question = bank.questions.find((item) => item.id === 'q72e0dbe3df95fa008fd3')
  assert.ok(question)
  assert.equal(question.accepted[0], 'd')
  assert.equal(isCorrect(question, ['d']), true)
  assert.equal(isCorrect(question, ['a']), false)
})
