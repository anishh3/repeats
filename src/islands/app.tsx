import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { get, set } from 'idb-keyval'
import { decodeQrChunks, emptyProgress, encodeQrChunks, mergeProgress, packBackup, unpackBackup, type ProgressFile } from '../lib/backup'
import { slugsFor } from '../lib/slug'
import { isCorrect, round1, scoreMock, ASSIGNMENT_MINIMUM, EXAM_MINIMUM, BANDS } from '../lib/score'
import { scheduleAnswer } from '../lib/schedule'
import { shuffle, hashSeed } from '../lib/shuffle'
import {
  byRepeats,
  dueQuestions,
  repeatedAtLeast,
  runCount,
  sprintQueue,
  weakWeekNumbers,
  weakWeekQuestions,
  weekAccuracy,
  weekQuestions,
  weeksIn,
  type BankQuestion,
  type QuestionRecord,
} from '../lib/modes'
import { parseSavedAssignmentHtml, parseSavedAssignmentText } from '../lib/parse-upload'
import { fromMarkdown } from '../lib/markdown'

const KEY = 'repeats-progress'
const MOCK_N = 50
const MOCK_MS = 3 * 60 * 60 * 1000
const SHARE = 0.65

type Boot = { screen: string; courseId?: string; slug?: string; mode?: string; week?: number }
type CourseFile = {
  courseId: string
  title: string
  instructor: string
  institute: string
  verification: string
  questions: BankQuestion[]
}
type IndexCourse = {
  courseId: string
  title: string
  instructor: string
  institute: string
  runs: string[]
  questionCount: number
  verification: string
  slug?: string
}

function localDay(iso: string): string {
  const date = new Date(iso)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

async function loadProgress(): Promise<ProgressFile> {
  const stored = (await get(KEY)) as ProgressFile | undefined
  if (stored?.app === 'repeats' && stored.version === 1) return stored
  return emptyProgress(new Date().toISOString())
}

async function saveProgress(file: ProgressFile): Promise<void> {
  file.updatedAt = new Date().toISOString()
  await set(KEY, file)
}

function ensure(file: ProgressFile, courseId: string) {
  if (!file.courses[courseId]) {
    file.courses[courseId] = {
      examDate: null,
      assignmentMarks: null,
      dateUpdatedAt: null,
      marksUpdatedAt: null,
      openedAt: null,
      questions: {},
      lastMock: null,
      lastMockAt: null,
    }
  }
  return file.courses[courseId]
}

function daysUntil(iso: string, now = new Date()): number {
  const [y, m, d] = iso.split('-').map(Number)
  const exam = new Date(y, m - 1, d)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((exam.getTime() - today.getTime()) / 86400000)
}

function formatDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
}

function rich(text: string): string {
  const held = text.replace(/\\`/g, '\u0000')
  return fromMarkdown(held)
    .replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'))
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\n/g, '<br>')
    .replaceAll('\u0000', '`')
}

function Line(props: { mark?: preact.ComponentChildren; children: preact.ComponentChildren; side?: preact.ComponentChildren }) {
  return (
    <div class="line">
      <div class="m">{props.mark}</div>
      <div class="b">{props.children}</div>
      <div class="s">{props.side}</div>
    </div>
  )
}

function Tally(props: { n: number }) {
  const shown = Math.min(props.n, 12)
  const width = Math.max(28, Math.ceil(shown / 5) * 22)
  return (
    <span class={props.n >= 3 ? 'tally hot' : 'tally'} data-tally={props.n}>
      <svg width={width} height="22" viewBox={`0 0 ${width} 22`} aria-hidden="true">
        {Array.from({ length: shown }, (_, i) => {
          const group = Math.floor(i / 5)
          const k = i % 5
          const x = group * 22 + 3
          if (k === 4) {
            return <line x1={x - 1} y1="18" x2={x + 16} y2="3" stroke="currentColor" stroke-width="1.6" />
          }
          return <line x1={x + k * 4} y1="3" x2={x + k * 4} y2="18" stroke="currentColor" stroke-width="1.6" />
        })}
      </svg>
      <span>
        {props.n} {props.n === 1 ? 'run' : 'runs'}
      </span>
    </span>
  )
}

function weekClass(accuracy: number | null): string {
  if (accuracy === null) return 'week none'
  if (accuracy < 0.6) return 'week b0'
  if (accuracy < 0.75) return 'week b1'
  if (accuracy < 0.9) return 'week b2'
  return 'week b3'
}

export function App(props: { boot: Boot }) {
  const [progress, setProgress] = useState<ProgressFile | null>(null)
  const [progressError, setProgressError] = useState('')
  useEffect(() => {
    loadProgress().then(setProgress).catch(() => setProgressError('Your progress could not be read on this phone.'))
  }, [])
  if (progressError) return <p class="sheet">{progressError}</p>
  if (!progress) return <p class="sheet pencil">Loading your progress.</p>
  const update = (next: ProgressFile) => {
    setProgress({ ...next, courses: { ...next.courses } })
    return saveProgress(next)
  }
  const screen = props.boot.screen
  if (screen === 'search') return <Search progress={progress} />
  if (screen === 'course') return <CourseHome boot={props.boot} progress={progress} update={update} />
  if (screen === 'practice') return <Practice boot={props.boot} progress={progress} update={update} />
  if (screen === 'mock') return <Mock boot={props.boot} progress={progress} update={update} />
  if (screen === 'result') return <Result boot={props.boot} progress={progress} />
  if (screen === 'backup') return <Backup progress={progress} update={update} />
  if (screen === 'upload') return <Upload />
  return <p class="sheet">That page is not on Repeats.</p>
}

function Search(props: { progress: ProgressFile }) {
  const [courses, setCourses] = useState<IndexCourse[] | null>(null)
  const [query, setQuery] = useState('')
  const [loadError, setLoadError] = useState('')
  useEffect(() => {
    fetch('/data/index.json')
      .then((r) => {
        if (!r.ok) throw new Error('missing')
        return r.json()
      })
      .then((data) => {
        const slugs = slugsFor(data.courses)
        setCourses(data.courses.map((c: IndexCourse) => ({ ...c, slug: slugs.get(c.courseId) || '' })))
      })
      .catch(() => setLoadError('The course list could not be loaded.'))
  }, [])
  const q = query.trim().toLowerCase()
  const matched = (courses || []).filter((course) => {
    if (!q) return true
    return [course.title, course.instructor, course.institute, course.courseId, ...(course.runs || [])]
      .join(' ')
      .toLowerCase()
      .includes(q)
  })
  const opened = new Set((courses || []).filter((course) => props.progress.courses[course.courseId]?.openedAt).map((course) => course.courseId))
  const yours = matched.filter((course) => opened.has(course.courseId))
  const rest = matched.filter((course) => !opened.has(course.courseId))
  return (
    <div class="sheet" data-ready="search">
      <Line>
        <h1 class="display">Revise the questions NPTEL asks again.</h1>
        <p class="lede">
          Past weekly assignment questions with NPTEL's accepted answers, the most repeated first. Free, no sign-in, works offline.
        </p>
        <label class="field" for="q">Find your course</label>
        <input
          id="q"
          name="q"
          type="search"
          placeholder="Name or code, like noc20-cs35"
          value={query}
          onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
        />
      </Line>
      {yours.length > 0 && (
        <Line mark={<span class="with-head">Yours</span>}>
          <h2>Your courses</h2>
          {yours.map((course) => (
            <CourseLink course={course} progress={props.progress} />
          ))}
        </Line>
      )}
      <Line>
        <h2>All courses</h2>
        <p class="pencil">Accepted answers were read from NPTEL's assignment pages.</p>
        {loadError && <p>{loadError}</p>}
        {courses === null && !loadError && <p>Loading courses.</p>}
        {courses !== null && matched.length === 0 && (
          <p data-empty>
            No course matches that. If you have a saved assignment page, <a href={q ? `/upload?q=${encodeURIComponent(q)}` : '/upload'}>send it for the review queue</a>.
          </p>
        )}
        {rest.map((course) => (
          <CourseLink course={course} progress={props.progress} />
        ))}
      </Line>
    </div>
  )
}

function CourseLink(props: { course: IndexCourse; progress: ProgressFile }) {
  const record = props.progress.courses[props.course.courseId]
  const due = record
    ? Object.values(record.questions).filter((q) => q.fsrs && new Date(q.fsrs.due).getTime() <= Date.now()).length
    : 0
  return (
    <a class="row" href={`/c/${props.course.slug}`} data-course={props.course.slug}>
      <strong>{props.course.title}</strong>
      <span class="pencil">
        {props.course.instructor}, {props.course.institute}. {props.course.runs.join(', ')}
        {record?.examDate ? `. Exam on ${formatDay(record.examDate)}` : ''}
        {due > 0 ? `. ${due} due` : ''}
      </span>
    </a>
  )
}

function useCourse(courseId: string) {
  const [course, setCourse] = useState<CourseFile | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    fetch(`/data/${courseId}.json`)
      .then((r) => {
        if (!r.ok) throw new Error('missing')
        return r.json()
      })
      .then(setCourse)
      .catch(() => setFailed(true))
  }, [courseId])
  return { course, failed }
}

