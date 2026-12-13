export type ParsedUploadQuestion = {
  stem: string
  options: string[]
  acceptedText: string
}

export type ParsedUpload = {
  refused: boolean
  reason: string | null
  questions: ParsedUploadQuestion[]
}

const ANCHOR = /Accepted Answers?:/i

function stripTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h\d|label)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

function optionsIn(text: string): string[] {
  const lines = text
    .split('\n')
    .map((line) => line.replace(/^\s*\d+\)\s*/, '').trim())
    .filter(Boolean)
  const found: string[] = []
  for (const line of lines) {
    if (/^(no, the answer is incorrect|yes, the answer is correct|score:|accepted answers?:)/i.test(line)) break
    if (/point/.test(line) && line.length < 24) continue
    if (line.length > 1 && line.length < 240) found.push(line)
  }
  return found.slice(-8)
}

export function parseSavedAssignmentHtml(html: string): ParsedUpload {
  if (!ANCHOR.test(html)) {
    return { refused: true, reason: 'no-accepted-answers', questions: [] }
  }
  const parts = html.split(/Accepted Answers?:/i)
  const questions: ParsedUploadQuestion[] = []
  for (let i = 1; i < parts.length; i++) {
    const before = stripTags(parts[i - 1].slice(-1800))
    const after = stripTags(parts[i].slice(0, 400))
    const acceptedText = after.split('\n').map((s) => s.trim()).find(Boolean) || ''
    if (!acceptedText) continue
    const lines = before.split('\n').map((s) => s.trim()).filter(Boolean)
    const stem = lines.find((line) => line.length > 12 && !/^\d+$/.test(line)) || lines[0] || ''
    questions.push({ stem, options: optionsIn(before), acceptedText })
  }
  if (questions.length === 0) return { refused: true, reason: 'no-accepted-answers', questions: [] }
  return { refused: false, reason: null, questions }
}

export function parseSavedAssignmentText(text: string): ParsedUpload {
  return parseSavedAssignmentHtml(text.replace(/\r/g, ''))
}
