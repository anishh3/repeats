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
