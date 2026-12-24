import assert from 'node:assert/strict'
import test from 'node:test'
import { mergeProgress } from './backup.ts'
import { weekAnswer } from './modes.ts'
import type { ProgressFile } from './progress.ts'

// Intent: the captain's ask to store progress per student id. Signing in merges this browser's progress
// with the student's online progress; the newer record of each question by updatedAt decides it, and the
// answers of both sides are kept.

const COURSE = '106106182'
// Real questions: four from the Python course and one from the C course.
const Q1 = 'q806bc697f3bc776a532f'
const Q2 = 'q00594af587831ed8f768'
const Q3 = 'q069f93aacf861f73d325'
const Q4 = 'qaf6b5706e48a99728cf2'
const C_QUESTION = 'q2eb6181158549c410c5b'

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
    { [Q1]: rec('2026-03-02T09:00:00.000Z', true, 1), [Q2]: rec('2026-03-01T09:00:00.000Z', false, 0), [Q3]: rec('2026-03-02T10:00:00.000Z', true, 0) },
    '2026-03-02T10:00:00.000Z',
  )
  const online = file(
    { [Q1]: rec('2026-03-01T09:00:00.000Z', false, 2), [Q2]: rec('2026-03-03T09:00:00.000Z', true, 1), [Q4]: rec('2026-03-01T12:00:00.000Z', true, 0) },
    '2026-03-03T09:00:00.000Z',
  )
  const { questions } = mergeProgress(browser, online).courses[COURSE]
  assert.equal(questions[Q1].updatedAt, '2026-03-02T09:00:00.000Z')
  assert.equal(questions[Q1].missed, 1)
  assert.equal(questions[Q2].updatedAt, '2026-03-03T09:00:00.000Z')
  assert.equal(questions[Q2].attempts.at(-1)!.correct, true)
  assert.deepEqual(Object.keys(questions).sort(), [Q1, Q2, Q3, Q4].sort())
})

test('an older answer given in the week survives a newer Quick recall mark', () => {
  const week = { at: '2026-03-01T09:00:00.000Z', correct: false, mode: 'week' }
  const recall = { at: '2026-03-02T09:00:00.000Z', correct: true, mode: 'recall' }
  const online = file({ [Q1]: { updatedAt: week.at, missed: 1, attempts: [week], fsrs: null } }, week.at)
  const browser = file({ [Q1]: { updatedAt: recall.at, missed: 0, attempts: [recall], fsrs: null } }, recall.at)
  const merged = mergeProgress(browser, online).courses[COURSE].questions[Q1]
  assert.deepEqual(merged.attempts, [week, recall])
  assert.deepEqual(weekAnswer(merged), week)
  assert.equal(merged.updatedAt, recall.at)
  // Merging the same online copy again adds nothing.
  assert.deepEqual(mergeProgress(file({ [Q1]: merged }, recall.at), online).courses[COURSE].questions[Q1].attempts, [week, recall])
})

test('on equal times the browser record is kept', () => {
  const at = '2026-03-02T09:00:00.000Z'
  const merged = mergeProgress(file({ [Q1]: rec(at, true, 0) }, at), file({ [Q1]: rec(at, false, 3) }, at))
  assert.equal(merged.courses[COURSE].questions[Q1].missed, 0)
  assert.deepEqual(merged.courses[COURSE].questions[Q1].attempts, [{ at, correct: true, mode: 'recall' }])
})

test('a course held on one side only is kept whole and the exam date follows the later change', () => {
  const browser = file({ [Q1]: rec('2026-03-01T09:00:00.000Z', true, 0) }, '2026-03-01T09:00:00.000Z', '2026-05-10')
  const online = file({}, '2026-03-04T09:00:00.000Z', '2026-05-20')
  online.courses['106105171'] = { examDate: null, dateUpdatedAt: null, openedAt: null, questions: { [C_QUESTION]: rec('2026-03-04T09:00:00.000Z', true, 0) } }
  const merged = mergeProgress(browser, online)
  assert.equal(merged.courses[COURSE].examDate, '2026-05-20')
  assert.equal(merged.courses[COURSE].dateUpdatedAt, '2026-03-04T09:00:00.000Z')
  assert.deepEqual(Object.keys(merged.courses['106105171'].questions), [C_QUESTION])
  assert.deepEqual(Object.keys(merged.courses[COURSE].questions), [Q1])
  assert.equal(merged.updatedAt, '2026-03-04T09:00:00.000Z')
})
