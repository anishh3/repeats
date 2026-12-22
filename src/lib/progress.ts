import type { QuestionRecord } from './modes'

// Stored in the student's browser under one key. Fields from removed features are not listed here,
// but a stored file is read and written back whole, so anything already stored stays as it was.
export type CourseRecord = {
  examDate: string | null
  dateUpdatedAt: string | null
  openedAt?: string | null
  questions: Record<string, QuestionRecord>
}

export type ProgressFile = {
  app: 'repeats'
  version: 1
  updatedAt: string
  courses: Record<string, CourseRecord>
}

export function emptyProgress(now: string): ProgressFile {
  return { app: 'repeats', version: 1, updatedAt: now, courses: {} }
}
