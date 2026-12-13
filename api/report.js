import { guardRequest, mistakeIssue, postIssue } from './issue.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'method' })
    return
  }
  const blocked = guardRequest(req)
  if (blocked) {
    res.status(blocked.status).json(blocked.body)
    return
  }
  const body = req.body || {}
  if (!body.courseId || !body.questionId || !body.sourceUrl) {
    res.status(400).json({ error: 'missing-fields' })
    return
  }
  const issue = mistakeIssue({
    courseId: String(body.courseId),
    questionId: String(body.questionId),
    note: String(body.note || ''),
    sourceUrl: String(body.sourceUrl),
  })
  const result = await postIssue(issue, process.env, fetch)
  res.status(result.status).json(result.body)
}
