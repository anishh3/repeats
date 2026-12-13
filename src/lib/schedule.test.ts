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
  const capped = scheduleAnswer(stored, true, now, exam)
  assert.equal(capped.due.slice(0, 10), '2026-03-08')
  assert.equal(capDue(raw.card.due, exam).toISOString().slice(0, 10), '2026-03-08')
})
