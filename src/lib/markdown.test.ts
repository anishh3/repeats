import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { drawMatrices, fromMarkdown } from './markdown.ts'

// Intent: the question bank stores Markdown with escaped punctuation.
// The site must show those characters as NPTEL wrote them.

test('an escaped bank option and stem show the character, not the backslash', () => {
  const course = JSON.parse(readFileSync('data/106106182.json', 'utf8'))
  const minus = course.questions.find((q: { id: string }) => q.id === 'qcde4a1d4678ad41afe77')
  const edges = course.questions.find((q: { id: string }) => q.id === 'qe759656025d591bfdfe7')
  const minusText = minus.options.find((o: { id: string }) => o.id === 'a').text
  assert.equal(fromMarkdown(minusText), '-20')
  assert.equal(fromMarkdown(edges.stem), 'The output of G.out_edges(nodename) is')
  assert.equal(fromMarkdown('\\`print\\`'), '`print`')
})

// Intent (the ask): a matrix shows its numbers apart and in their rows, as the NPTEL page does.

test('a stored matrix option is drawn as two rows of two numbers', () => {
  const course = JSON.parse(readFileSync('data/106106179.json', 'utf8'))
  const hessian = course.questions.find((q: { id: string }) => q.id === 'q6c2cdadd3c3c45f7dacb')
  const accepted = hessian.options.find((o: { id: string }) => o.id === 'd').text
  assert.equal(
    drawMatrices(fromMarkdown(accepted)),
    '<span class="mx" role="img" aria-label="Matrix: −8 3; 3 8">' +
      '<span><span>−8</span><span>3</span></span><span><span>3</span><span>8</span></span></span>',
  )
})
