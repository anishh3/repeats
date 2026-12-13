import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { shuffle } from './shuffle.ts'

// Intent: the approved revision-site spec. Options are shuffled on every attempt so the letter is not the memory.

test('two attempt seeds put the same options in a different order', () => {
  const bank = JSON.parse(readFileSync('data/106106182.json', 'utf8')) as {
    questions: { id: string; options: { id: string }[] }[]
  }
  const question = bank.questions.find((item) => item.id === 'q72e0dbe3df95fa008fd3')
  assert.ok(question)
  const ids = question.options.map((option) => option.id)
  assert.deepEqual(ids, ['a', 'b', 'c', 'd'])
  const first = shuffle(ids, 1).join('')
  const second = shuffle(ids, 2).join('')
  assert.notEqual(first, second)
  assert.equal(first.split('').sort().join(''), 'abcd')
  assert.equal(second.split('').sort().join(''), 'abcd')
})
