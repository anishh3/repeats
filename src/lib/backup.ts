import type { QuestionRecord } from './modes'
import type { CourseRecord, ProgressFile } from './progress'

function later(a: string | null | undefined, b: string | null | undefined): string | null {
  if (!a) return b || null
  if (!b) return a
  return a >= b ? a : b
}

// On equal times the local record wins, so signing in never discards what this browser just stored.
function mergeQuestion(local: QuestionRecord | undefined, online: QuestionRecord | undefined): QuestionRecord | undefined {
  if (!local) return online
  if (!online) return local
  return local.updatedAt >= online.updatedAt ? local : online
}

/**
 * Combine this browser's progress with a student's online progress, keeping the newer record of each
 * question by updatedAt. Fields of removed features that either side still carries are kept as they are.
 */
export function mergeProgress(local: ProgressFile, online: ProgressFile): ProgressFile {
  const courses: Record<string, CourseRecord> = {}
  for (const id of new Set([...Object.keys(local.courses), ...Object.keys(online.courses)])) {
    const a = local.courses[id]
    const b = online.courses[id]
    if (!a || !b) {
      courses[id] = a || b
      continue
    }
    const questions: Record<string, QuestionRecord> = {}
    for (const qid of new Set([...Object.keys(a.questions), ...Object.keys(b.questions)])) {
      const merged = mergeQuestion(a.questions[qid], b.questions[qid])
      if (merged) questions[qid] = merged
    }
    const dateFromOnline = (b.dateUpdatedAt || '') > (a.dateUpdatedAt || '')
    courses[id] = {
      ...(dateFromOnline ? { ...a, ...b } : { ...b, ...a }),
      examDate: dateFromOnline ? b.examDate : a.examDate,
      dateUpdatedAt: later(a.dateUpdatedAt, b.dateUpdatedAt),
      openedAt: later(a.openedAt, b.openedAt),
      questions,
    }
  }
  return {
    ...online,
    ...local,
    updatedAt: later(local.updatedAt, online.updatedAt) || local.updatedAt,
    courses,
  }
}
