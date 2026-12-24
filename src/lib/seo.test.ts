import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { courseMeta, homeMeta, weekMeta } from './seo.ts'

type Course = { title: string; institute: string; runs: string[]; questionCount: number; file: string }
const courses: Course[] = JSON.parse(readFileSync('data/index.json', 'utf8')).courses

// User's ask: Google can read and tell apart every useful page; titles and descriptions name NPTEL, week
// and course. The wording is the one in the approved plan.
test('a week page names NPTEL, its week and its course', () => {
  const sixSigma = courses.find((course) => course.title === 'Six Sigma')!
  assert.deepEqual(weekMeta(sixSigma, 2, 4), {
    title: 'NPTEL Week 2 assignment: Six Sigma',
    description:
      "4 past questions from Week 2 of NPTEL's Six Sigma (IIT Kharagpur, 2018 run), with options and accepted answers. Free, no sign-in needed.",
  })
})

test('no two pages of the bank share a title or a description', () => {
  const pages = [homeMeta(courses)]
  for (const course of courses) {
    pages.push(courseMeta(course))
    const questions: { runs: { week: number }[] }[] = JSON.parse(readFileSync(course.file, 'utf8')).questions
    for (const week of new Set(questions.flatMap((q) => q.runs.map((run) => run.week)))) {
      pages.push(weekMeta(course, week, questions.filter((q) => q.runs.some((run) => run.week === week)).length))
    }
  }
  assert.equal(new Set(pages.map((page) => page.title)).size, pages.length)
  assert.equal(new Set(pages.map((page) => page.description)).size, pages.length)
})
