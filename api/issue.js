const LIMIT = { courseId: 80, questionId: 80, note: 2000, sourceUrl: 300 }
const TITLE = 'Mistake report:'
const REPORTS_PER_DAY = 20
const DAY_MS = 24 * 60 * 60 * 1000
const GITHUB_TIMEOUT_MS = 10_000

export function plain(value, max) {
  return String(value ?? '').replaceAll('@', '(at)').slice(0, max)
}

export function guardRequest(req) {
  const origin = header(req, 'origin')
  const host = header(req, 'host')
  let originHost = ''
  try {
    originHost = new URL(origin).host
  } catch {
    return { status: 403, body: { error: 'foreign-origin' } }
  }
  if (originHost !== host) return { status: 403, body: { error: 'foreign-origin' } }
  return null
}

function header(req, name) {
  const headers = req?.headers || {}
  if (typeof headers.get === 'function') return headers.get(name) || ''
  return headers[name] || headers[name.toLowerCase()] || ''
}

export function mistakeIssue(input) {
  const courseId = plain(input.courseId, LIMIT.courseId)
  const questionId = plain(input.questionId, LIMIT.questionId)
  return {
    title: `${TITLE} ${courseId} ${questionId}`,
    labels: ['review'],
    body: [
      'A student reported a mistake. This does not change the question bank.',
      '',
      `Course: ${courseId}`,
      `Question: ${questionId}`,
      `Source: ${plain(input.sourceUrl, LIMIT.sourceUrl)}`,
      '',
      'Note:',
      plain(input.note, LIMIT.note).trim() || '(no note)',
    ].join('\n'),
  }
}

let lastPost = Promise.resolve()
let fullUntil = 0

// Any header can be forged, so what stops a flood is the daily limit. It counts the reports GitHub already
// holds because server instances share no memory. Each instance posts one report at a time: reports counted
// side by side would all see the same free place. Instances that count at the same moment can still pass the
// limit by one report each.
export async function postIssue(issue, env, fetchImpl) {
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO || !/^[^/\s]+\/[^/\s]+$/.test(env.GITHUB_REPO)) {
    return { status: 503, body: { error: 'review-queue-unconfigured' } }
  }
  const post = lastPost.then(() => postWithinLimit(issue, env, fetchImpl))
  lastPost = post.catch(() => {})
  return post
}

async function postWithinLimit(issue, env, fetchImpl) {
  const tooMany = { status: 429, body: { error: 'too-many-reports' } }
  // GitHub's hourly request allowance is shared by all of the token owner's tokens, so a full day asks nothing more of it.
  if (Date.now() < fullUntil) return tooMany

  const github = (query, options) => fetchImpl(`https://api.github.com/repos/${env.GITHUB_REPO}/issues${query}`, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      'Content-Type': 'application/json',
      'User-Agent': 'repeats-review-queue',
    },
    // One hanging request would hold up every report waiting behind it.
    signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
  })

  // Counted by title, not by label: GitHub drops the label without an error when the token may not set it.
  const listed = await github('?state=all&sort=created&direction=desc&per_page=100')
  if (!listed.ok) return { status: 502, body: { error: 'review-queue-rejected' } }
  const reports = (await listed.json()).filter((item) => item.title.startsWith(TITLE))
  if (reports.length >= REPORTS_PER_DAY) {
    fullUntil = Date.parse(reports[REPORTS_PER_DAY - 1].created_at) + DAY_MS
    if (Date.now() < fullUntil) return tooMany
  }

  const response = await github('', {
    method: 'POST',
    body: JSON.stringify({ title: issue.title, body: issue.body, labels: issue.labels }),
  })
  if (!response.ok) return { status: 502, body: { error: 'review-queue-rejected' } }
  const payload = await response.json()
  return { status: 201, body: { url: payload.html_url } }
}