function CourseHome(props: { boot: Boot; progress: ProgressFile; update: (p: ProgressFile) => void }) {
  const { course, failed } = useCourse(props.boot.courseId || '')
  const [editingDate, setEditingDate] = useState(false)
  const [editingMarks, setEditingMarks] = useState(false)
  useEffect(() => {
    if (!course) return
    const next = props.progress
    const row = ensure(next, course.courseId)
    if (!row.openedAt) {
      row.openedAt = new Date().toISOString()
      props.update(next)
    }
  }, [course])
  if (failed) {
    return (
      <div class="sheet" data-ready="course-missing">
        <Line>
          <p>This course was not saved on this phone. Open it once while you are online.</p>
          <p><a href="/">All courses</a></p>
        </Line>
      </div>
    )
  }
  if (!course) return <p class="sheet">Loading the course.</p>
  const row = props.progress.courses[course.courseId]
  const records = row?.questions || {}
  const weeks = weeksIn(course.questions)
  const due = dueQuestions(course.questions, records, new Date()).length
  const weak = weakWeekNumbers(course.questions, records, weeks)
  const repeated = repeatedAtLeast(course.questions, 3).length
  const sprint = sprintQueue(course.questions, records).length
  const slug = props.boot.slug
  const start = (
    <a class="primary" href={`/c/${slug}/practice?mode=daily`}>
      Start daily review, {due} due
    </a>
  )
  return (
    <div class="sheet" data-ready="course">
      <Line>
        <p><a href="/">All courses</a></p>
        <h1>{course.title}</h1>
        <p class="pencil">{course.instructor}, {course.institute}. CC BY-NC-SA 4.0.</p>
      </Line>
      <Line
        mark={
          row?.examDate ? (
            <span>
              <strong>{daysUntil(row.examDate)}</strong> days
            </span>
          ) : (
            <span>Date not set</span>
          )
        }
      >
        {row?.examDate && !editingDate ? (
          <p>
            Exam on {formatDay(row.examDate)}{' '}
            <button class="quiet" type="button" onClick={() => setEditingDate(true)}>Change date</button>
          </p>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const value = new FormData(e.currentTarget).get('exam-date')
              if (typeof value !== 'string' || !value) return
              const next = props.progress
              const item = ensure(next, course.courseId)
              item.examDate = value
              item.dateUpdatedAt = new Date().toISOString()
              props.update(next)
              setEditingDate(false)
            }}
          >
            <label class="field" for="exam-date">Exam date</label>
            <input id="exam-date" name="exam-date" type="date" required defaultValue={row?.examDate || ''} />
            <p><button class="primary" type="submit">Save date</button></p>
          </form>
        )}
      </Line>
      <Line
        mark={
          <span>
            <strong>{row?.assignmentMarks ?? '–'}</strong> of 25
          </span>
        }
      >
        {row?.assignmentMarks != null && !editingMarks ? (
          <p>
            Your weekly assignment marks{' '}
            <button class="quiet" type="button" onClick={() => setEditingMarks(true)}>Change</button>
          </p>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const value = Number(new FormData(e.currentTarget).get('marks'))
              if (!Number.isFinite(value) || value < 0 || value > 25) return
              const next = props.progress
              const item = ensure(next, course.courseId)
              item.assignmentMarks = value
              item.marksUpdatedAt = new Date().toISOString()
              props.update(next)
              setEditingMarks(false)
            }}
          >
            <label class="field" for="marks">Your weekly assignment marks, out of 25</label>
            <input id="marks" name="marks" type="number" min="0" max="25" step="0.5" required defaultValue={row?.assignmentMarks ?? ''} />
            <p><button class="primary" type="submit">Save marks</button></p>
          </form>
        )}
      </Line>
      <Line>
        <h2>How you are doing by week</h2>
        <div class="legend">
          <span><i class="swatch" style="background:var(--week-0);box-shadow:inset 0 -2px 0 var(--red-pen)" /> Under 60%</span>
          <span><i class="swatch" style="background:var(--week-1)" /> 60–74%</span>
          <span><i class="swatch" style="background:var(--week-2)" /> 75–89%</span>
          <span><i class="swatch" style="background:var(--week-3)" /> 90% or more</span>
          <span><i class="swatch" style="border:1px dashed var(--rule)" /> Not tried</span>
        </div>
        <div class="week-grid">
          {weeks.map((week) => {
            const accuracy = weekAccuracy(course.questions, records, week)
            return (
              <a class={weekClass(accuracy)} href={`/c/${slug}/w/${week}`} data-mode="week" data-week={week}>
                <span>Week {week}</span>
                <b>{accuracy === null ? '–' : `${Math.round(accuracy * 100)}%`}</b>
              </a>
            )
          })}
        </div>
        <p class="pencil">Tap a week to practise every run's questions for it.</p>
      </Line>
      <Line mark={<span><strong>{due}</strong> due</span>} side={start}>
        <a class="mode" href={`/c/${slug}/practice?mode=daily`} data-mode="daily">
          <strong>Daily review</strong>
          <span class="pencil">Questions you missed come back at growing gaps, the last one 2 days before your exam.</span>
        </a>
      </Line>
      <Line mark={repeated > 0 ? <Tally n={3} /> : <span data-three-plus="0"><strong>0</strong> in 3+</span>}>
        <a class="mode" href={`/c/${slug}/practice?mode=repeated`} data-mode="repeated">
          <strong>Most repeated</strong>
          <span class="pencil">
            {repeated > 0
              ? `${repeated} questions asked in 3 or more runs, the most repeated first.`
              : 'No question has been asked in 3 or more runs yet. The list still opens in repeat order.'}
          </span>
        </a>
      </Line>
      <Line mark={<span class="warn"><strong>{weak.length}</strong> weeks</span>}>
        <a class="mode" href={`/c/${slug}/practice?mode=weak`} data-mode="weak">
          <strong>Weak weeks</strong>
          <span class="pencil">
            {weak.length > 0 ? `Weeks ${weak.join(', ')} are under 60%. Practise only those.` : 'No weak weeks yet. Finish a week to see which fall under 60%.'}
          </span>
        </a>
      </Line>
      <Line mark={<span><strong>{course.questions.length}</strong></span>}>
        <a class="mode" href={`/c/${slug}/practice?mode=recall`} data-mode="recall">
          <strong>Quick recall</strong>
          <span class="pencil">See a question, tap to see its answer. No options, fast.</span>
        </a>
      </Line>
      <Line mark={<span><strong>{sprint}</strong></span>}>
        <a class="mode" href={`/c/${slug}/practice?mode=sprint`} data-mode="sprint">
          <strong>Exam-eve sprint</strong>
          <span class="pencil">The most repeated questions plus every one you missed twice.</span>
        </a>
      </Line>
      <Line mark={<span><strong>{Math.min(MOCK_N, course.questions.length)}</strong></span>}>
        <a class="mode" href={`/c/${slug}/mock`} data-mode="mock">
          <strong>Mock exam</strong>
          <span class="pencil">{Math.min(MOCK_N, course.questions.length)} questions in 3 hours, no answers until you submit.</span>
        </a>
      </Line>
      <div class="line dock-phone">
        <div class="m"></div>
        <div class="b">{start}</div>
      </div>
    </div>
  )
}

