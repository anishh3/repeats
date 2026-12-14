import { readFileSync } from 'node:fs'
import { slugsFor } from './slug'

export type CourseEntry = {
  courseId: string
  title: string
  instructor: string
  institute: string
  discipline: string
  file: string
  questionCount: number
  repeatedQuestionCount: number
  runs: string[]
  verification: string
  slug: string
}

export function loadCourses(): CourseEntry[] {
  const index = JSON.parse(readFileSync('data/index.json', 'utf8')) as { courses: Omit<CourseEntry, 'slug'>[] }
  const slugs = slugsFor(index.courses)
  return index.courses.map((course) => ({ ...course, slug: slugs.get(course.courseId) || '' }))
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
