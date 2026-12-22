import assert from 'node:assert/strict'
import test from 'node:test'
import { dueQuestions, weekQuestions, type BankQuestion, type QuestionRecord } from './modes.ts'

// Intent: the captain kept "Continue revising" with how many are due, and week practice. A question is due
// once its review time has passed; a week holds every question asked in that week.

function question(id: string, week: number): BankQuestion {
  return {
    id,
    type: 'single',
    stem: id,
    options: [{ id: 'a', text: 'a' }],
    accepted: ['a'],
    runs: [{ run: 'noc20-cs35', week, number: 1 }],
    sourceUrl: 'https://archive.nptel.ac.in/example.pdf',
    images: [],
    credit: 'NPTEL',
  }
}

function record(due: string | null): QuestionRecord {
  return { updatedAt: '2026-12-13T00:00:00.000Z', missed: 0, attempts: [], fsrs: due ? { due } : null }
}

test('a question is due once its review time has passed', () => {
  const now = new Date('2026-12-13T12:00:00.000Z')
  const questions = [question('q1', 1), question('q2', 1), question('q3', 2), question('q4', 2)]
  const records = {
    q1: record('2026-12-13T10:00:00.000Z'),
    q2: record('2026-12-14T10:00:00.000Z'),
    q3: record(null),
  }
  assert.deepEqual(dueQuestions(questions, records, now).map((q) => q.id), ['q1'])
})

test('a week holds the questions asked in it', () => {
  const questions = [question('q1', 1), question('q2', 2), question('q3', 2)]
  assert.deepEqual(weekQuestions(questions, 2).map((q) => q.id), ['q2', 'q3'])
})
