import type { QuestionRecord } from './modes'

export type CourseRecord = {
  examDate: string | null
  assignmentMarks: number | null
  dateUpdatedAt: string | null
  marksUpdatedAt: string | null
  openedAt?: string | null
  questions: Record<string, QuestionRecord>
  lastMock: unknown | null
  lastMockAt: string | null
}

export type ProgressFile = {
  app: 'repeats'
  version: 1
  updatedAt: string
  lastBackupAt: string | null
  courses: Record<string, CourseRecord>
}

export function emptyProgress(now: string): ProgressFile {
  return { app: 'repeats', version: 1, updatedAt: now, lastBackupAt: null, courses: {} }
}

function later(a: string | null, b: string | null): string | null {
  if (!a) return b
  if (!b) return a
  return a >= b ? a : b
}

function mergeQuestion(local: QuestionRecord | undefined, incoming: QuestionRecord | undefined): QuestionRecord | undefined {
  if (!local) return incoming
  if (!incoming) return local
  return local.updatedAt >= incoming.updatedAt ? local : incoming
}

export function mergeProgress(local: ProgressFile, incoming: ProgressFile): ProgressFile {
  const courseIds = new Set([...Object.keys(local.courses), ...Object.keys(incoming.courses)])
  const courses: Record<string, CourseRecord> = {}
  for (const id of courseIds) {
    const a = local.courses[id]
    const b = incoming.courses[id]
    if (!a || !b) {
      courses[id] = a || b
      continue
    }
    const questions: Record<string, QuestionRecord> = {}
    for (const qid of new Set([...Object.keys(a.questions), ...Object.keys(b.questions)])) {
      const merged = mergeQuestion(a.questions[qid], b.questions[qid])
      if (merged) questions[qid] = merged
    }
    const dateFromB = (b.dateUpdatedAt || '') >= (a.dateUpdatedAt || '')
    const marksFromB = (b.marksUpdatedAt || '') >= (a.marksUpdatedAt || '')
    const mockFromB = (b.lastMockAt || '') >= (a.lastMockAt || '')
    courses[id] = {
      examDate: dateFromB ? b.examDate : a.examDate,
      dateUpdatedAt: later(a.dateUpdatedAt, b.dateUpdatedAt),
      assignmentMarks: marksFromB ? b.assignmentMarks : a.assignmentMarks,
      marksUpdatedAt: later(a.marksUpdatedAt, b.marksUpdatedAt),
      questions,
      openedAt: later(a.openedAt || null, b.openedAt || null),
      lastMock: mockFromB ? b.lastMock : a.lastMock,
      lastMockAt: later(a.lastMockAt, b.lastMockAt),
    }
  }
  return {
    app: 'repeats',
    version: 1,
    updatedAt: later(local.updatedAt, incoming.updatedAt) || local.updatedAt,
    lastBackupAt: later(local.lastBackupAt, incoming.lastBackupAt),
    courses,
  }
}

export const QR_CHUNK = 700

export function encodeQrChunks(json: string): string[] {
  const parts: string[] = []
  for (let i = 0; i < json.length; i += QR_CHUNK) parts.push(json.slice(i, i + QR_CHUNK))
  return parts.map((part, i) => `repeats:${i + 1}/${parts.length}:${part}`)
}

export function decodeQrChunks(chunks: string[]): string {
  const parsed = chunks.map((chunk) => {
    const match = /^repeats:(\d+)\/(\d+):(.*)$/s.exec(chunk)
    if (!match) throw new Error('not-a-repeats-code')
    return { n: Number(match[1]), total: Number(match[2]), body: match[3] }
  })
  const total = parsed[0]?.total
  if (!total || parsed.some((p) => p.total !== total)) throw new Error('mixed-codes')
  const byN = new Map(parsed.map((p) => [p.n, p.body]))
  let out = ''
  for (let n = 1; n <= total; n++) {
    const body = byN.get(n)
    if (body === undefined) throw new Error('missing-code')
    out += body
  }
  return out
}
