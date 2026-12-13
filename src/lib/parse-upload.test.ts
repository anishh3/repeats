import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { parseSavedAssignmentHtml } from './parse-upload.ts'

// Intent: the approved revision-site spec. The browser reads Accepted Answers from a saved page
// and refuses a page that has none. Fixture: tests/fixtures/student-saved-page.html.

test('the saved page fixture yields both accepted answers', () => {
  const html = readFileSync('tests/fixtures/student-saved-page.html', 'utf8')
  const parsed = parseSavedAssignmentHtml(html)
  assert.equal(parsed.refused, false)
  assert.equal(parsed.questions.length, 2)
  assert.equal(parsed.questions[0].acceptedText, 'print("Hurry Up!!")')
  assert.equal(parsed.questions[1].acceptedText, '.py')
})

test('a page with no accepted-answer line is refused', () => {
  const parsed = parseSavedAssignmentHtml('<p>Week 2 questions, answers still locked.</p>')
  assert.equal(parsed.refused, true)
  assert.equal(parsed.questions.length, 0)
  assert.equal(parsed.reason, 'no-accepted-answers')
})
