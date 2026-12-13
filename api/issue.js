export function mistakeIssue(input) {
  return {
    title: `Mistake report: ${input.courseId} ${input.questionId}`,
    labels: ['review'],
    body: [
      'A student reported a mistake. This does not change the question bank.',
      '',
      `Course: ${input.courseId}`,
      `Question: ${input.questionId}`,
      `Source: ${input.sourceUrl}`,
      '',
      'Note:',
      (input.note || '').trim() || '(no note)',
    ].join('\n'),
  }
}

export function uploadIssue(input) {
  const lines = input.questions.slice(0, 40).map((q, i) => `${i + 1}. ${q.acceptedText}\n   ${q.stem}`)
  return {
    title: `Saved assignment page: ${input.courseId || 'unknown course'}`,
    labels: ['review'],
    body: [
      'A student sent a saved assignment page for the review queue. This does not write the question bank.',
      '',
      `Course: ${input.courseId || 'unknown'}`,
      `Page: ${input.pageTitle || 'untitled'}`,
      `Questions read: ${input.questions.length}`,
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
