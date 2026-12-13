const LIMIT = { courseId: 80, questionId: 80, note: 2000, sourceUrl: 300, pageTitle: 120, stem: 500, accepted: 300 }

export function plain(value, max) {
  return String(value ?? '').replaceAll('@', '(at)').slice(0, max)
}

export function guardRequest(req) {
  const origin = header(req, 'origin')
  const host = header(req, 'host')
  if (!origin || !host) return null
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
    title: `Mistake report: ${courseId} ${questionId}`,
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

export function uploadIssue(input) {
  const courseId = plain(input.courseId, LIMIT.courseId)
  const questions = (input.questions || []).slice(0, 40).map((q) => ({
    stem: plain(q.stem, LIMIT.stem),
    acceptedText: plain(q.acceptedText, LIMIT.accepted),
  }))
  const lines = questions.map((q, i) => `${i + 1}. ${q.acceptedText}\n   ${q.stem}`)
  return {
    title: `Saved assignment page: ${courseId || 'unknown course'}`,
    labels: ['review'],
    body: [
      'A student sent a saved assignment page for the review queue. This does not write the question bank.',
      '',
      `Course: ${courseId || 'unknown'}`,
      `Page: ${plain(input.pageTitle, LIMIT.pageTitle) || 'untitled'}`,
      `Questions read: ${(input.questions || []).length}`,
      '',
      ...lines,
    ].join('\n'),
  }
}

export async function postIssue(issue, env, fetchImpl) {
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO || !/^[^/\s]+\/[^/\s]+$/.test(env.GITHUB_REPO)) {
    return { status: 503, body: { error: 'review-queue-unconfigured' } }
  }
  const response = await fetchImpl(`https://api.github.com/repos/${env.GITHUB_REPO}/issues`, {
    method: 'POST',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      'Content-Type': 'application/json',
      'User-Agent': 'repeats-review-queue',
    },
    body: JSON.stringify({ title: issue.title, body: issue.body, labels: issue.labels }),
  })
  if (!response.ok) return { status: 502, body: { error: 'review-queue-rejected' } }
  const payload = await response.json()
  return { status: 201, body: { url: payload.html_url } }
}
