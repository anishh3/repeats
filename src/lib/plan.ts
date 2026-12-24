import { weekAnswer, weekQuestions, weeksIn, type BankQuestion, type QuestionRecord } from './modes.ts'

// The study plan is worked out fresh each time from the exam date and the answers' own times, so nothing
// new is stored and a missed day only changes the days still ahead.

const DAY = 86400000
// NPTEL's own pace is one week's assignment every 7 days; the plan never goes slower.
const SLOWEST = 7
// The last two days are kept for missed questions, unless keeping them would put more than this many new
// questions on one day.
const FULL_DAY = 20

// ids: the week's questions not yet answered in a week when today began.
export type PlanWeek = { week: number; ids: string[] }
// day is counted from today (0).
export type PlanDay = { day: number; weeks: PlanWeek[] }
export type Plan = {
  // Days before the exam day, today included.
  days: number
  // First day kept for missed questions, counted from today; equal to days when none are kept.
  reviewFrom: number
  study: PlanDay[]
}

// The calendar day in the student's own time zone, as a count of days.
function dayNumber(date: Date): number {
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY)
}

function load(group: PlanWeek[]): number {
  return group.reduce((sum, w) => sum + w.ids.length, 0)
}

// Consecutive weeks packed into at most `slots` days with the smallest possible heaviest day.
function pack(weeks: PlanWeek[], slots: number): PlanWeek[][] {
  for (let cap = Math.max(...weeks.map((w) => w.ids.length)); ; cap += 1) {
    const groups: PlanWeek[][] = [[]]
    for (const w of weeks) {
      const last = groups[groups.length - 1]
      if (last.length > 0 && load(last) + w.ids.length > cap) groups.push([w])
      else last.push(w)
    }
    if (groups.length <= slots) return fill(groups, slots)
  }
}

// Every day up to the kept ones is used: a day left empty would later take a week from before it, moving the
// last week towards the exam. Splitting the heaviest shared day never raises the busiest day.
function fill(groups: PlanWeek[][], slots: number): PlanWeek[][] {
  while (groups.length < slots) {
    const shared = groups.filter((group) => group.length > 1)
    const heaviest = shared.reduce((a, b) => (load(b) > load(a) ? b : a))
    groups.splice(groups.indexOf(heaviest), 1, heaviest.slice(0, -1), heaviest.slice(-1))
  }
  return groups
}

function keptDays(days: number, weeks: PlanWeek[]): number {
  if (weeks.length === 0) return Math.min(2, days)
  for (let keep = Math.min(2, days - 1); keep > 0; keep -= 1) {
    if (weeks.length <= days - keep || Math.max(...pack(weeks, days - keep).map(load)) <= FULL_DAY) return keep
  }
  return 0
}

// null on exam day and after it.
export function studyPlan(
  questions: BankQuestion[],
  records: Record<string, QuestionRecord>,
  examDate: string,
  now: Date,
): Plan | null {
  const today = dayNumber(now)
  const [y, m, d] = examDate.split('-').map(Number)
  const days = Math.round(Date.UTC(y, m - 1, d) / DAY) - today
  if (days < 1) return null

  const firstDay = (q: BankQuestion) => {
    const first = records[q.id]?.attempts.find((a) => a.mode === 'week')
    return first ? dayNumber(new Date(first.at)) : Infinity
  }
  const weeks: PlanWeek[] = []
  let lastDone = -Infinity
  // A question asked in two weeks is planned once, in the earlier one.
  const planned = new Set<string>()
  for (const week of weeksIn(questions)) {
    const own = weekQuestions(questions, week).filter((q) => !planned.has(q.id))
    if (own.length === 0) continue
    for (const q of own) planned.add(q.id)
    // What is answered today still belongs to today's share, so the plan does not move during a day.
    const ids = own.filter((q) => firstDay(q) >= today).map((q) => q.id)
    if (ids.length > 0) weeks.push({ week, ids })
    else lastDone = Math.max(lastDone, ...own.map(firstDay))
  }

  const reviewFrom = days - keptDays(days, weeks)
  const plan = (study: PlanDay[]): Plan => ({ days, reviewFrom, study })
  if (weeks.length === 0) return plan([])
  if (weeks.length > reviewFrom) return plan(pack(weeks, reviewFrom).map((group, day) => ({ day, weeks: group })))

  // More days than weeks: one week at a time, evenly apart, counted from the day the last week was finished.
  // Counting from today instead would push the last week a little later every day.
  if (lastDone > -Infinity) {
    const since = lastDone - today
    const gap = Math.min(SLOWEST, (reviewFrom - since) / (weeks.length + 1))
    if (since + Math.floor(gap) >= 0) {
      return plan(weeks.map((w, i) => ({ day: since + Math.floor((i + 1) * gap), weeks: [w] })))
    }
  }
  const gap = Math.min(SLOWEST, reviewFrom / weeks.length)
  return plan(weeks.map((w, i) => ({ day: Math.floor(i * gap), weeks: [w] })))
}

// Wrong on its latest answer, whether that was in a week, in Quick recall or in the redo set.
export function stillWrong(questions: BankQuestion[], records: Record<string, QuestionRecord>): BankQuestion[] {
  return questions.filter((q) => records[q.id]?.attempts.at(-1)?.correct === false)
}

// open is the first of the weeks with a question still to answer.
type Ahead = { day: number; weeks: number[]; open: number }

export type TodayWork =
  | { kind: 'study'; weeks: number[]; open: number; total: number; done: number }
  | { kind: 'done'; next: Ahead }
  | { kind: 'free'; next: Ahead }
  | { kind: 'redo'; count: number }
  | { kind: 'finished' }

export function todayWork(plan: Plan, questions: BankQuestion[], records: Record<string, QuestionRecord>): TodayWork {
  const unanswered = (w: PlanWeek) => w.ids.filter((id) => !weekAnswer(records[id])).length
  const today = plan.study.find((d) => d.day === 0)
  const open = today?.weeks.find((w) => unanswered(w) > 0)
  if (today && open) {
    const total = load(today.weeks)
    const left = today.weeks.reduce((sum, w) => sum + unanswered(w), 0)
    return { kind: 'study', weeks: today.weeks.map((w) => w.week), open: open.week, total, done: total - left }
  }
  // A week already finished early keeps its day in the plan, but is not named as what comes next.
  const later = plan.study.find((d) => d.day > 0 && d.weeks.some((w) => unanswered(w) > 0))
  if (later) {
    const weeks = later.weeks.filter((w) => unanswered(w) > 0).map((w) => w.week)
    return { kind: today ? 'done' : 'free', next: { day: later.day, weeks, open: weeks[0] } }
  }
  const count = stillWrong(questions, records).length
  return count > 0 ? { kind: 'redo', count } : { kind: 'finished' }
}

export function weekNames(weeks: number[]): string {
  if (weeks.length === 1) return `Week ${weeks[0]}`
  const last = weeks[weeks.length - 1]
  if (weeks.length > 2 && last - weeks[0] === weeks.length - 1) return `Weeks ${weeks[0]} to ${last}`
  return `Weeks ${weeks.slice(0, -1).join(', ')} and ${last}`
}
