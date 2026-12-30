import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { acceptedLabel, ownWords, rich } from './rich.ts'

// Intent (the ask, and the answer to keep data-file questions with NPTEL's file link): the file opens from
// the question.

test('the data file address in a stem is a link without the bracket and full stop around it', () => {
  const course = JSON.parse(readFileSync('data/106106179.json', 'utf8'))
  const salaries = course.questions.find((q: { stem: string }) => q.stem.includes('Salaries.csv'))
  const url = 'https://drive.google.com/open?id=1v6FbQfPCADkRIXCdZGmf5ujAxVm4aHV0'
  const html = rich(salaries.stem)
  assert.ok(html.includes(`(<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>).`), html)
})

// Intent (the review's finding on the list of missed questions): a row shows the question's own words.

test('a stem with shared text before it is listed by its own words', () => {
  const course = JSON.parse(readFileSync('data/106106158.json', 'utf8'))
  const map = course.questions.find((q: { id: string }) => q.id === 'qc743d44725a7b604f758')
  assert.equal(ownWords(map.stem), 'What are the colours in the domain of region B after arc consistency has been ' +
    'achieved on the corresponding CSP? Mark all colours in the domain of B.')
  assert.equal(ownWords('The output of G.out_edges(nodename) is'), 'The output of G.out_edges(nodename) is')
})

// Intent (the answer to the repair question: options can show pictures): the accepted answer of a
// picture option shows that picture, named by its letter.

test('the accepted answer of a picture option is its picture', () => {
  const course = JSON.parse(readFileSync('data/106105171.json', 'utf8'))
  const search = course.questions.find((q: { stem: string }) => q.stem.startsWith('Select the code snippet which performs unordered linear search'))
  const src = search.options[0].image
  assert.equal(acceptedLabel(search, { [src]: [600, 400] }),
    `<img class="optimg" src="/${src}" width="390" height="260" loading="lazy" alt="Option A picture">`)
})

// Intent (the ask: the AI question shows the symbols NPTEL's paper prints, readable by a screen reader): each
// symbol is a subscript in the text of the question and its options.

test("the Backmarking question shows the symbols of NPTEL's paper with i as a subscript", () => {
  const course = JSON.parse(readFileSync('data/106106158.json', 'utf8'))
  const question = course.questions.find((q: { id: string }) => q.id === 'qc3ba49edba0c123fe3c0')
  assert.equal(rich(question.stem), 'In the algorithm Backmarking the parameter low<sub>i</sub>')
  assert.equal(rich(question.options[1].text),
    'is the index of the earliest variable that changed since the last time x<sub>i</sub> was assigned.')
  assert.equal(rich(question.options[2].text),
    'marks the earliest prior variable whose instantiation conflicted with x<sub>i</sub> = a')
})
