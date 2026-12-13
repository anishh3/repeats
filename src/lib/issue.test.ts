import assert from 'node:assert/strict'
import test from 'node:test'
import { guardRequest, mistakeIssue, postIssue, uploadIssue } from '../../api/issue.js'

// Intent: the approved revision-site spec. A mistake report and a saved page become an issue
// payload and do not write the question bank. Without a token, nothing is sent.

test('a mistake report names the question and does not write the bank', async () => {
  const issue = mistakeIssue({
    courseId: '106106182',
    questionId: 'q72e0dbe3df95fa008fd3',
    note: 'The accepted option text does not match the page.',
    sourceUrl: 'https://archive.nptel.ac.in/content/storage2/courses/downloads_new/106106182/noc20-cs35_Week_02_Assignment_01.pdf',
  })
  assert.equal(issue.title, 'Mistake report: 106106182 q72e0dbe3df95fa008fd3')
  assert.match(issue.body, /does not change the question bank/)
  assert.equal(issue.body.includes('data/106106182.json'), false)
  let called = false
  const result = await postIssue(issue, {}, async () => {
    called = true
    return new Response('{}')
  })
  assert.equal(called, false)
  assert.equal(result.status, 503)
  assert.equal(result.body.error, 'review-queue-unconfigured')
  const noisy = mistakeIssue({
    courseId: '106106182',
    questionId: 'q72e0dbe3df95fa008fd3',
    note: 'Ask @teacher',
    sourceUrl: 'https://archive.nptel.ac.in/content/storage2/courses/downloads_new/106106182/noc20-cs35_Week_02_Assignment_01.pdf',
  })
  assert.equal(noisy.body.includes('@'), false)
  assert.match(noisy.body, /\(at\)teacher/)
  const foreign = guardRequest({ headers: { origin: 'https://evil.example', host: 'repeats.example' } })
  assert.equal(foreign.status, 403)
  assert.equal(guardRequest({ headers: { origin: 'https://repeats.example', host: 'repeats.example' } }), null)
})

test('an upload issue lists the accepted text and is not a bank write', () => {
  const issue = uploadIssue({
    courseId: '106106182',
    pageTitle: 'Week 2',
    questions: [{ stem: 'With what extension are the python files saved?', acceptedText: '.py' }],
  })
  assert.match(issue.title, /Saved assignment page: 106106182/)
  assert.match(issue.body, /\.py/)
  assert.match(issue.body, /does not write the question bank/)
})