function modeFrom(boot: Boot): { mode: string; week?: number } {
  if (boot.mode) return { mode: boot.mode, week: boot.week }
  const params = new URLSearchParams(location.search)
  return { mode: params.get('mode') || 'repeated', week: Number(params.get('week') || 0) || undefined }
}

function Practice(props: { boot: Boot; progress: ProgressFile; update: (p: ProgressFile) => void | Promise<void> }) {
  const { course, failed } = useCourse(props.boot.courseId || '')
  const { mode, week } = modeFrom(props.boot)
  const [index, setIndex] = useState(0)
  const [picked, setPicked] = useState<string[]>([])
  const [checked, setChecked] = useState(false)
  const [show, setShow] = useState(false)
  const [seed] = useState(() => hashSeed(`${props.boot.courseId}:${mode}:${week}:${Date.now()}`))
  const [queue, setQueue] = useState<BankQuestion[] | null>(null)
  const [results, setResults] = useState<Record<string, boolean>>({})
  useEffect(() => {
    if (!course || queue) return
    // Taken once. Rebuilding after an answer drops that question and shows the next one as already checked.
    const row = props.progress.courses[course.courseId]
    const missedIds = ((row?.lastMock as { missedIds?: string[] } | null)?.missedIds) || []
    setQueue(orderQueue(queueFor(course, row?.questions || {}, mode, week, missedIds), mode, seed))
  }, [course])
  if (failed) return <p class="sheet">The questions could not be loaded.</p>
  if (!course || !queue) return <p class="sheet">Loading questions.</p>
  const title = modeTitle(mode, week)
  const records = props.progress.courses[course.courseId]?.questions || {}
  if (queue.length === 0) {
    return (
      <div class="sheet" data-ready="practice" data-mode={mode}>
        <Line>
          <p><a href={`/c/${props.boot.slug}`}>{course.title}</a></p>
          <h1>{title}</h1>
          <p data-empty-queue>{emptyCopy(mode, course)}</p>
        </Line>
      </div>
    )
  }
  if (index >= queue.length) {
    const right = queue.filter((q) => results[q.id]).length
    return (
      <div class="sheet" data-ready="practice" data-summary>
        <Line>
          <h1>{title}</h1>
          <p>{right} of {queue.length} right this time.</p>
          <p><a href={`/c/${props.boot.slug}`}>Back to the course</a></p>
        </Line>
      </div>
    )
  }
  const question = queue[index]
  const options = shuffle(question.options, seed + index)
  const correct = checked && isCorrect(question, picked)
  const acceptedText = acceptedLabel(question)
  return (
    <div class="sheet" data-ready="practice" data-mode={mode}>
      <Line
        mark={
          <span>
            <Tally n={runCount(question)} />
            {checked && (correct ? <Tick /> : <Cross />)}
          </span>
        }
      >
        <p>
          <a href={`/c/${props.boot.slug}`}>{course.title}</a>
        </p>
        <p>
          <strong>{title}</strong> {index + 1} of {queue.length}
        </p>
        {mode === 'repeated' && repeatedAtLeast(course.questions, 3).length === 0 && (
          <p data-repeated-empty>No question in this course has been asked in 3 or more runs yet. These are in repeat order, one run each.</p>
        )}
        <div class="progress" aria-hidden="true"><span style={`width:${(index / queue.length) * 100}%`} /></div>
        <p class="question" dangerouslySetInnerHTML={{ __html: rich(question.stem) }} />
        {question.images.map((src) => (
          <img class="figure" src={`/${src}`} alt="Figure from the NPTEL assignment" />
        ))}
        {mode !== 'recall' &&
          options.map((option) => {
            const on = picked.includes(option.id)
            const cls = !checked ? (on ? 'option picked' : 'option') : optionClass(question, option.id, picked)
            return (
              <button
                class={cls}
                type="button"
                data-option={option.id}
                disabled={checked}
                onClick={() => {
                  if (question.type === 'multiple') {
                    setPicked(on ? picked.filter((id) => id !== option.id) : [...picked, option.id])
                  } else {
                    setPicked([option.id])
                    grade(true, [option.id])
                  }
                }}
              >
                <span dangerouslySetInnerHTML={{ __html: rich(option.text) }} />
              </button>
            )
          })}
        {mode !== 'recall' && question.type !== 'single' && !checked && (
          <p><button class="primary" type="button" onClick={() => grade(true, picked)}>Check</button></p>
        )}
        {mode === 'recall' && !show && (
          <p><button class="primary" type="button" onClick={() => setShow(true)}>Show answer</button></p>
        )}
        {(checked || (mode === 'recall' && show)) && (
          <div>
            <p class="accepted" data-accepted>Accepted answer: {acceptedText}</p>
            {question.solution && (
              <details class="folded">
                <summary>NPTEL's solution</summary>
                <p dangerouslySetInnerHTML={{ __html: rich(question.solution) }} />
              </details>
            )}
            {mode === 'daily' && records[question.id]?.fsrs && (
              <p class="pencil">Next review {formatDay(localDay(records[question.id].fsrs!.due))}.</p>
            )}
            <p class="pencil">
              {question.runs[0]?.run}, week {question.runs[0]?.week}, question {question.runs[0]?.number}.{' '}
              <a href={question.sourceUrl}>Source</a>
            </p>
            {question.runs.length > 1 && <p class="pencil">Also asked in {question.runs.slice(1).map((r) => r.run).join(', ')}.</p>}
            <p class="pencil">{question.credit}</p>
            <Mistake courseId={course.courseId} question={question} />
            {mode === 'recall' && (
              <p>
                <button class="primary" type="button" onClick={() => grade(true, question.accepted as string[])}>I knew it</button>{' '}
                <button type="button" onClick={() => grade(false, [])}>I didn't</button>
              </p>
            )}
            {mode !== 'recall' && (
              <p><button class="primary" type="button" data-action="next" onClick={() => { setIndex(index + 1); setPicked([]); setChecked(false) }}>Next</button></p>
            )}
          </div>
        )}
      </Line>
    </div>
  )

  function grade(knew: boolean, choice: string[]) {
    const ok = mode === 'recall' ? knew : isCorrect(question, choice)
    const now = new Date()
    const next = props.progress
    const item = ensure(next, course.courseId)
    const prev = item.questions[question.id]
    const fsrs = !ok || prev?.fsrs || mode === 'daily' || mode === 'recall'
      ? scheduleAnswer(prev?.fsrs || null, ok, now, item.examDate)
      : prev?.fsrs || null
    item.questions[question.id] = {
      updatedAt: now.toISOString(),
      missed: (prev?.missed || 0) + (ok ? 0 : 1),
      attempts: [...(prev?.attempts || []), { at: now.toISOString(), correct: ok, mode }].slice(-20),
      fsrs,
    }
    props.update(next)
    setResults({ ...results, [question.id]: ok })
    if (mode === 'recall') {
      setIndex(index + 1)
      setShow(false)
      setChecked(false)
    } else {
      setChecked(true)
      setPicked(choice)
    }
  }
}

