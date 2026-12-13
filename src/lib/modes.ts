export type RunRef = { run: string; week: number; number: number }
export type BankQuestion = {
  id: string
  type: string
  stem: string
  options: { id: string; text: string }[]
  accepted: unknown[]
  runs: RunRef[]
  sourceUrl: string
  images: string[]
  credit: string
  solution?: string
}

export type Attempt = { at: string; correct: boolean; mode: string }
export type QuestionRecord = {
  updatedAt: string
  missed: number
  attempts: Attempt[]
  fsrs: { due: string } | null
}

export function runCount(question: BankQuestion): number {
  return question.runs.length
}

export function weekQuestions(questions: BankQuestion[], week: number): BankQuestion[] {
  return questions.filter((q) => q.runs.some((r) => r.week === week))
}

export function byRepeats(questions: BankQuestion[]): BankQuestion[] {
  return questions.slice().sort((a, b) => runCount(b) - runCount(a) || a.id.localeCompare(b.id))
}

export function repeatedAtLeast(questions: BankQuestion[], times = 3): BankQuestion[] {
  return byRepeats(questions).filter((q) => runCount(q) >= times)
}

export function weekAccuracy(
  questions: BankQuestion[],
  records: Record<string, QuestionRecord | undefined>,
  week: number,
): number | null {
  const inWeek = weekQuestions(questions, week)
  const attempted = inWeek.filter((q) => (records[q.id]?.attempts.length ?? 0) > 0)
  if (attempted.length === 0) return null
  const correct = attempted.filter((q) => records[q.id]!.attempts.at(-1)!.correct)
  return correct.length / attempted.length
}

export function weakWeekNumbers(
  questions: BankQuestion[],
  records: Record<string, QuestionRecord | undefined>,
  weeks: number[],
): number[] {
  return weeks.filter((week) => {
    const accuracy = weekAccuracy(questions, records, week)
    return accuracy !== null && accuracy < 0.6
  })
}

export function weakWeekQuestions(
  questions: BankQuestion[],
  records: Record<string, QuestionRecord | undefined>,
  weeks: number[],
): BankQuestion[] {
  const weak = new Set(weakWeekNumbers(questions, records, weeks))
  return questions.filter(
    (q) =>
      q.runs.some((r) => weak.has(r.week)) &&
      (records[q.id]?.attempts.length ?? 0) > 0 &&
      records[q.id]!.attempts.at(-1)!.correct === false,
  )
}

export function dueQuestions(
  questions: BankQuestion[],
  records: Record<string, QuestionRecord | undefined>,
  now: Date,
): BankQuestion[] {
  return questions.filter((q) => {
    const due = records[q.id]?.fsrs?.due
    return due !== undefined && new Date(due).getTime() <= now.getTime()
  })
}

export function missedTwice(
  questions: BankQuestion[],
  records: Record<string, QuestionRecord | undefined>,
): BankQuestion[] {
  return questions.filter((q) => (records[q.id]?.missed ?? 0) >= 2)
}

export function sprintQueue(
  questions: BankQuestion[],
  records: Record<string, QuestionRecord | undefined>,
): BankQuestion[] {
  const ids = new Set([
    ...repeatedAtLeast(questions, 3).map((q) => q.id),
    ...missedTwice(questions, records).map((q) => q.id),
  ])
  return byRepeats(questions).filter((q) => ids.has(q.id))
}

export function weeksIn(questions: BankQuestion[]): number[] {
  const set = new Set<number>()
  for (const q of questions) for (const r of q.runs) set.add(r.week)
  return [...set].sort((a, b) => a - b)
}
