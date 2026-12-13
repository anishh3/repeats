// The 65% share is how much of the exam is lifted from assignments.
// It is not the 75-mark exam weight, and the 25 is not that share either.
export const DEFAULT_ASSIGNMENT_SHARE = 0.65
export const EXAM_WEIGHT = 75
export const ASSIGNMENT_WEIGHT = 25
export const ASSIGNMENT_MINIMUM = 10
export const EXAM_MINIMUM = 30

export const BANDS = [
  { min: 90, name: 'Elite + Gold' },
  { min: 75, name: 'Elite + Silver' },
  { min: 60, name: 'Elite' },
  { min: 40, name: 'Pass' },
] as const

export type BandName = (typeof BANDS)[number]['name'] | 'Below pass'

export type ScoreInput = {
  share: number
  correct: number
  asked: number
  assignmentMarks: number
}

export type Score = {
  accuracy: number
  examOutOf100: number
  examOutOf75: number
  assignmentMarks: number
  total: number
  band: BandName
  maxExamFromAssignments: number
  assignmentMinimumMet: boolean
  examMinimumMet: boolean
}

export function round1(n: number): number {
  const sign = n < 0 ? -1 : 1
  return (sign * Math.round(Math.abs(n) * 10)) / 10
}

export function bandFor(total: number): BandName {
  for (const band of BANDS) {
    if (total >= band.min) return band.name
  }
  return 'Below pass'
}

export function scoreMock(input: ScoreInput): Score {
  const accuracy = input.asked === 0 ? 0 : input.correct / input.asked
  const examOutOf100 = input.share * accuracy * 100
  const examOutOf75 = examOutOf100 * (EXAM_WEIGHT / 100)
  const total = examOutOf75 + input.assignmentMarks
  return {
    accuracy,
    examOutOf100,
    examOutOf75,
    assignmentMarks: input.assignmentMarks,
    total,
    band: bandFor(total),
    maxExamFromAssignments: input.share * 100 * (EXAM_WEIGHT / 100),
    assignmentMinimumMet: input.assignmentMarks >= ASSIGNMENT_MINIMUM,
    examMinimumMet: examOutOf75 >= EXAM_MINIMUM,
  }
}

export type QuestionLike = {
  type: string
  accepted: unknown[]
}

export function isCorrect(question: QuestionLike, picked: string[]): boolean {
  if (question.type === 'single' || question.type === 'multiple') {
    const want = [...(question.accepted as string[])].sort()
    const got = [...picked].sort()
    if (want.length !== got.length) return false
    return want.every((id, i) => id === got[i])
  }
  if (question.type === 'numeric') {
    const n = Number(picked[0])
    if (!Number.isFinite(n)) return false
    return (question.accepted as Array<{ value?: number; min?: number; max?: number }>).some((a) =>
      a.value !== undefined ? n === a.value : n >= (a.min ?? n) && n <= (a.max ?? n),
    )
  }
  if (question.type === 'fill') {
    const t = (picked[0] || '').trim().toLowerCase()
    return (question.accepted as Array<{ text: string }>).some((a) => a.text.trim().toLowerCase() === t)
  }
  return false
}