function queueFor(course: CourseFile, records: Record<string, QuestionRecord | undefined>, mode: string, week: number | undefined, missedIds: string[]): BankQuestion[] {
  if (mode === 'week' && week) return weekQuestions(course.questions, week)
  if (mode === 'repeated') return byRepeats(course.questions)
  if (mode === 'daily') return dueQuestions(course.questions, records, new Date())
  if (mode === 'weak') return weakWeekQuestions(course.questions, records, weeksIn(course.questions))
  if (mode === 'sprint') return sprintQueue(course.questions, records)
  if (mode === 'recall') return course.questions.slice()
  if (mode === 'missed') {
    const ids = new Set(missedIds)
    return course.questions.filter((q) => ids.has(q.id))
  }
  return byRepeats(course.questions)
}

function orderQueue(items: BankQuestion[], mode: string, seed: number): BankQuestion[] {
  if (mode === 'repeated' || mode === 'sprint') {
    const groups = new Map<number, BankQuestion[]>()
    for (const item of items) {
      const n = runCount(item)
      groups.set(n, [...(groups.get(n) || []), item])
    }
    return [...groups.keys()].sort((a, b) => b - a).flatMap((n) => shuffle(groups.get(n) || [], seed + n))
  }
  return shuffle(items, seed)
}

