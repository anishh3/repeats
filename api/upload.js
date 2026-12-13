import { guardRequest, postIssue, uploadIssue } from './issue.js'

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
  const questions = Array.isArray(body.questions) ? body.questions : []
  if (questions.length === 0) {
    res.status(400).json({ error: 'no-accepted-answers' })
    return
  }
  const issue = uploadIssue({
    courseId: String(body.courseId || ''),
    pageTitle: String(body.pageTitle || ''),
    questions: questions.map((q) => ({
      stem: String(q.stem || ''),
      acceptedText: String(q.acceptedText || ''),
    })),
  })
  const result = await postIssue(issue, process.env, fetch)
  res.status(result.status).json(result.body)
}
