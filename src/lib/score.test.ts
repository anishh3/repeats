import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { isCorrect } from './score.ts'

test('grading uses the option id, not the display position', () => {
  const bank = JSON.parse(readFileSync('data/106106182.json', 'utf8')) as {
    questions: { id: string; type: string; accepted: string[] }[]
  }
  const question = bank.questions.find((item) => item.id === 'q72e0dbe3df95fa008fd3')
  assert.ok(question)
  assert.equal(question.accepted[0], 'd')
  assert.equal(isCorrect(question, ['d']), true)
  assert.equal(isCorrect(question, ['a']), false)
})