function modeTitle(mode: string, week?: number): string {
  if (mode === 'week') return `Week ${week}`
  if (mode === 'daily') return 'Daily review'
  if (mode === 'weak') return 'Weak weeks'
  if (mode === 'recall') return 'Quick recall'
  if (mode === 'sprint') return 'Exam-eve sprint'
  if (mode === 'missed') return 'Questions you missed'
  return 'Most repeated'
}

function emptyCopy(mode: string, course: CourseFile): string {
  if (mode === 'repeated') return 'No question in this course has been asked in 3 or more runs yet.'
  if (mode === 'daily') return rowDate(course) 
  if (mode === 'weak') return 'No weak weeks yet. Finish a week first.'
  if (mode === 'sprint') return 'Nothing to sprint yet. Miss a question twice, or wait until a question has been asked in 3 runs.'
  return 'Nothing in this set.'
}

function rowDate(course: CourseFile): string {
  return 'Nothing is due. Miss a question in practice and it comes back here. Set an exam date on the course page so the last pass lands 2 days before it.'
}

function acceptedLabel(question: BankQuestion): string {
  if (question.type === 'single' || question.type === 'multiple') {
    const ids = new Set(question.accepted as string[])
    return question.options.filter((o) => ids.has(o.id)).map((o) => fromMarkdown(o.text)).join('; ')
  }
  return (question.accepted as Array<{ text?: string; value?: number; min?: number; max?: number }>)
    .map((a) => fromMarkdown(a.text || (a.value !== undefined ? String(a.value) : `${a.min}–${a.max}`)))
    .join('; ')
}

function optionClass(question: BankQuestion, id: string, picked: string[]): string {
  const want = new Set(question.accepted as string[])
  if (want.has(id)) return 'option right'
  if (picked.includes(id)) return 'option wrong'
  return 'option'
}

function Tick() {
  return (
    <svg class="draw" width="28" height="28" viewBox="0 0 28 28" aria-label="Right">
      <path d="M6 14 l6 6 l10 -12" fill="none" stroke="var(--green-ink)" stroke-width="2.4" />
    </svg>
  )
}
function Cross() {
  return (
    <svg class="draw" width="28" height="28" viewBox="0 0 28 28" aria-label="Wrong">
      <path d="M7 7 l14 14 M21 7 l-14 14" fill="none" stroke="var(--red-pen)" stroke-width="2.4" />
    </svg>
  )
}

function Mistake(props: { courseId: string; question: BankQuestion }) {
  const [open, setOpen] = useState(false)
  const [sent, setSent] = useState('')
  if (!open) return <p><button class="quiet" type="button" onClick={() => setOpen(true)}>Report a mistake</button></p>
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        const note = String(new FormData(e.currentTarget).get('note') || '')
        const response = await fetch('/api/report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            courseId: props.courseId,
            questionId: props.question.id,
            note,
            sourceUrl: props.question.sourceUrl,
          }),
        }).catch(() => null)
        setSent(response && response.ok ? 'Sent to the review queue.' : 'The review queue is not set up on this copy. The question bank was not changed.')
      }}
    >
      <label class="field" for="note">What is wrong?</label>
      <textarea id="note" name="note" required />
      <p><button class="primary" type="submit">Send report</button></p>
      {sent && <p>{sent}</p>}
    </form>
  )
}

type Draft = {
  startedAt: string
  ids: string[]
  answers: Record<string, string[]>
  marked: string[]
  seen: string[]
  index: number
  begun?: boolean
}

