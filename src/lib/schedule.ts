import { createEmptyCard, fsrs, generatorParameters, Rating, State, type Card, type Grade } from 'ts-fsrs'

const scheduler = fsrs(generatorParameters({ enable_fuzz: false }))

export type StoredCard = {
  due: string
  stability: number
  difficulty: number
  elapsed_days: number
  scheduled_days: number
  learning_steps: number
  reps: number
  lapses: number
  state: number
  last_review?: string
}

export function emptyCard(now: Date): StoredCard {
  return toStored(createEmptyCard(now))
}

export function toStored(card: Card): StoredCard {
  return {
    due: card.due.toISOString(),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsed_days: card.elapsed_days,
    scheduled_days: card.scheduled_days,
    learning_steps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    last_review: card.last_review ? card.last_review.toISOString() : undefined,
  }
}

export function fromStored(card: StoredCard): Card {
  return {
    due: new Date(card.due),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsed_days: card.elapsed_days,
    scheduled_days: card.scheduled_days,
    learning_steps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state as State,
    last_review: card.last_review ? new Date(card.last_review) : undefined,
  }
}

export function examLatest(examDate: string): Date {
  const [y, m, d] = examDate.split('-').map(Number)
  return new Date(y, m - 1, d - 2, 23, 59, 59, 999)
}

// FSRS does not know the exam date. A review that would land after the exam
// is pulled back to the end of the student's local day, two days before it.
// Once that day has passed, the date is left alone so old answers are not all due at once.
export function capDue(due: Date, examDate: string | null, now = new Date()): Date {
  if (!examDate) return due
  const latest = examLatest(examDate)
  if (latest.getTime() < now.getTime()) return due
  return due.getTime() > latest.getTime() ? latest : due
}

export function scheduleAnswer(
  card: StoredCard | null,
  knewIt: boolean,
  now: Date,
  examDate: string | null,
): StoredCard {
  const current = card ? fromStored(card) : createEmptyCard(now)
  const grade: Grade = knewIt ? Rating.Good : Rating.Again
  const next = scheduler.next(current, now, grade)
  const due = capDue(next.card.due, examDate, now)
  return toStored({ ...next.card, due })
}

export function isDue(card: StoredCard, now: Date): boolean {
  return new Date(card.due).getTime() <= now.getTime()
}
