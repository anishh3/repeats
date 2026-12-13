import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { byRepeats, repeatedAtLeast, runCount, weekQuestions, type BankQuestion } from './modes.ts'

// Intent: the approved revision-site spec. Most-repeated mode serves questions seen in 3 or more runs first,
// and does not invent repeats the bank does not have.

test('Joy of Computing week 2 has 10 questions and no question has 3 runs', () => {
  const bank = JSON.parse(readFileSync('data/106106182.json', 'utf8')) as { questions: BankQuestion[] }
  const week2 = weekQuestions(bank.questions, 2)
  assert.equal(week2.length, 10)
  assert.ok(week2.every((q) => q.runs.some((r) => r.week === 2)))
  assert.equal(repeatedAtLeast(bank.questions, 3).length, 0)
  assert.ok(bank.questions.every((q) => runCount(q) === 1))
  const ordered = byRepeats(bank.questions)
  assert.equal(ordered.length, 100)
  assert.equal(runCount(ordered[0]), 1)
})
