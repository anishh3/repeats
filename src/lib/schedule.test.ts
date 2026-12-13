import assert from 'node:assert/strict'
import test from 'node:test'
import { fsrs, generatorParameters, Rating, State, type Card } from 'ts-fsrs'
import { capDue, scheduleAnswer, type StoredCard } from './schedule.ts'

// Intent: the approved revision-site spec. The last pass is at least 2 days before the exam.
// Exam 10 March 2026, so the latest due calendar day is 8 March 2026.

const now = new Date('2026-03-01T00:00:00.000Z')
const exam = '2026-03-10'

test('a review FSRS would place after the exam is pulled back to 8 March 2026', () => {
  const mature: Card = {
    due: now,
    stability: 80,
    difficulty: 5,
    elapsed_days: 30,
    scheduled_days: 30,
    learning_steps: 0,
    reps: 8,
    lapses: 0,
    state: State.Review,
    last_review: new Date('2026-01-30T00:00:00.000Z'),
  }
  const raw = fsrs(generatorParameters({ enable_fuzz: false })).next(mature, now, Rating.Good)
  assert.ok(raw.card.due.toISOString().slice(0, 10) > exam)
  const stored: StoredCard = {
    due: mature.due.toISOString(),
    stability: mature.stability,
    difficulty: mature.difficulty,
    elapsed_days: mature.elapsed_days,
    scheduled_days: mature.scheduled_days,
    learning_steps: mature.learning_steps,
    reps: mature.reps,
    lapses: mature.lapses,
    state: mature.state,
    last_review: mature.last_review?.toISOString(),
  }
  const capped = new Date(scheduleAnswer(stored, true, now, exam).due)
  assert.equal(capped.getFullYear(), 2026)
  assert.equal(capped.getMonth(), 2)
  assert.equal(capped.getDate(), 8)
  const limited = capDue(raw.card.due, exam, now)
  assert.equal(limited.getFullYear(), 2026)
  assert.equal(limited.getMonth(), 2)
  assert.equal(limited.getDate(), 8)
})

test('after the last-pass day, a review keeps the FSRS date', () => {
  const late = new Date('2026-03-20T00:00:00.000Z')
  const mature: Card = {
    due: late,
    stability: 80,
    difficulty: 5,
    elapsed_days: 30,
    scheduled_days: 30,
    learning_steps: 0,
    reps: 8,
    lapses: 0,
    state: State.Review,
    last_review: new Date('2026-03-01T00:00:00.000Z'),
  }
  const raw = fsrs(generatorParameters({ enable_fuzz: false })).next(mature, late, Rating.Good)
  const stored: StoredCard = {
    due: mature.due.toISOString(),
    stability: mature.stability,
    difficulty: mature.difficulty,
    elapsed_days: mature.elapsed_days,
    scheduled_days: mature.scheduled_days,
    learning_steps: mature.learning_steps,
    reps: mature.reps,
    lapses: mature.lapses,
    state: mature.state,
    last_review: mature.last_review?.toISOString(),
  }
  assert.equal(scheduleAnswer(stored, true, late, exam).due, raw.card.due.toISOString())
})