function Mock(props: { boot: Boot; progress: ProgressFile; update: (p: ProgressFile) => void | Promise<void> }) {
  const { course, failed } = useCourse(props.boot.courseId || '')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [now, setNow] = useState(Date.now())
  const [confirming, setConfirming] = useState(false)
  const [palette, setPalette] = useState(false)
  const [looked, setLooked] = useState(false)
  const started = useRef(false)
  const finishing = useRef(false)
  const submitRef = useRef<() => void>(() => {})
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    if (!course || started.current) return
    started.current = true
    const saved = props.progress.courses[course.courseId]?.mockDraft as Draft | undefined
    const resumed = saved ? draftStillIn(course, saved) : null
    const lookedOnly = resumed && resumed.begun !== true && Object.keys(resumed.answers).length === 0
    if (resumed && !lookedOnly) {
      setDraft(resumed)
      if (resumed.ids.length !== saved?.ids.length) {
        const file = props.progress
        const item = ensure(file, course.courseId)
        item.mockDraft = resumed
        item.mockDraftAt = new Date().toISOString()
        void props.update(file)
      }
    } else if (saved) {
      const file = props.progress
      const item = ensure(file, course.courseId)
      item.mockDraft = null
      item.mockDraftAt = null
      void props.update(file)
    }
    setLooked(true)
  }, [course])
  useEffect(() => {
    if (!draft) return
    if (MOCK_MS - (Date.now() - new Date(draft.startedAt).getTime()) <= 0) submitRef.current()
  }, [now, draft])
  function begin() {
    if (!course || draft) return
    const ids = shuffle(course.questions, hashSeed(course.courseId + String(Date.now()))).slice(0, MOCK_N).map((q) => q.id)
    const next = { startedAt: new Date().toISOString(), ids, answers: {}, marked: [], seen: [ids[0]], index: 0, begun: true }
    setDraft(next)
    const file = props.progress
    const item = ensure(file, course.courseId)
    item.mockDraft = next
    item.mockDraftAt = next.startedAt
    void props.update(file)
  }
  if (failed) return <p class="sheet">The questions could not be loaded.</p>
  if (!course || !looked) return <p class="sheet">Loading the mock.</p>
  if (!draft) {
    return (
      <div class="sheet" data-ready="mock-start">
        <Line>
          <h1>Mock exam</h1>
          <p>{Math.min(MOCK_N, course.questions.length)} questions in 3 hours. No answers until you submit. The clock starts when you press Start.</p>
          <p class="pencil">Unanswered questions count as wrong. Only questions you answer wrong come back in daily review.</p>
          <p><button class="primary" type="button" data-action="start-mock" onClick={begin}>Start mock</button></p>
        </Line>
      </div>
    )
  }
  const left = Math.max(0, MOCK_MS - (now - new Date(draft.startedAt).getTime()))
  const question = course.questions.find((q) => q.id === draft.ids[draft.index])
  const options = question ? shuffle(question.options, hashSeed(draft.startedAt + question.id)) : []
  const answered = Object.keys(draft.answers).length
  function patch(next: Draft) {
    const file = props.progress
    const item = ensure(file, course.courseId)
    item.mockDraft = next
    item.mockDraftAt = new Date().toISOString()
    void props.update(file)
    setDraft(next)
  }
  async function submit() {
    if (finishing.current) return
    finishing.current = true
    const paper = draft.ids.flatMap((id) => {
      const q = course.questions.find((item) => item.id === id)
      return q ? [q] : []
    })
    const pickedRight = paper.filter((q) => isCorrect(q, draft.answers[q.id] || []))
    const missed = paper.filter((q) => {
      const picked = draft.answers[q.id] || []
      return picked.length > 0 && !isCorrect(q, picked)
    }).map((q) => q.id)
    const at = new Date().toISOString()
    const next = props.progress
    const item = ensure(next, course.courseId)
    item.lastMock = {
      at,
      courseId: course.courseId,
      correct: pickedRight.length,
      asked: paper.length,
      missedIds: missed,
      share: SHARE,
      assignmentMarks: item.assignmentMarks ?? 0,
    }
    item.lastMockAt = at
    const stamp = new Date()
    for (const id of missed) {
      const prev = item.questions[id]
      item.questions[id] = {
        updatedAt: at,
        missed: (prev?.missed || 0) + 1,
        attempts: [...(prev?.attempts || []), { at, correct: false, mode: 'mock' }].slice(-20),
        fsrs: scheduleAnswer(prev?.fsrs || null, false, stamp, item.examDate),
      }
    }
    item.mockDraft = null
    item.mockDraftAt = null
    try {
      await props.update(next)
    } catch {
      finishing.current = false
      return
    }
    location.href = `/c/${props.boot.slug}/result`
  }
  submitRef.current = () => { void submit() }
  if (!question) return <p class="sheet">That question is no longer in this course.</p>
  const clock = formatLeft(left)
  return (
    <div class="sheet" data-ready="mock">
      <Line
        mark={<span><strong>{draft.index + 1}</strong> of {draft.ids.length}</span>}
        side={
          <div>
            <p><strong>{clock} left</strong></p>
            <p class="pencil">{answered} of {draft.ids.length} answered</p>
            <Palette draft={draft} onJump={(i) => patch({ ...draft, index: i, seen: [...new Set([...draft.seen, draft.ids[i]])] })} />
            <p><button type="button" data-action="submit" onClick={() => setConfirming(true)}>Submit mock</button></p>
          </div>
        }
      >
        <p class="phone-only"><strong>{clock} left</strong> · {answered} of {draft.ids.length} answered</p>
        <p class="question" dangerouslySetInnerHTML={{ __html: rich(question.stem) }} />
        {question.images.map((src) => (
          <img class="figure" src={`/${src}`} alt="Figure from the NPTEL assignment" />
        ))}
        {options.map((option) => {
          const on = (draft.answers[question.id] || []).includes(option.id)
          return (
            <button
              class={on ? 'option picked' : 'option'}
              type="button"
              data-option={option.id}
              disabled={left === 0}
              onClick={() => {
                if (left === 0) return
                const answers = { ...draft.answers, [question.id]: [option.id] }
                patch({ ...draft, answers, seen: [...new Set([...draft.seen, question.id])] })
              }}
            >
              <span dangerouslySetInnerHTML={{ __html: rich(option.text) }} />
            </button>
          )
        })}
        <p>
          <button
            type="button"
            data-action="mark"
            onClick={() => {
              const marked = draft.marked.includes(question.id)
                ? draft.marked.filter((id) => id !== question.id)
                : [...draft.marked, question.id]
              patch({ ...draft, marked })
            }}
          >
            {draft.marked.includes(question.id) ? 'Marked for review' : 'Mark for review'}
          </button>
        </p>
        <div class="nav-row">
          <button type="button" onClick={() => patch(jump(draft, draft.index - 1))}>Previous</button>
          <button class="phone-only" type="button" onClick={() => setPalette(true)}>All {draft.ids.length}</button>
          <button class="primary" type="button" data-action="save-next" onClick={() => patch(jump(draft, draft.index + 1))}>Save and next</button>
        </div>
        {palette && (
          <div class="sheet-panel">
            <Palette draft={draft} onJump={(i) => { patch(jump(draft, i)); setPalette(false) }} />
            <p><button type="button" onClick={() => setPalette(false)}>Close</button></p>
          </div>
        )}
        {confirming && (
          <div class="note" data-confirm>
            <p>Submit the mock? You have answered {answered} of {draft.ids.length}. Unanswered questions count as wrong. Only questions you answered wrong come back in daily review.</p>
            <p>
              <button type="button" onClick={() => setConfirming(false)}>Keep going</button>{' '}
              <button class="primary" type="button" data-action="confirm-submit" onClick={submit}>Submit mock</button>
            </p>
          </div>
        )}
        {left === 0 && <p>Time is up. Submitting the mock.</p>}
      </Line>
    </div>
  )
}

function draftStillIn(course: CourseFile, draft: Draft): Draft | null {
  const live = new Set(course.questions.map((q) => q.id))
  const ids = draft.ids.filter((id) => live.has(id))
  if (ids.length === 0) return null
  const current = draft.ids[draft.index]
  const keep = new Set(ids)
  return {
    ...draft,
    ids,
    index: current && keep.has(current) ? ids.indexOf(current) : 0,
    answers: Object.fromEntries(Object.entries(draft.answers).filter(([id]) => keep.has(id))),
    marked: draft.marked.filter((id) => keep.has(id)),
    seen: (() => {
      const kept = draft.seen.filter((id) => keep.has(id))
      return kept.length > 0 ? kept : [ids[0]]
    })(),
  }
}

function jump(draft: Draft, index: number): Draft {
  const next = Math.max(0, Math.min(draft.ids.length - 1, index))
  return { ...draft, index: next, seen: [...new Set([...draft.seen, draft.ids[next]])] }
}

