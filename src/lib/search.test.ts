import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { highlightParts, searchCourses, type SearchableCourse } from './search.ts'

// Intent: the redesign brief asks for a home-page search that filters courses as the student types,
// by course name, by professor and by course code, and that actually works. These run on the real course index.

const courses = (JSON.parse(readFileSync('data/index.json', 'utf8')) as { courses: SearchableCourse[] }).courses
const ids = (query: string) => searchCourses(courses, query).map((course) => course.courseId)

test('an empty or blank query lists every course in index order', () => {
  assert.equal(ids('').length, courses.length)
  assert.deepEqual(ids('   '), ids(''))
  assert.equal(ids('')[0], '106105160')
})

test('a course name finds that course, whatever the case', () => {
  assert.deepEqual(ids('joy of computing'), ['106106182'])
  assert.deepEqual(ids('SIX SIGMA'), ['110105039'])
  assert.deepEqual(ids('psych'), ['109104093'])
})

test('a professor finds every course they teach', () => {
  assert.deepEqual(ids('Misra'), ['106105160'])
  assert.deepEqual(ids('mukund'), ['106106131'])
  assert.deepEqual(ids('Iyengar'), ['106106127', '106106182'])
})

test('words are matched across fields, and all of them must match', () => {
  assert.deepEqual(ids('iyengar python'), ['106106182'])
  assert.deepEqual(ids('kharagpur sigma'), ['110105039'])
  assert.deepEqual(ids('python kharagpur'), [])
})

test('an NPTEL course id or run code finds its course however it is punctuated', () => {
  assert.deepEqual(ids('106106182'), ['106106182'])
  assert.deepEqual(ids('noc20-cs35'), ['106106182'])
  assert.deepEqual(ids('noc20_cs35'), ['106106182'])
  assert.deepEqual(ids('NOC20CS35'), ['106106182'])
  assert.deepEqual(ids('noc18-mg14'), ['110105039'])
})

test('an institute narrows the list to its courses', () => {
  assert.deepEqual(ids('IIT Madras'), ['106106127', '106106156', '106106158', '106106179'])
})

test('a query nothing matches returns no course', () => {
  assert.deepEqual(ids('quantum chromodynamics'), [])
})

test('highlighting marks the typed words where they appear and keeps the rest of the text', () => {
  assert.deepEqual(highlightParts('Prof. Sudip Misra', 'misra'), [
    { text: 'Prof. Sudip ', hit: false },
    { text: 'Misra', hit: true },
  ])
  assert.deepEqual(highlightParts('noc20-cs35', 'noc20 cs35'), [
    { text: 'noc20', hit: true },
    { text: '-', hit: false },
    { text: 'cs35', hit: true },
  ])
  assert.deepEqual(highlightParts('Six Sigma', ''), [{ text: 'Six Sigma', hit: false }])
})
