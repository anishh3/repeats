import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { rich } from './rich.ts'

// Intent (the ask, and the answer to keep data-file questions with NPTEL's file link): the file opens from
// the question.

test('the data file address in a stem is a link without the bracket and full stop around it', () => {
  const course = JSON.parse(readFileSync('data/106106179.json', 'utf8'))
  const salaries = course.questions.find((q: { stem: string }) => q.stem.includes('Salaries.csv'))
  const url = 'https://drive.google.com/open?id=1v6FbQfPCADkRIXCdZGmf5ujAxVm4aHV0'
  const html = rich(salaries.stem)
  assert.ok(html.includes(`(<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>).`), html)
})
