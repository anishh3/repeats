import assert from 'node:assert/strict'
import test from 'node:test'
import { decodeQrChunks, encodeQrChunks, mergeProgress, packBackup, unpackBackup, type ProgressFile } from './backup.ts'

// Intent: the approved revision-site spec. Restore keeps the newer record of each question.

function file(questions: ProgressFile['courses'][string]['questions'], at: string): ProgressFile {
  return {
    app: 'repeats',
    version: 1,
    updatedAt: at,
    lastBackupAt: at,
    courses: {
      '106106182': {
        examDate: '2026-03-10',
        assignmentMarks: 21.5,
        dateUpdatedAt: at,
        marksUpdatedAt: at,
        questions,
        lastMock: null,
        lastMockAt: null,
      },
    },
  }
}

test('restore keeps the newer attempt on each question', () => {
  const local = file(
    {
      q1: { updatedAt: '2026-03-02T00:00:00.000Z', missed: 1, attempts: [{ at: '2026-03-02T00:00:00.000Z', correct: true, mode: 'week' }], fsrs: null },
      q2: { updatedAt: '2026-03-01T00:00:00.000Z', missed: 0, attempts: [{ at: '2026-03-01T00:00:00.000Z', correct: false, mode: 'week' }], fsrs: null },
    },
    '2026-03-02T00:00:00.000Z',
  )
  const older = file(
    {
      q1: { updatedAt: '2026-03-01T00:00:00.000Z', missed: 2, attempts: [{ at: '2026-03-01T00:00:00.000Z', correct: false, mode: 'week' }], fsrs: null },
      q2: { updatedAt: '2026-03-03T00:00:00.000Z', missed: 1, attempts: [{ at: '2026-03-03T00:00:00.000Z', correct: true, mode: 'week' }], fsrs: null },
    },
    '2026-03-03T00:00:00.000Z',
  )
  const merged = mergeProgress(local, older)
  assert.equal(merged.courses['106106182'].questions.q1.attempts[0].correct, true)
  assert.equal(merged.courses['106106182'].questions.q2.attempts[0].correct, true)
  assert.equal(merged.courses['106106182'].questions.q1.updatedAt, '2026-03-02T00:00:00.000Z')
  assert.equal(merged.courses['106106182'].questions.q2.updatedAt, '2026-03-03T00:00:00.000Z')
})

test('a backup splits into numbered codes and joins back', async () => {
  const json = JSON.stringify({ app: 'repeats', note: 'x'.repeat(1500) })
  const chunks = encodeQrChunks(json)
  assert.ok(chunks.length > 1)
  assert.equal(decodeQrChunks(chunks), json)
  assert.throws(() => decodeQrChunks(chunks.slice(0, 1)))
  const packed = await packBackup(json)
  assert.ok(packed.length < json.length)
  assert.equal(await unpackBackup(packed), json)
  assert.equal(await unpackBackup(json), json)
})
