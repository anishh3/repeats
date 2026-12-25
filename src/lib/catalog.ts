import { readFileSync } from 'node:fs'
import type { CourseFile } from './modes'
import { slugsFor } from './slug'

export type CourseEntry = {
  courseId: string
  title: string
  instructor: string
  institute: string
  discipline: string
  file: string
  questionCount: number
  runs: string[]
  verification: string
  slug: string
}

export function loadCourses(): CourseEntry[] {
  const index = JSON.parse(readFileSync('data/index.json', 'utf8')) as { courses: Omit<CourseEntry, 'slug'>[] }
  const slugs = slugsFor(index.courses)
  return index.courses.map((course) => ({ ...course, slug: slugs.get(course.courseId) || '' }))
}

export function courseFile(courseId: string): CourseFile {
  return JSON.parse(readFileSync(`data/${courseId}.json`, 'utf8')) as CourseFile
}

// Width and height of a lossless (VP8L) or extended (VP8X) WebP, from its header.
function webpSize(bytes: Buffer): [number, number] | null {
  const kind = bytes.toString('latin1', 12, 16)
  if (kind === 'VP8L') {
    const bits = bytes.readUInt32LE(21)
    return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1]
  }
  if (kind === 'VP8X') return [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1]
  return null
}

// Practice pages carry each picture's size, so its space is held before it arrives.
export function imageSizes(courseId: string): Record<string, [number, number]> {
  const sizes: Record<string, [number, number]> = {}
  const pictures = courseFile(courseId).questions.flatMap((question) =>
    [...question.images, ...question.options.flatMap((option) => option.image ?? [])])
  for (const path of pictures) {
    const size = webpSize(readFileSync(path))
    if (size) sizes[path] = size
  }
  return sizes
}

export function courseBySlug(slug: string): CourseEntry | undefined {
  return loadCourses().find((course) => course.slug === slug)
}

function questionsOf(courseId: string): { runs: { week: number }[] }[] {
  const file = JSON.parse(readFileSync(`data/${courseId}.json`, 'utf8')) as {
    questions: { runs: { week: number }[] }[]
  }
  return file.questions
}

export function weeksFor(courseId: string): number[] {
  return [...weekCounts(courseId).keys()].sort((a, b) => a - b)
}

/** Questions per week, counting a question once in each week it was asked. */
export function weekCounts(courseId: string): Map<number, number> {
  const counts = new Map<number, number>()
  for (const question of questionsOf(courseId)) {
    for (const week of new Set(question.runs.map((run) => run.week))) counts.set(week, (counts.get(week) || 0) + 1)
  }
  return counts
}
