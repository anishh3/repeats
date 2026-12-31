import assert from 'node:assert/strict'
import test from 'node:test'
import { guardRequest, mistakeIssue, postIssue } from '../../api/issue.js'

const report = {
  courseId: '106106182',
  questionId: 'q72e0dbe3df95fa008fd3',
  note: 'The accepted option text does not match the page.',
  sourceUrl: 'https://archive.nptel.ac.in/content/storage2/courses/downloads_new/106106182/noc20-cs35_Week_02_Assignment_01.pdf',
}
const env = { GITHUB_TOKEN: 'stand-in', GITHUB_REPO: 'owner/name' }

// GitHub's issue list as the API sends it: newest first, a page at a time, pull requests among the issues.
function github() {
  const items = [
    { title: 'docs(demo): add a one-minute demo video of the site', created_at: '2026-12-29T17:16:17Z' },
    { title: 'fix(question-bank): point dead source PDF links at the archived papers', created_at: '2026-12-29T16:36:41Z' },
  ]
  const fetchImpl = async (url: string, options: { method?: string; body?: string }) => {
    if (options.method !== 'POST') return Response.json(items.slice(0, Number(new URL(url).searchParams.get('per_page') ?? 30)))
    const { title } = JSON.parse(options.body ?? '')
    items.unshift({ title, created_at: new Date().toISOString() })
    return Response.json({ html_url: 'https://github.com/owner/name/issues/31' }, { status: 201 })
  }
  return { fetchImpl, reports: () => items.length - 2 }
}

// Each server instance loads its own copy of the module and shares no memory with the others.
let servers = 0
const server = (): Promise<typeof import('../../api/issue.js')> => import(`../../api/issue.js?server=${++servers}`)

// Intent: the approved revision-site spec. A mistake report becomes an issue that names the question and
// notifies nobody by name; without a token, nothing is sent.

test('a mistake report names the question and mentions nobody', () => {
  const issue = mistakeIssue(report)
  assert.equal(issue.title, 'Mistake report: 106106182 q72e0dbe3df95fa008fd3')
  assert.match(issue.body, /does not change the question bank/)
  const noisy = mistakeIssue({ ...report, note: 'Ask @teacher' })
  assert.equal(noisy.body.includes('@'), false)
  assert.match(noisy.body, /\(at\)teacher/)
})

test('without a token nothing is sent', async () => {
  let called = false
  const result = await postIssue(mistakeIssue(report), {}, async () => {
    called = true
    return new Response('{}')
  })
  assert.equal(called, false)
  assert.equal(result.status, 503)
  assert.equal(result.body.error, 'review-queue-unconfigured')
})

// Intent: a script cannot flood the repository with issues through the report endpoint.

test('only a post from the site itself is taken', () => {
  assert.equal(guardRequest({ headers: { origin: 'https://repeats.example', host: 'repeats.example' } }), null)
  assert.equal(guardRequest({ headers: { origin: 'https://evil.example', host: 'repeats.example' } })?.status, 403)
  assert.equal(guardRequest({ headers: { host: 'repeats.example' } })?.status, 403)
})

test('a flood files twenty reports a day, whichever server answers', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-31T09:00:00Z') })
  const { fetchImpl, reports } = github()
  const [first, second] = [await server(), await server()]
  const send = (to: typeof first) => to.postIssue(mistakeIssue(report), env, fetchImpl)

  const answers = await Promise.all(Array.from({ length: 50 }, () => send(first)))
  assert.equal(reports(), 20)
  assert.equal(answers.filter((answer) => answer.status === 201).length, 20)
  assert.equal(answers.filter((answer) => answer.status === 429).length, 30)

  t.mock.timers.setTime(Date.parse('2027-01-01T08:59:00Z'))
  assert.equal((await send(first)).status, 429)
  assert.equal((await send(second)).status, 429)
  assert.equal(reports(), 20)

  t.mock.timers.setTime(Date.parse('2027-01-01T09:00:00Z'))
  assert.equal((await send(first)).status, 201)
  assert.equal((await send(second)).status, 201)
})

test('a report is not filed when the reports of the day cannot be counted', async () => {
  const methods: string[] = []
  const { postIssue } = await server()
  const result = await postIssue(mistakeIssue(report), env, async (_url: string, options: { method?: string }) => {
    methods.push(options.method ?? 'GET')
    return Response.json({ message: 'API rate limit exceeded' }, { status: 403 })
  })
  assert.equal(result.status, 502)
  assert.deepEqual(methods, ['GET'])
})
