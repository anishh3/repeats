import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync, readFileSync } from 'node:fs'

// Intent: the redesign brief asks that the course listing stay usable when JavaScript fails, and that the
// "search needs JavaScript" notice not show as a warning when JavaScript works. These read the built site
// (run `npm run build` first) because the home page a browser without JavaScript gets is that HTML file.

const home = readFileSync('dist/index.html', 'utf8')
const courses = (JSON.parse(readFileSync('data/index.json', 'utf8')) as {
  courses: { courseId: string; title: string; instructor: string; institute: string; runs: string[] }[]
}).courses

const decode = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()

const links = [...home.replace(/<script[\s\S]*?<\/script>/g, '').matchAll(/<a\b[^>]*href="(\/c\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map(
  ([, href, inner]) => ({ href, text: decode(inner) }),
)

test('the home page lists every course as a link, with its details, before any script runs', () => {
  assert.ok(courses.length > 0)
  for (const course of courses) {
    const link = links.filter((candidate) => candidate.text.includes(course.courseId))
    assert.equal(link.length, 1, `one link carries course ${course.courseId}`)
    const { text } = link[0]
    assert.ok(text.includes(course.title), `${course.courseId} link names its title`)
    assert.ok(text.includes(course.instructor), `${course.courseId} link names its professor`)
    assert.ok(text.includes(course.institute), `${course.courseId} link names its institute`)
    for (const run of course.runs) assert.ok(text.includes(run), `${course.courseId} link names its run code ${run}`)
  }
})

test('every course link on the home page opens a page the build made', () => {
  assert.equal(links.length, courses.length)
  for (const { href } of links) {
    assert.ok(existsSync(`dist${href}/index.html`), `${href} was built`)
  }
})

test('the notice that search needs JavaScript is only drawn when scripting is off', () => {
  const notice = 'Search needs JavaScript'
  const outsideNoscript = home.replace(/<noscript>[\s\S]*?<\/noscript>/g, '')
  assert.ok(home.includes(notice))
  assert.ok(!outsideNoscript.includes(notice))
})
