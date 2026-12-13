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

export function weeksFor(courseId: string): number[] {
  const file = JSON.parse(readFileSync(`data/${courseId}.json`, 'utf8')) as {
    questions: { runs: { week: number }[] }[]
  }
  const weeks = new Set<number>()
  for (const question of file.questions) for (const run of question.runs) weeks.add(run.week)
  return [...weeks].sort((a, b) => a - b)
}
