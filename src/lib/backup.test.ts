import assert from 'node:assert/strict'
import test from 'node:test'
import { mergeProgress } from './backup.ts'
import type { ProgressFile } from './progress.ts'

// Intent: the captain's ask to store progress per student id. Signing in merges this browser's progress
// with the student's online progress and keeps the newer record of each question by updatedAt.

const COURSE = '106106182'

function file(questions: ProgressFile['courses'][string]['questions'], at: string, examDate: string | null = null): ProgressFile {
  return {
    app: 'repeats',
    version: 1,
    updatedAt: at,
    courses: { [COURSE]: { examDate, dateUpdatedAt: examDate ? at : null, openedAt: at, questions } },
  }
}

const rec = (at: string, correct: boolean, missed: number) => ({
  updatedAt: at,
  missed,
  attempts: [{ at, correct, mode: 'recall' }],
  fsrs: null,
})

test('keeps the newer record of each question and every question found on only one side', () => {
  const browser = file(
    { q1: rec('2026-03-02T09:00:00.000Z', true, 1), q2: rec('2026-03-01T09:00:00.000Z', false, 0), q3: rec('2026-03-02T10:00:00.000Z', true, 0) },
    '2026-03-02T10:00:00.000Z',
  )
  const online = file(
    { q1: rec('2026-03-01T09:00:00.000Z', false, 2), q2: rec('2026-03-03T09:00:00.000Z', true, 1), q4: rec('2026-03-01T12:00:00.000Z', true, 0) },
    '2026-03-03T09:00:00.000Z',
  )
  const { questions } = mergeProgress(browser, online).courses[COURSE]
  assert.equal(questions.q1.updatedAt, '2026-03-02T09:00:00.000Z')
  assert.equal(questions.q1.missed, 1)
  assert.equal(questions.q2.updatedAt, '2026-03-03T09:00:00.000Z')
  assert.equal(questions.q2.attempts[0].correct, true)
  assert.deepEqual(Object.keys(questions).sort(), ['q1', 'q2', 'q3', 'q4'])
})

test('on equal times the browser record is kept', () => {
  const at = '2026-03-02T09:00:00.000Z'
  const merged = mergeProgress(file({ q1: rec(at, true, 0) }, at), file({ q1: rec(at, false, 3) }, at))
  assert.equal(merged.courses[COURSE].questions.q1.missed, 0)
})

test('a course held on one side only is kept whole and the exam date follows the later change', () => {
  const browser = file({ q1: rec('2026-03-01T09:00:00.000Z', true, 0) }, '2026-03-01T09:00:00.000Z', '2026-05-10')
  const online = file({}, '2026-03-04T09:00:00.000Z', '2026-05-20')
  online.courses['106105171'] = { examDate: null, dateUpdatedAt: null, openedAt: null, questions: { q9: rec('2026-03-04T09:00:00.000Z', true, 0) } }
  const merged = mergeProgress(browser, online)
  assert.equal(merged.courses[COURSE].examDate, '2026-05-20')
  assert.equal(merged.courses[COURSE].dateUpdatedAt, '2026-03-04T09:00:00.000Z')
  assert.deepEqual(Object.keys(merged.courses['106105171'].questions), ['q9'])
  assert.deepEqual(Object.keys(merged.courses[COURSE].questions), ['q1'])
  assert.equal(merged.updatedAt, '2026-03-04T09:00:00.000Z')
})
