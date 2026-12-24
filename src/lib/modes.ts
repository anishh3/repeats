import { fromMarkdown } from './markdown.ts'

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

// Week progress counts only answers given in a week: a Quick recall self-mark does not start a week.
export function weekAnswer(record: QuestionRecord | undefined): Attempt | undefined {
  return record?.attempts.filter((attempt) => attempt.mode === 'week').at(-1)
}

// Quick recall hides the options, except where the stem's wording or the accepted answer points at them.
export function needsOptions(question: BankQuestion): boolean {
  const accepted = new Set(question.accepted as string[])
  return (
    /(which|what)( \w+){0,3} (of|among|from) (the )?(following|these|below)|following (statements?|options?)|of the following (is|are)|(following|below) (is|are) (not )?(true|false|correct|incorrect)/i.test(question.stem) ||
    question.options.some((o) => accepted.has(o.id) && /^(all|none|both|either|neither)\b/i.test(fromMarkdown(o.text)))
  )
}

export function weeksIn(questions: BankQuestion[]): number[] {
  const set = new Set<number>()
  for (const q of questions) for (const r of q.runs) set.add(r.week)
  return [...set].sort((a, b) => a - b)
}
