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

export function weeksIn(questions: BankQuestion[]): number[] {
  const set = new Set<number>()
  for (const q of questions) for (const r of q.runs) set.add(r.week)
  return [...set].sort((a, b) => a - b)
}
