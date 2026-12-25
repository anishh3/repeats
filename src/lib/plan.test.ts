import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { weekQuestions, type BankQuestion, type QuestionRecord } from './modes.ts'
import { studyPlan, todayWork, weekNames, type Plan } from './plan.ts'

// Intent: the accepted study-plan rule. With an exam date set, every unfinished week gets its own day, a
// student who follows the plan finishes in time, a missed day re-spreads what is left, and the plan does not
// move during a day. Every run is over the real course files.

const read = (name: string) => JSON.parse(readFileSync(new URL(`../../data/${name}.json`, import.meta.url), 'utf8'))
const courses: { title: string; questions: BankQuestion[] }[] = read('index').courses.map(
  (c: { courseId: string; title: string }) => ({ title: c.title, questions: read(c.courseId).questions }),
)
const python: BankQuestion[] = read('106106182').questions
const psychology: BankQuestion[] = read('109104093').questions

const at = (day: number) => new Date(2026, 11, 24 + day, 17, 0)
const examIn = (days: number) => {
  const d = at(days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

type Records = Record<string, QuestionRecord>

function answer(records: Records, ids: string[], day: number, correct = true, mode = 'week') {
  for (const id of ids) {
    const when = at(day).toISOString()
    records[id] = { updatedAt: when, missed: 0, fsrs: null, attempts: [...(records[id]?.attempts || []), { at: when, correct, mode }] }
  }
}

const todays = (plan: Plan) => plan.study.find((d) => d.day === 0)
const idsOf = (questions: BankQuestion[], week: number) => weekQuestions(questions, week).map((q) => q.id)
const shape = (plan: Plan) => plan.study.map((d) => [d.day, d.weeks.map((w) => w.week), d.weeks.reduce((n, w) => n + w.ids.length, 0)])

// A student who has `days` days, answers that day's share on the days they work, and nothing else.
function follow(questions: BankQuestion[], days: number, works: (day: number) => boolean, seen: (day: number, plan: Plan, records: Records) => void) {
  const records: Records = {}
  for (let day = 0; day < days; day += 1) {
    const plan = studyPlan(questions, records, examIn(days), at(day))!
    seen(day, plan, records)
    if (works(day)) answer(records, todays(plan)?.weeks.flatMap((w) => w.ids) || [], day)
  }
  return records
}

test('a student who follows the plan finishes every course before the kept days, with 1 to 120 days left', () => {
  for (const { title, questions } of courses) {
    for (let days = 1; days <= 120; days += 1) {
      let lastStudy = 0
      let keptFrom = 0
      const records = follow(questions, days, () => true, (day, plan) => {
        if (day === 0) keptFrom = plan.reviewFrom
        if (todays(plan)) lastStudy = day
      })
      assert.equal(Object.keys(records).length, questions.length, `${title}, ${days} days: not finished`)
      assert.ok(lastStudy < Math.max(keptFrom, 1), `${title}, ${days} days: studied on a kept day`)
    }
  }
})

// Intent: the last two days are kept free of new weeks, or one or none if keeping them would put more than 20
// questions on one day. The counts are the Python course's, so another course's import cannot break them.
test('the Python course keeps the last two days free unless a day would pass 20 questions', () => {
  const kept = (days: number) => days - studyPlan(python, {}, examIn(days), at(0))!.reviewFrom
  assert.deepEqual([6, 7, 8].map(kept), [0, 1, 2])
  for (let days = 8; days <= 120; days += 1) {
    follow(python, days, () => true, (day, plan) => {
      const share = todays(plan)?.weeks.reduce((n, w) => n + w.ids.length, 0) || 0
      assert.ok(share <= 20, `${days} days: ${share} questions on day ${day}`)
      if (days >= 10 && share) assert.ok(day <= days - 3, `${days} days: studied on day ${day}`)
    })
  }
})

test('for a student on plan the last week never slips and the kept days never shrink', () => {
  for (const { title, questions } of courses) {
    for (let days = 2; days <= 120; days += 1) {
      let lastWeekOn = Infinity
      let keptFrom = Infinity
      follow(questions, days, () => true, (day, plan) => {
        const final = plan.study.at(-1)
        if (!final) return
        // Only while something is still to do: a finished student has no last week and no days to protect.
        assert.ok(day + final.day <= lastWeekOn, `${title}, ${days} days: the last week moved to day ${day + final.day} on day ${day}`)
        assert.ok(day + plan.reviewFrom <= keptFrom, `${title}, ${days} days: the kept days shrank on day ${day}`)
        lastWeekOn = day + final.day
        keptFrom = day + plan.reviewFrom
      })
    }
  }
})

test('the Python course 14 days out is one week a day, then two days free', () => {
  const plan = studyPlan(python, {}, examIn(14), at(0))!
  assert.deepEqual(shape(plan), [10, 10, 10, 10, 10, 10, 10, 9, 10, 10, 10, 10].map((n, i) => [i, [i + 1], n]))
  assert.equal(plan.reviewFrom, 12)
})

test('missed days are spread over the days left, with nothing left behind on a past day', () => {
  let after: Plan | undefined
  follow(python, 14, (day) => day !== 2 && day !== 3, (day, plan) => {
    if (day === 4) after = plan
  })
  assert.deepEqual(shape(after!), [
    [0, [3], 10], [1, [4], 10], [2, [5], 10], [3, [6], 10], [4, [7, 8], 19], [5, [9], 10], [6, [10], 10], [7, [11, 12], 20],
  ])
})

test('a missed week is planned again from today when the exam is far off', () => {
  const records: Records = {}
  answer(records, idsOf(python, 1), 0)
  // Week 2 was due about a week later; the student comes back after twenty days.
  const plan = studyPlan(python, records, examIn(90), at(20))!
  assert.deepEqual(shape(plan)[0], [0, [2], 10])
  assert.deepEqual(plan.study.flatMap((d) => d.weeks.map((w) => w.week)), [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
  assert.ok(plan.study.every((d) => d.day >= 0 && d.day < plan.reviewFrom))
})

test('the plan is the same after today’s answers, also when the student works ahead', () => {
  for (const days of [3, 14, 40]) {
    const records: Records = {}
    answer(records, idsOf(python, 1), -2)
    const before = studyPlan(python, records, examIn(days), at(0))
    answer(records, idsOf(python, 2), 0)
    answer(records, idsOf(python, 3).slice(0, 3), 0, false)
    assert.deepEqual(studyPlan(python, records, examIn(days), at(0)), before)
  }
})

test('a Quick recall mark does not finish a week', () => {
  const records: Records = {}
  answer(records, idsOf(python, 1), -2, true, 'recall')
  const plan = studyPlan(python, records, examIn(14), at(0))!
  assert.deepEqual(shape(plan)[0], [0, [1], 10])
})

test('a question asked in two weeks is planned once, in the earlier one', () => {
  const plan = studyPlan(psychology, {}, examIn(30), at(0))!
  const weeks = plan.study.flatMap((d) => d.weeks.map((w) => w.week))
  assert.ok(weeks.includes(3))
  assert.ok(!weeks.includes(4))
  const ids = plan.study.flatMap((d) => d.weeks.flatMap((w) => w.ids))
  assert.equal(ids.length, psychology.length)
  assert.equal(new Set(ids).size, psychology.length)
})

test('there is no plan on exam day or after it', () => {
  assert.equal(studyPlan(python, {}, examIn(0), at(0)), null)
  assert.equal(studyPlan(python, {}, examIn(-4), at(0)), null)
})

test('today’s row follows the student through the day’s share', () => {
  const records: Records = {}
  const work = () => todayWork(studyPlan(python, records, examIn(40), at(0))!, python, records)
  assert.deepEqual(work(), { kind: 'study', weeks: [1], open: 1, total: 10, done: 0 })
  answer(records, idsOf(python, 1).slice(0, 3), 0)
  assert.deepEqual(work(), { kind: 'study', weeks: [1], open: 1, total: 10, done: 3 })
  answer(records, idsOf(python, 1).slice(3), 0)
  const done = work()
  assert.equal(done.kind, 'done')
  assert.ok(done.kind === 'done' && done.next.open === 2 && done.next.day > 0)
  // Week 2 done early: the row moves on to Week 3, although Week 2 keeps its day until tomorrow.
  answer(records, idsOf(python, 2), 0)
  const ahead = work()
  assert.ok(ahead.kind === 'done' && ahead.next.open === 3)
})

test('a day with nothing planned names the next week', () => {
  const records: Records = {}
  answer(records, idsOf(python, 1), -1)
  const work = todayWork(studyPlan(python, records, examIn(90), at(0))!, python, records)
  assert.ok(work.kind === 'free' && work.next.open === 2 && work.next.day > 0)
})

// Intent: once every week is done the row offers the questions whose latest answer was wrong, wherever it
// was given, and a right answer takes one out.
test('once every week is done, the wrong ones are offered until they are answered right', () => {
  const records: Records = {}
  const all = python.map((q) => q.id)
  answer(records, all, -3)
  const work = () => todayWork(studyPlan(python, records, examIn(2), at(0))!, python, records)
  assert.deepEqual(work(), { kind: 'finished' })
  answer(records, [all[0]], -2, false, 'recall')
  answer(records, [all[1]], -2, false, 'week')
  assert.deepEqual(work(), { kind: 'redo', count: 2 })
  answer(records, [all[0]], 0, true, 'missed')
  answer(records, [all[1]], 0, false, 'missed')
  assert.deepEqual(work(), { kind: 'redo', count: 1 })
})

test('weeks sharing a day are named together', () => {
  assert.equal(weekNames([5]), 'Week 5')
  assert.equal(weekNames([3, 4]), 'Weeks 3 and 4')
  assert.equal(weekNames([5, 6, 7]), 'Weeks 5 to 7')
  assert.equal(weekNames([5, 7, 9]), 'Weeks 5, 7 and 9')
})
