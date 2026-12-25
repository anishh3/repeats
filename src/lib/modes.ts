export type RunRef = { run: string; week: number; number: number }
export type BankQuestion = {
  id: string
  type: string
  stem: string
  options: { id: string; text: string; image?: string }[]
  accepted: unknown[]
  runs: RunRef[]
  sourceUrl: string
  images: string[]
  credit: string
}

/** A course's data file, as far as the pages read it. */
export type CourseFile = {
  courseId: string
  title: string
  instructor: string
  institute: string
  verification: string
  questions: BankQuestion[]
}

export type Attempt = { at: string; correct: boolean; mode: string }
export type QuestionRecord = {
  updatedAt: string
  missed: number
  attempts: Attempt[]
  fsrs: { due: string } | null
}

export function weekQuestions(questions: BankQuestion[], week: number): BankQuestion[] {
  return questions.filter((q) => q.runs.some((r) => r.week === week))
}

// Week progress counts only answers given in a week: a Quick recall self-mark does not start a week.
export function weekAnswer(record: QuestionRecord | undefined): Attempt | undefined {
  return record?.attempts.filter((attempt) => attempt.mode === 'week').at(-1)
}

export function weeksIn(questions: BankQuestion[]): number[] {
  const set = new Set<number>()
  for (const q of questions) for (const r of q.runs) set.add(r.week)
  return [...set].sort((a, b) => a - b)
}
