import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { dueQuestions, needsOptions, weekQuestions, type BankQuestion, type QuestionRecord } from './modes.ts'

// Intent: a question is due once its review time has passed, and a week holds every question asked in that
// week. The questions are real ones from the Python course bank.

const bank: BankQuestion[] = JSON.parse(readFileSync(new URL('../../data/106106182.json', import.meta.url), 'utf8')).questions
const real = (id: string) => bank.find((q) => q.id === id)!

function record(due: string | null): QuestionRecord {
  return { updatedAt: '2026-12-13T00:00:00.000Z', missed: 0, attempts: [], fsrs: due ? { due } : null }
}

test('a question is due once its review time has passed', () => {
  const now = new Date('2026-12-13T12:00:00.000Z')
  const questions = ['q806bc697f3bc776a532f', 'q00594af587831ed8f768', 'q069f93aacf861f73d325', 'qaf6b5706e48a99728cf2'].map(real)
  const records = {
    q806bc697f3bc776a532f: record('2026-12-13T10:00:00.000Z'),
    q00594af587831ed8f768: record('2026-12-14T10:00:00.000Z'),
    q069f93aacf861f73d325: record(null),
  }
  assert.deepEqual(dueQuestions(questions, records, now).map((q) => q.id), ['q806bc697f3bc776a532f'])
})

test('a week holds the questions asked in it', () => {
  const week = weekQuestions(bank, 2)
  assert.equal(week.length, 10)
  assert.ok(week.every((q) => q.runs.some((r) => r.week === 2)))
})

// Intent: Quick recall lists the options under a question whose wording or accepted answer points at them.
test('options are needed when the stem or the accepted answer points at them', () => {
  const needs = (id: string) => needsOptions(real(id))
  // "Which of the following is true?"
  assert.equal(needs('q069f93aacf861f73d325'), true)
  // "What does the following code do?", accepted answer "none of the above"
  assert.equal(needs('q8dc3e00f2b97b7ba6df9'), true)
  // "What does the following code do?", accepted answer "120"
  assert.equal(needs('qaf6b5706e48a99728cf2'), false)
})