function Palette(props: { draft: Draft; onJump: (i: number) => void }) {
  return (
    <div class="palette" data-palette>
      {props.draft.ids.map((id, i) => {
        const answered = props.draft.answers[id]
        const marked = props.draft.marked.includes(id)
        const seen = props.draft.seen.includes(id)
        const state = marked && answered ? 'answered-marked' : marked ? 'marked' : answered ? 'answered' : seen ? 'seen' : 'unseen'
        return (
          <button
            type="button"
            class={`cell ${answered ? 'answered' : ''} ${marked ? 'marked' : ''} ${state} ${i === props.draft.index ? 'current' : ''}`}
            data-state={state}
            onClick={() => props.onJump(i)}
          >
            {i + 1}
          </button>
        )
      })}
    </div>
  )
}

function formatLeft(ms: number): string {
  const total = Math.ceil(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function Result(props: { boot: Boot; progress: ProgressFile }) {
  const { course, failed } = useCourse(props.boot.courseId || '')
  const row = props.progress.courses[props.boot.courseId || '']
  const last = row?.lastMock as {
    correct: number
    asked: number
    share: number
    assignmentMarks: number
    missedIds: string[]
    at: string
  } | null
  if (failed) return <p class="sheet">The questions could not be loaded.</p>
  if (!course) return <p class="sheet">Loading.</p>
  if (!last) {
    return (
      <div class="sheet" data-ready="result">
        <Line>
          <p>No mock yet. <a href={`/c/${props.boot.slug}/mock`}>Sit the mock</a>.</p>
        </Line>
      </div>
    )
  }
  const scored = scoreMock(last)
  const shown = round1(scored.total).toFixed(1)
  return (
    <div class="sheet" data-ready="result">
      <Line>
        <p><a href={`/c/${props.boot.slug}`}>Course</a></p>
        <h1>Mock exam result</h1>
        <p class="pencil">{course.title}</p>
        <p>Your predicted final score is at least</p>
        <div class="score-row">
          <svg class="circle" viewBox="0 0 168 120" aria-hidden="true">
            <ellipse cx="84" cy="60" rx="72" ry="46" fill="none" stroke="var(--red-pen)" stroke-width="3" transform="rotate(-6 84 60)" />
          </svg>
          <div class="score-num">
            <strong data-score>{shown}</strong>
            <span>{scored.band}</span>
            <span class="pencil">out of 100</span>
          </div>
        </div>
        <table class="ladder">
          <tbody>
            {ladderRows(scored.total).map((item) => (
              <tr class={item.you ? 'you' : ''}>
                <td>{item.mark}</td>
                <td>{item.name}</td>
                <td>{item.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p class="pencil">
          Assignment questions can give at most {round1(scored.maxExamFromAssignments).toFixed(1)} of the 75 exam marks.
          A higher band also needs exam questions from outside the assignments.
        </p>
        <p><a href={`/c/${props.boot.slug}/practice?mode=missed`}>Practise the {last.missedIds.length} you answered wrong</a></p>
        {Math.max(0, last.asked - last.correct - last.missedIds.length) > 0 && (
          <p class="pencil">{Math.max(0, last.asked - last.correct - last.missedIds.length)} unanswered counted as wrong. They are not brought back in daily review.</p>
        )}
        <h2>Accepted answers</h2>
        {last.missedIds.slice(0, 8).map((id) => {
          const q = course.questions.find((item) => item.id === id)
          if (!q) return null
          return (
            <p data-accepted>
              <span class="question">{fromMarkdown(q.stem)}</span>
              <br />
              Accepted answer: {acceptedLabel(q)}
            </p>
          )
        })}
      </Line>
      <Line side={
        <div>
          <h2>How it adds up</h2>
          <p>Mock: {last.correct} of {last.asked} right <strong>{Math.round(scored.accuracy * 100)}%</strong></p>
          <p>Exam marks from assignment questions <strong>{round1(scored.examOutOf75).toFixed(1)}</strong></p>
          <p class="pencil">{Math.round(last.share * 100)}% of the exam × {Math.round(scored.accuracy * 100)}% = {round1(scored.examOutOf100)} of 100, scaled to 75</p>
          <p>Your weekly assignment marks <strong>{last.assignmentMarks}</strong></p>
          <p class="pencil">Out of 25, as you entered them</p>
          <p>Predicted final score, at least <strong>{shown}</strong></p>
          <p class="pencil">About {Math.round((1 - last.share) * 100)}% of the exam is not from past assignments. It counts as 0 here, so your real score can only be higher.</p>
          <h2>Both minimums</h2>
          <p>{scored.assignmentMinimumMet ? 'Met' : 'Not met'}: assignments {last.assignmentMarks} of 25, needs {ASSIGNMENT_MINIMUM}</p>
          <p>{scored.examMinimumMet ? 'Met' : 'Not met'}: exam {round1(scored.examOutOf75).toFixed(1)} of 75, needs {EXAM_MINIMUM}</p>
        </div>
      }>
        <div class="side-copy">
          <h2>How it adds up</h2>
          <p data-working>Exam floor {round1(scored.examOutOf75).toFixed(1)} of 75, plus assignment marks {last.assignmentMarks}, total at least {shown}.</p>
        </div>
      </Line>
    </div>
  )
}

function ladderRows(total: number): { mark: string; name: string; note: string; you?: boolean }[] {
  const rows: { mark: string; name: string; note: string; you?: boolean }[] = BANDS.map((band) => ({
    mark: String(band.min),
    name: band.name,
    note: total >= band.min ? 'Reached' : `${round1(band.min - total).toFixed(1)} more`,
  }))
  rows.push({ mark: round1(total).toFixed(1), name: 'You', note: '', you: true })
  return rows.sort((a, b) => Number(b.mark) - Number(a.mark))
}

function Backup(props: { progress: ProgressFile; update: (p: ProgressFile) => void }) {
  const [saved, setSaved] = useState('')
  const [codes, setCodes] = useState<string[]>([])
  const [qrOpen, setQrOpen] = useState(false)
  const [note, setNote] = useState('')
  const json = useMemo(() => JSON.stringify(props.progress), [props.progress])
  async function showCodes() {
    if (qrOpen) {
      setQrOpen(false)
      return
    }
    try {
      if (codes.length === 0) {
        const chunks = encodeQrChunks(await packBackup(json))
        const QR = await import('qrcode')
        const drawn = await Promise.all(chunks.map((chunk) => QR.toString(chunk, { type: 'svg', margin: 1, errorCorrectionLevel: 'L' })))
        setCodes(drawn)
      }
      setQrOpen(true)
    } catch {
      setNote('QR codes could not be drawn on this phone. Save a backup file instead.')
    }
  }
  function saveFile() {
    const day = new Date().toISOString().slice(0, 10)
    const name = `repeats-backup-${day}.json`
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    URL.revokeObjectURL(url)
    const next = props.progress
    next.lastBackupAt = new Date().toISOString()
    props.update(next)
    setSaved(`Backup file saved: ${name}, ${Math.max(1, Math.round(blob.size / 1024))} KB`)
  }
  async function restoreText(text: string) {
    try {
      const incoming = JSON.parse(await unpackBackup(text.trim())) as ProgressFile
      if (incoming.app !== 'repeats' || incoming.version !== 1) throw new Error('not-a-repeats-backup')
      props.update(mergeProgress(props.progress, incoming))
      setNote('Restored. Each question kept its newer record.')
    } catch {
      setNote('That backup could not be read. Nothing was changed.')
    }
  }
  return (
    <div class="sheet" data-ready="backup">
      <Line
        mark={props.progress.lastBackupAt ? <span class="with-head">Saved</span> : <span class="with-head">None yet</span>}
        side={<p class="pencil">Restoring keeps the newer record of each question, so nothing you did later on this phone is lost.</p>}
      >
        <h1>Backup and restore</h1>
        <p class="note">Your progress is kept only in this browser. Clearing browser data, or switching phones, loses it unless you have a backup.</p>
        <p>{props.progress.lastBackupAt ? `Last backup: ${formatDay(localDay(props.progress.lastBackupAt))}` : 'No backup saved from this phone yet.'}</p>
        <p><button class="primary" type="button" data-action="save-backup" onClick={saveFile}>Save backup file</button></p>
        {saved && <p data-saved>{saved}</p>}
        <p><button type="button" data-action="show-qr" onClick={showCodes}>{qrOpen ? 'Hide QR code' : 'Show QR code'}</button></p>
        {qrOpen && codes.map((svg, i) => (
          <figure class="qr">
            <div dangerouslySetInnerHTML={{ __html: svg }} />
            <figcaption>{codes.length > 1 ? `Code ${i + 1} of ${codes.length}` : 'One code'}</figcaption>
          </figure>
        ))}
        <h2>Restore</h2>
        <label class="field" for="backup-file">Choose backup file</label>
        <input
          id="backup-file"
          name="backup-file"
          type="file"
          accept="application/json"
          onChange={async (e) => {
            const file = (e.target as HTMLInputElement).files?.[0]
            if (!file) return
            try {
              await restoreText(await file.text())
            } catch {
              setNote('That backup could not be read. Nothing was changed.')
            }
          }}
        />
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            try {
              const raw = String(new FormData(e.currentTarget).get('code') || '')
              const parts = raw.split(/\n(?=repeats:)/).map((s) => s.trim()).filter(Boolean)
              const text = parts[0]?.startsWith('repeats:') ? decodeQrChunks(parts) : raw
              await restoreText(text)
            } catch {
              setNote('That backup could not be read. Nothing was changed.')
            }
          }}
        >
          <label class="field" for="code">Or paste a backup code</label>
          <textarea id="code" name="code" />
          <p><button type="submit">Restore from code</button></p>
        </form>
        {note && <p data-restored>{note}</p>}
      </Line>
    </div>
  )
}

function Upload() {
  const [parsed, setParsed] = useState<{ refused: boolean; questions: { stem: string; acceptedText: string }[]; reason: string | null } | null>(null)
  const [title, setTitle] = useState('')
  const [courseName, setCourseName] = useState(() => new URLSearchParams(location.search).get('q') || '')
  const [sent, setSent] = useState('')
  return (
    <div class="sheet" data-ready="upload">
      <Line>
        <h1>Send a saved assignment page</h1>
        <p>Drop a page you saved from NPTEL after the due date. The browser reads the accepted answers and can send them to the review queue. It does not add them to the question bank.</p>
        <label class="field" for="page">Saved page</label>
        <input
          id="page"
          name="page"
          type="file"
          accept=".html,.htm,.txt,.pdf,text/html"
          onChange={async (e) => {
            const file = (e.target as HTMLInputElement).files?.[0]
            if (!file) return
            setTitle(file.name)
            const text = await file.text()
            const result = file.name.endsWith('.pdf') ? parseSavedAssignmentText(text) : parseSavedAssignmentHtml(text)
            setParsed(result)
            setSent(file.name.endsWith('.pdf') && result.refused ? 'This PDF’s text could not be read here. Save the assignment page as HTML and drop that instead.' : '')
          }}
        />
        {parsed && !parsed.refused && (
          <p data-extracted>Read {parsed.questions.length} accepted answers. Nothing was added to the question bank.</p>
        )}
        {parsed?.refused && <p data-refused>No accepted answers on that page, so it was not sent.</p>}
        {parsed && !parsed.refused && (
          <p>
            <label class="field" for="course-name">Course name or run code</label>
            <input id="course-name" name="course-name" type="text" required value={courseName} onInput={(e) => setCourseName((e.target as HTMLInputElement).value)} />
            <button
              class="primary"
              type="button"
              disabled={!courseName.trim()}
              onClick={async () => {
                if (!courseName.trim()) {
                  setSent('Name the course or its run code so the review queue can route the page.')
                  return
                }
                const response = await fetch('/api/upload', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ courseId: courseName.trim(), pageTitle: title, questions: parsed.questions }),
                }).catch(() => null)
                setSent(response && response.ok ? 'Sent to the review queue.' : 'The review queue is not set up on this copy. Nothing was added to the question bank.')
              }}
            >
              Send to the review queue
            </button>
          </p>
        )}
        {sent && <p>{sent}</p>}
      </Line>
    </div>
  )
}
