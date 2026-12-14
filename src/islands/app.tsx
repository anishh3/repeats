import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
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
  upNext,
  weakWeekNumbers,
  weakWeekQuestions,
  weekAccuracy,
  weekQuestions,
  weekTriedCount,
  weeksIn,
  type BankQuestion,
  type QuestionRecord,
} from '../lib/modes'
import { parseSavedAssignmentHtml, parseSavedAssignmentText } from '../lib/parse-upload'
import { fromMarkdown } from '../lib/markdown'
import { highlightParts, searchCourses } from '../lib/search'

const KEY = 'repeats-progress'
const MOCK_N = 50
const MOCK_MS = 3 * 60 * 60 * 1000
const SHARE = 0.65
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F']

type IndexCourse = {
  courseId: string
  title: string
  instructor: string
  institute: string
  discipline?: string
  runs: string[]
  questionCount: number
  repeatedQuestionCount?: number
  verification?: string
  slug?: string
}
export type Boot = { screen: string; courseId?: string; slug?: string; mode?: string; week?: number; courses?: IndexCourse[] }
type CourseFile = {
  courseId: string
  title: string
  instructor: string
  institute: string
  verification: string
  questions: BankQuestion[]
}
export type Ready = { progress: ProgressFile; saved: boolean; course: CourseFile | null; courseFailed: boolean }

const ICON_PATHS = {
  back: 'M15 5l-7 7 7 7',
  close: 'M6 6l12 12M18 6L6 18',
  save: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  upload: 'M12 20V9M7 14l5-5 5 5M5 4h14',
  courses: 'M4 5.5A1.5 1.5 0 0 1 5.5 4H10l2 2h6.5A1.5 1.5 0 0 1 20 7.5v11a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5z',
  menu: 'M4 7h16M4 12h16M4 17h16',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  edit: 'M4 20l1.2-4.4L16 4.8a2 2 0 0 1 2.8 0l.4.4a2 2 0 0 1 0 2.8L8.4 18.8z',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16.5 16.5L21 21',
  daily: 'M20 11a8 8 0 0 0-14.5-4.5L4 8M4 3.5V8h4.5M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20.5V16h-4.5',
  repeated: 'M6 5v14M10 5v14M14 5v14M18 5v14M3.5 15.5l17-7',
  weak: 'M4 20h16M7 16v-5M12 16V6M17 16v-2',
  recall: 'M4 7a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM8 2.8h10a2 2 0 0 1 2 2V17',
  sprint: 'M13 2.5L5 13.5h6l-1 8 8-11h-6z',
  mock: 'M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 13V9.5M9.5 2.5h5M19 6l1.5-1.5',
  check: 'M5 12.5l4.5 4.5L19 7',
  chev: 'M9 5l7 7-7 7',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  warn: 'M12 3l9.5 17h-19zM12 10v4.5M12 17.5v.01',
  flag: 'M6 21V4h11l-2 4 2 4H6',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM14 18h2v2h-2z',
  file: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0',
  building: 'M4 20V6l8-3 8 3v14M3 20h18M10 20v-4h4v4M8 9h.01M12 9h.01M16 9h.01M8 13h.01M12 13h.01M16 13h.01',
  retry: 'M4 12a8 8 0 1 0 2.4-5.7M4 4v5h5',
  link: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8v.01',
} as const

type IconName = keyof typeof ICON_PATHS

function Icon(props: { name: IconName; small?: boolean; className?: string }) {
  const cls = `${props.small ? 'ic sm' : 'ic'}${props.className ? ` ${props.className}` : ''}`
  return (
    <svg class={cls} viewBox="0 0 24 24" aria-hidden="true">
      <path d={ICON_PATHS[props.name]} />
    </svg>
  )
}

function Logo() {
  return (
    <span class="logo">
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M4 3v14M8 3v14M12 3v14M16 3v14M2 13l16-6" />
      </svg>
    </span>
  )
}

type NavKey = 'courses' | 'backup' | 'upload' | ''

const NAV: { key: NavKey; href: string; label: string; icon: IconName }[] = [
  { key: 'courses', href: '/', label: 'Courses', icon: 'courses' },
  { key: 'backup', href: '/backup', label: 'Backup', icon: 'save' },
]
const MENU = [...NAV, { key: 'upload' as NavKey, href: '/upload', label: 'Send a saved page', icon: 'upload' as IconName }]

// The phone menu is a <details>, so the server-drawn page opens it without JavaScript.
// Here it also closes on Escape and on a tap outside it.
function SiteHeader(props: { current?: NavKey }) {
  const menu = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const close = (focus: boolean) => {
      const el = menu.current
      if (!el?.open) return
      el.open = false
      if (focus) el.querySelector('summary')?.focus()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close(true)
    }
    const onDown = (e: PointerEvent) => {
      if (menu.current && !menu.current.contains(e.target as Node)) close(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onDown)
    }
  }, [])
  const current = props.current ?? 'courses'
  return (
    <header class="bar">
      <div class="in">
        <a class="brand" href="/" aria-label="Repeats, all courses">
          <Logo />
          Repeats
          <span class="tagline wide-only">NPTEL revision</span>
        </a>
        <nav class="nav desk-only" aria-label="Site">
          {NAV.map((item) => (
            <a class="gb" href={item.href} aria-current={item.key === current ? 'page' : undefined}>
              <Icon name={item.icon} small />
              {item.label}
            </a>
          ))}
        </nav>
        <details class="menu phone-only" ref={menu}>
          <summary class="gb icon" aria-label="Menu">
            <Icon name="menu" className="ic-menu" />
            <Icon name="close" className="ic-close" />
          </summary>
          <nav class="menu-panel" aria-label="Site">
            {MENU.map((item) => (
              <a href={item.href} aria-current={item.key === current ? 'page' : undefined}>
                <Icon name={item.icon} />
                {item.label}
              </a>
            ))}
          </nav>
        </details>
      </div>
    </header>
  )
}

function FocusHeader(props: { closeHref: string; closeLabel: string; title: string; sub?: string; children?: preact.ComponentChildren; links?: boolean }) {
  return (
    <header class="bar focus">
      <div class="in">
        <a class="gb icon" href={props.closeHref} aria-label={props.closeLabel}>
          <Icon name="close" />
        </a>
        <span class="ttl">
          <span>{props.title}</span>
          {props.sub && <small>{props.sub}</small>}
        </span>
        {props.children}
        {props.links !== false && (
          <nav class="nav desk-only" aria-label="Site">
            <a class="gb" href="/">Courses</a>
            <a class="gb" href="/backup">Backup</a>
          </nav>
        )}
      </div>
    </header>
  )
}

function Footer() {
  return (
    <footer class="foot">
      <div class="in">
        <div class="row">
          <a class="brand" href="/">
            <Logo />
            Repeats
          </a>
          <nav aria-label="Footer">
            <a href="/">Courses</a>
            <a href="/backup">Backup</a>
            <a href="/upload">Send a saved assignment page</a>
          </nav>
        </div>
        <p>Questions are NPTEL's, shared under CC BY-NC-SA 4.0. Repeats asks; it does not teach. Free, no sign-in, no ads.</p>
      </div>
    </footer>
  )
}

function Crumb(props: { href: string; label: string }) {
  return (
    <nav class="crumbs" aria-label="Breadcrumb">
      <a href={props.href}>
        <Icon name="back" small />
        {props.label}
      </a>
    </nav>
  )
}

let progressSaved = true

function SaveNotice() {
  if (progressSaved) return null
  return (
    <div class="banner bad" role="status" data-unsaved>
      <Icon name="warn" />
      <span>
        This browser did not let Repeats read or save your progress, so answers from this visit are not kept. Private browsing windows often block it.
      </span>
    </div>
  )
}

function Loading(props: { label: string; lines?: number }) {
  return (
    <div class="loading" aria-busy="true">
      <span class="msg" role="status">
        <span class="spin" aria-hidden="true" />
        {props.label}
      </span>
      {Array.from({ length: props.lines ?? 3 }, (_, i) => (
        <span class="skel" style={`height:${i === 0 ? 120 : 64}px`} aria-hidden="true" />
      ))}
    </div>
  )
}

function Failed(props: { title: string; body: string; onRetry?: () => void; backHref: string; backLabel: string }) {
  return (
    <div class="empty-s err-s" role="alert">
      <span class="em-ic"><Icon name="warn" /></span>
      <b>{props.title}</b>
      <p>{props.body}</p>
      <div class="acts">
        {props.onRetry && (
          <button class="btn btn-p" type="button" data-action="retry" onClick={props.onRetry}>
            <Icon name="retry" small />
            Try again
          </button>
        )}
        <a class={props.onRetry ? 'btn btn-s' : 'btn btn-p'} href={props.backHref}>{props.backLabel}</a>
      </div>
    </div>
  )
}

function BottomSheet(props: { label: string; onClose: () => void; children: preact.ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const opener = document.activeElement as HTMLElement | null
    if (!dialog.open) dialog.showModal()
    const first = dialog.querySelector<HTMLElement>('input, button, [href], select, textarea')
    first?.focus()
    return () => {
      if (dialog.open) dialog.close()
      opener?.focus()
    }
  }, [])
  return (
    <dialog
      ref={ref}
      class="sheet-dialog"
      aria-label={props.label}
      onCancel={(e) => {
        e.preventDefault()
        props.onClose()
      }}
      onClick={(e) => {
        const dialog = ref.current
        if (!dialog || (e.clientX === 0 && e.clientY === 0)) return
        const rect = dialog.getBoundingClientRect()
        if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) {
          props.onClose()
        }
      }}
    >
      <span class="grab" />
      {props.children}
    </dialog>
  )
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

const courseLoads = new Map<string, Promise<CourseFile>>()

// One request per course file per page, shared by the first render and the screen that shows it.
function fetchCourse(courseId: string): Promise<CourseFile> {
  let load = courseLoads.get(courseId)
  if (!load) {
    load = fetch(`/data/${courseId}.json`).then((r) => {
      if (!r.ok) throw new Error('missing')
      return r.json() as Promise<CourseFile>
    })
    load.catch(() => courseLoads.delete(courseId))
    courseLoads.set(courseId, load)
  }
  return load
}

/**
 * Read progress and the page's course file before the first render, so the server-drawn page stays
 * on screen until the real one can replace it whole. A slow course file stops holding the page after
 * a second and a half; the screen then shows its own loading state.
 */
export async function prepare(boot: Boot): Promise<Ready> {
  let course: CourseFile | null = null
  let courseFailed = false
  const courseLoad = boot.courseId
    ? Promise.race([
        fetchCourse(boot.courseId).then(
          (file) => {
            course = file
          },
          () => {
            courseFailed = true
          },
        ),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ])
    : Promise.resolve()
  let progress: ProgressFile
  let saved = true
  try {
    progress = await loadProgress()
  } catch {
    progress = emptyProgress(new Date().toISOString())
    saved = false
  }
  await courseLoad
  return { progress, saved, course, courseFailed }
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

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || !el.tagName) return false
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)
}

function isControl(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  return Boolean(el?.closest?.('button:not([disabled]), a[href], summary, input, textarea, select'))
}

function RepeatBadge(props: { n: number }) {
  const shown = Math.min(props.n, 5)
  const w = shown >= 5 ? 22 : shown * 5 + 1
  const parts: string[] = []
  for (let k = 0; k < shown; k++) {
    parts.push(k === 4 ? 'M1 12L21 3' : `M${3 + k * 5} 2v11`)
  }
  return (
    <span class={props.n >= 3 ? 'rep hot' : 'rep'} data-tally={props.n} title={`Asked in ${props.n} ${props.n === 1 ? 'run' : 'runs'}`}>
      <svg viewBox={`0 0 ${w} 15`} style={`width:${w}px`} aria-hidden="true">
        <path d={parts.join('')} />
      </svg>
      Asked in {props.n} {props.n === 1 ? 'run' : 'runs'}
    </span>
  )
}

function weekBandClass(accuracy: number): string {
  if (accuracy < 0.6) return 'b0'
  if (accuracy < 0.75) return 'b1'
  if (accuracy < 0.9) return 'b2'
  return 'b3'
}

export function App(props: { boot: Boot; ready: Ready }) {
  const [progress, setProgress] = useState<ProgressFile>(props.ready.progress)
  progressSaved = props.ready.saved
  const update = (next: ProgressFile) => {
    setProgress({ ...next, courses: { ...next.courses } })
    // A progress file that could not be read is never written back over the stored one.
    return props.ready.saved ? saveProgress(next) : Promise.resolve()
  }
  const screen = props.boot.screen
  if (screen === 'search') return <Search boot={props.boot} progress={progress} />
  if (screen === 'course') return <CourseHome boot={props.boot} ready={props.ready} progress={progress} update={update} />
  if (screen === 'practice') return <Practice boot={props.boot} ready={props.ready} progress={progress} update={update} />
  if (screen === 'mock') return <Mock boot={props.boot} ready={props.ready} progress={progress} update={update} />
  if (screen === 'result') return <Result boot={props.boot} ready={props.ready} progress={progress} />
  if (screen === 'backup') return <Backup progress={progress} update={update} />
  if (screen === 'upload') return <Upload />
  return <Missing />
}

function Missing() {
  return (
    <>
      <SiteHeader current="" />
      <main id="main" class="pg narrow enter">
        <div class="empty-s">
          <span class="em-ic"><Icon name="search" /></span>
          <h1>That page is not on Repeats.</h1>
          <p>Check the address, or go back to the course list.</p>
          <div class="acts">
            <a class="btn btn-p" href="/">All courses</a>
          </div>
        </div>
      </main>
      <Footer />
    </>
  )
}

function Hl(props: { text: string; q: string }) {
  return <>{highlightParts(props.text, props.q).map((part) => (part.hit ? <mark>{part.text}</mark> : part.text))}</>
}

function CourseCard(props: { course: IndexCourse; q: string }) {
  const { course, q } = props
  return (
    <li>
      <a class="cc" href={`/c/${course.slug}`} data-course={course.slug}>
        <span class="cc-top">
          <span class="cc-disc">{course.discipline || 'NPTEL course'}</span>
          <span class="chip p qn">
            <Icon name="repeated" />
            {course.questionCount} questions
          </span>
        </span>
        <span class="cc-body">
          <b class="cc-t"><Hl text={course.title} q={q} /></b>
          <span class="cc-p"><Hl text={course.instructor} q={q} /></span>
          <span class="cc-i"><Hl text={course.institute} q={q} /></span>
        </span>
        <span class="cc-codes">
          <span><span class="k">Code</span><Hl text={course.runs.join(', ')} q={q} /></span>
          <span><span class="k">ID</span><Hl text={course.courseId} q={q} /></span>
          <Icon name="arrow" small className="cc-go" />
        </span>
      </a>
    </li>
  )
}

function Search(props: { boot: Boot; progress: ProgressFile }) {
  const [courses, setCourses] = useState<IndexCourse[] | null>(props.boot.courses || null)
  const [loadError, setLoadError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState(() => new URLSearchParams(location.search).get('q') || '')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (courses) return
    fetch('/data/index.json')
      .then((r) => {
        if (!r.ok) throw new Error('missing')
        return r.json()
      })
      .then((data) => {
        const slugs = slugsFor(data.courses)
        setCourses(data.courses.map((c: IndexCourse) => ({ ...c, slug: slugs.get(c.courseId) || '' })))
      })
      .catch(() => setLoadError(true))
  }, [attempt])
  // The query lives in the address, so Back from a course returns to the same results.
  useEffect(() => {
    const url = new URL(location.href)
    if (query.trim()) url.searchParams.set('q', query)
    else url.searchParams.delete('q')
    if (url.href !== location.href) history.replaceState(history.state, '', url)
  }, [query])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return
      e.preventDefault()
      input.current?.focus()
      input.current?.select()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  const q = query.trim()
  const matched = courses ? searchCourses(courses, q) : []
  const opened = new Set((courses || []).filter((course) => props.progress.courses[course.courseId]?.openedAt).map((course) => course.courseId))
  const yours = matched.filter((course) => opened.has(course.courseId))
  const rest = matched.filter((course) => !opened.has(course.courseId))
  const total = courses?.length ?? 0
  const questions = (courses || []).reduce((sum, course) => sum + course.questionCount, 0)
  const example = courses?.[0]
  const clear = () => {
    setQuery('')
    input.current?.focus()
  }
  const status = courses === null
    ? 'Loading courses'
    : q
      ? `${matched.length} of ${total} ${total === 1 ? 'course' : 'courses'} match`
      : `${rest.length} ${rest.length === 1 ? 'course' : 'courses'}`
  return (
    <>
      <SiteHeader current="courses" />
      <main id="main" class="pg home" data-ready="search">
        <SaveNotice />
        <section class="hero">
          <p class="eyebrow"><i aria-hidden="true" />Free · No sign-in · Works offline</p>
          <h1>Revise the questions NPTEL asks again.</h1>
          <p class="lede">
            Practise questions from past NPTEL weekly assignments and check each answer against NPTEL's accepted answer. The questions asked most often come first.
          </p>
          <form
            class={query ? 'srch has-q' : 'srch'}
            role="search"
            onSubmit={(e) => {
              e.preventDefault()
              if (q && matched.length === 1) location.href = `/c/${matched[0].slug}`
            }}
          >
            <Icon name="search" className="lead" />
            <input
              ref={input}
              id="q"
              name="q"
              type="search"
              autocomplete="off"
              spellcheck={false}
              enterkeyhint="search"
              aria-label="Search courses by name, professor or course code"
              aria-controls="course-list"
              placeholder="Search course, professor or code"
              value={query}
              onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
              onKeyDown={(e) => {
                if (e.key !== 'Escape') return
                if (query) {
                  e.preventDefault()
                  setQuery('')
                } else {
                  input.current?.blur()
                }
              }}
            />
            <span class="tail">
              {query ? (
                <button class="clr" type="button" data-action="clear-search" aria-label="Clear search" onClick={clear}>
                  <Icon name="close" small />
                  <span class="desk-only">Clear</span>
                </button>
              ) : (
                <kbd class="desk-only" aria-hidden="true">/</kbd>
              )}
            </span>
          </form>
          <ul class="facts">
            <li><b>{total}</b> courses</li>
            <li><b>{questions}</b> questions with accepted answers</li>
            <li>Most repeated first</li>
          </ul>
        </section>

        {yours.length > 0 && (
          <section class="enter" aria-labelledby="mine-h">
            <div class="hd">
              <h2 id="mine-h">Continue revising</h2>
            </div>
            <ul class="mine">
              {yours.map((course) => {
                const record = props.progress.courses[course.courseId]
                const due = record
                  ? Object.values(record.questions).filter((item) => item.fsrs && new Date(item.fsrs.due).getTime() <= Date.now()).length
                  : 0
                const tried = record ? Object.values(record.questions).filter((item) => item.attempts.length > 0).length : 0
                const days = record?.examDate ? daysUntil(record.examDate) : null
                return (
                  <li>
                    <a class="yc" href={`/c/${course.slug}`} data-course={course.slug}>
                      <span class="t">
                        <b><Hl text={course.title} q={q} /></b>
                        <span class="chips">
                          {due > 0 ? <span class="chip p">{due} due</span> : <span class="chip">Nothing due</span>}
                          {days !== null && (
                            <span class="chip">
                              {days > 0 ? `Exam in ${days} ${days === 1 ? 'day' : 'days'}` : days === 0 ? 'Exam today' : `Exam on ${formatDay(record!.examDate!)}`}
                            </span>
                          )}
                          {tried > 0 && <span class="chip">{tried} of {course.questionCount} tried</span>}
                        </span>
                      </span>
                      <Icon name="arrow" className="go" />
                    </a>
                  </li>
                )
              })}
            </ul>
          </section>
        )}

        <section aria-labelledby="all-h">
          <div class="hd">
            <h2 id="all-h">{q ? 'Matching courses' : 'All courses'}</h2>
            <span class="aside" aria-live="polite">{status}</span>
          </div>
          {loadError && (
            <Failed
              title="The course list could not be loaded"
              body="Check your connection and try again. Courses you opened before still work offline."
              onRetry={() => {
                setLoadError(false)
                setAttempt(attempt + 1)
              }}
              backHref="/backup"
              backLabel="Backup"
            />
          )}
          {courses === null && !loadError && (
            <ul class="cgrid" aria-hidden="true">
              {[0, 1, 2, 3, 4, 5].map(() => (
                <li><span class="skel" style="height:150px;width:100%" /></li>
              ))}
            </ul>
          )}
          {courses !== null && matched.length === 0 && (
            <div class="empty-s" data-empty>
              <span class="em-ic"><Icon name="search" /></span>
              <b>No course matches “{q}”</b>
              <p>
                Check the spelling, or search by a professor's surname
                {example ? <>, an NPTEL course ID such as <span class="code">{example.courseId}</span> or a run code such as <span class="code">{example.runs[0]}</span></> : null}.
              </p>
              <div class="acts">
                <button class="btn btn-s" type="button" data-action="clear-search" onClick={clear}>
                  <Icon name="close" small />
                  Clear search
                </button>
                <a class="btn btn-g" href={`/upload?q=${encodeURIComponent(q)}`}>
                  <Icon name="upload" small />
                  Send a saved page
                </a>
              </div>
              <p class="s13">Saved an assignment page from NPTEL after its due date? Send it, and the course can be added after review.</p>
            </div>
          )}
          {rest.length > 0 && (
            <ul class="cgrid" id="course-list">
              {rest.map((course) => <CourseCard course={course} q={q} />)}
            </ul>
          )}
          {courses !== null && matched.length > 0 && rest.length === 0 && (
            <p class="s14 mu">Every match is under Continue revising.</p>
          )}
        </section>
      </main>
      <Footer />
    </>
  )
}

function useCourse(courseId: string, ready: Ready) {
  const [course, setCourse] = useState<CourseFile | null>(ready.course?.courseId === courseId ? ready.course : null)
  const [failed, setFailed] = useState(ready.courseFailed)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (course || (failed && attempt === 0)) return
    let live = true
    fetchCourse(courseId).then(
      (file) => {
        if (!live) return
        setCourse(file)
        setFailed(false)
      },
      () => {
        if (live) setFailed(true)
      },
    )
    return () => {
      live = false
    }
  }, [courseId, attempt])
  return {
    course,
    failed,
    retry: () => {
      setFailed(false)
      setAttempt((n) => n + 1)
    },
  }
}

function runCodes(course: CourseFile): string[] {
  const codes = new Set<string>()
  for (const question of course.questions) for (const run of question.runs) codes.add(run.run)
  return [...codes].sort()
}

function CourseHome(props: { boot: Boot; ready: Ready; progress: ProgressFile; update: (p: ProgressFile) => void }) {
  const { course, failed, retry } = useCourse(props.boot.courseId || '', props.ready)
  const [sheet, setSheet] = useState<'exam' | 'marks' | null>(null)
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
      <>
        <SiteHeader />
        <main id="main" class="pg narrow" data-ready="course-missing">
          <Crumb href="/" label="All courses" />
          <Failed
            title="This course is not saved on this device yet"
            body="Open it once while you are online and it stays available offline after that."
            onRetry={retry}
            backHref="/"
            backLabel="All courses"
          />
        </main>
        <Footer />
      </>
    )
  }
  if (!course) {
    return (
      <>
        <SiteHeader />
        <main id="main" class="pg">
          <Crumb href="/" label="All courses" />
          <Loading label="Loading the course" />
        </main>
        <Footer />
      </>
    )
  }
  const row = props.progress.courses[course.courseId]
  const records = row?.questions || {}
  const weeks = weeksIn(course.questions)
  const due = dueQuestions(course.questions, records, new Date()).length
  const weak = weakWeekNumbers(course.questions, records, weeks)
  const sprint = sprintQueue(course.questions, records).length
  const slug = props.boot.slug
  const nx = upNext(course.questions, records, new Date())
  const examDays = row?.examDate ? daysUntil(row.examDate) : null
  const codes = runCodes(course)

  return (
    <>
      <SiteHeader />
      <main id="main" class="pg" data-ready="course">
        <SaveNotice />
        <section class="phead">
          <Crumb href="/" label="All courses" />
          <h1>{course.title}</h1>
          <div class="meta">
            <span><Icon name="user" small />{course.instructor}</span>
            <span><Icon name="building" small />{course.institute}</span>
            <span class="code">{codes.join(', ')} · ID {course.courseId}</span>
          </div>
        </section>

        <section class="top" aria-label="Up next">
          <div class="nx">
            <span class="k">Up next</span>
            <h2>{nx.heading}</h2>
            <p>{nx.body}</p>
            <a class="btn btn-p" href={`/c/${slug}/practice?mode=${nx.mode}`}>
              {nx.button}
              <Icon name="arrow" small />
            </a>
          </div>

          {row?.examDate ? (
            <div class="st">
              <span class="lb">Exam</span>
              <span class="v">
                {examDays === 0 ? 'Today' : examDays! < 0 ? 'Passed' : `${examDays} ${examDays === 1 ? 'day' : 'days'}`}
              </span>
              <span class="k">until the exam on {formatDay(row.examDate)}</span>
              <button class="ed" type="button" aria-label="Change exam date" onClick={() => setSheet('exam')}>
                <Icon name="edit" small />
              </button>
            </div>
          ) : (
            <div class="st empty">
              <span class="lb">Exam</span>
              <span class="v">When is your exam?</span>
              <span class="k">Daily review finishes 2 days before it.</span>
              <button class="btn btn-s sm set" type="button" onClick={() => setSheet('exam')}>
                Set date
              </button>
            </div>
          )}

          {row?.assignmentMarks != null ? (
            <div class="st">
              <span class="lb">Assignments</span>
              <span class="v">
                {row.assignmentMarks} <small>of 25</small>
              </span>
              <span class="k">weekly assignment marks</span>
              <button class="ed" type="button" aria-label="Change assignment marks" onClick={() => setSheet('marks')}>
                <Icon name="edit" small />
              </button>
            </div>
          ) : (
            <div class="st empty">
              <span class="lb">Assignments</span>
              <span class="v">Assignment marks?</span>
              <span class="k">The mock adds them to its score.</span>
              <button class="btn btn-s sm set" type="button" onClick={() => setSheet('marks')}>
                Add marks
              </button>
            </div>
          )}
        </section>

        <section aria-labelledby="modes-h">
          <div class="hd">
            <h2 id="modes-h">Practise</h2>
            <span class="aside">{course.questions.length} questions</span>
          </div>
          <div class="modes">
            <a class="md" href={`/c/${slug}/practice?mode=daily`} data-mode="daily">
              <span class="mi"><Icon name="daily" /></span>
              <b>Daily review</b>
              <span class="d">Questions you missed, back at growing gaps.</span>
              {due > 0 ? <span class="chip p">{due} due</span> : <span class="chip">Nothing due</span>}
            </a>

            <a class="md" href={`/c/${slug}/practice?mode=repeated`} data-mode="repeated">
              <span class="mi"><Icon name="repeated" /></span>
              <b>Most repeated</b>
              <span class="d">Asked in the most runs, those first.</span>
              <span class="chip">{course.questions.length} questions</span>
            </a>

            <a class="md" href={`/c/${slug}/practice?mode=weak`} data-mode="weak">
              <span class="mi"><Icon name="weak" /></span>
              <b>Weak weeks</b>
              <span class="d">Only what you missed in weeks under 60%.</span>
              {weak.length > 0 ? <span class="chip r">Week {weak.join(', ')}</span> : <span class="chip">None yet</span>}
            </a>

            <a class="md" href={`/c/${slug}/practice?mode=recall`} data-mode="recall">
              <span class="mi"><Icon name="recall" /></span>
              <b>Quick recall</b>
              <span class="d">See a question, recall the answer, check.</span>
              <span class="chip">{course.questions.length} cards</span>
            </a>

            <a class="md" href={`/c/${slug}/practice?mode=sprint`} data-mode="sprint">
              <span class="mi"><Icon name="sprint" /></span>
              <b>Exam-eve sprint</b>
              <span class="d">Top repeats plus each one you missed twice.</span>
              {sprint > 0 ? <span class="chip">{sprint} questions</span> : <span class="chip">Nothing yet</span>}
            </a>

            <a class="md" href={`/c/${slug}/mock`} data-mode="mock">
              <span class="mi"><Icon name="mock" /></span>
              <b>Mock exam</b>
              <span class="d">Timed like the exam, scored at the end.</span>
              <span class="chip">3 hours</span>
            </a>
          </div>
        </section>

        <section aria-labelledby="weeks-h">
          <div class="hd">
            <h2 id="weeks-h">Weeks</h2>
            <span class="aside">Pick a week to practise it</span>
          </div>
          <ul class="weeks">
            {weeks.map((week) => {
              const accuracy = weekAccuracy(course.questions, records, week)
              const total = weekQuestions(course.questions, week).length
              const tried = weekTriedCount(course.questions, records, week)
              const pct = accuracy === null ? null : Math.round(accuracy * 100)
              return (
                <li>
                  <a
                    class={accuracy === null ? 'wk none' : 'wk'}
                    href={`/c/${slug}/w/${week}`}
                    data-mode="week"
                    data-week={week}
                    aria-label={
                      pct === null
                        ? `Week ${week}, not tried, ${total} questions`
                        : `Week ${week}, ${pct}% right, ${tried} of ${total} tried`
                    }
                  >
                    <span class="l">Week {week}</span>
                    <span class="p">{pct === null ? '–' : `${pct}%`}</span>
                    {pct !== null ? (
                      <>
                        <span class="n">{tried} of {total} tried</span>
                        <span class="bb">
                          <i class={weekBandClass(accuracy!)} style={`width:${Math.max(8, pct)}%`} />
                        </span>
                      </>
                    ) : (
                      <span class="n">{total} questions</span>
                    )}
                  </a>
                </li>
              )
            })}
          </ul>
          <p class="note">
            <span><i class="dash" />Not tried yet</span>
            <span><i class="b0" />Under 60%, practised in Weak weeks</span>
          </p>
        </section>
        <p class="license">
          {course.verification === 'hand-checked' ? 'Accepted answers were also checked by a person.' : 'Accepted answers were read from NPTEL’s assignment pages.'}{' '}
          Questions are NPTEL's, shared under CC BY-NC-SA 4.0.
        </p>
      </main>
      <Footer />

      {sheet === 'exam' && (
        <BottomSheet label="Exam date" onClose={() => setSheet(null)}>
          <h2>When is your exam?</h2>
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
              setSheet(null)
            }}
          >
            <div class="fld">
              <label for="exam-date">Exam date</label>
              <input id="exam-date" name="exam-date" type="date" required defaultValue={row?.examDate || ''} />
            </div>
            <p class="s14 mu" style="margin:12px 0 16px">Daily review brings its last pass forward to 2 days before this date.</p>
            <div class="row2">
              <button class="btn btn-s" type="button" onClick={() => setSheet(null)}>Cancel</button>
              <button class="btn btn-p" type="submit">Save date</button>
            </div>
          </form>
        </BottomSheet>
      )}

      {sheet === 'marks' && (
        <BottomSheet label="Assignment marks" onClose={() => setSheet(null)}>
          <h2>Your weekly assignment marks</h2>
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
              setSheet(null)
            }}
          >
            <div class="fld">
              <label for="marks">Marks out of 25</label>
              <input id="marks" name="marks" type="number" min="0" max="25" step="0.5" required defaultValue={row?.assignmentMarks ?? ''} />
            </div>
            <p class="s14 mu" style="margin:12px 0 16px">NPTEL shows this on your course page. The mock exam adds it to your predicted score.</p>
            <div class="row2">
              <button class="btn btn-s" type="button" onClick={() => setSheet(null)}>Cancel</button>
              <button class="btn btn-p" type="submit">Save marks</button>
            </div>
          </form>
        </BottomSheet>
      )}
    </>
  )
}

function modeFrom(boot: Boot): { mode: string; week?: number } {
  if (boot.mode) return { mode: boot.mode, week: boot.week }
  const params = new URLSearchParams(location.search)
  return { mode: params.get('mode') || 'repeated', week: Number(params.get('week') || 0) || undefined }
}

function Practice(props: { boot: Boot; ready: Ready; progress: ProgressFile; update: (p: ProgressFile) => void | Promise<void> }) {
  const { course, failed, retry } = useCourse(props.boot.courseId || '', props.ready)
  const { mode, week } = modeFrom(props.boot)
  const [index, setIndex] = useState(0)
  const [picked, setPicked] = useState<string[]>([])
  const [checked, setChecked] = useState(false)
  const [show, setShow] = useState(false)
  const [seed] = useState(() => hashSeed(`${props.boot.courseId}:${mode}:${week}:${Date.now()}`))
  const [queue, setQueue] = useState<BankQuestion[] | null>(null)
  const [results, setResults] = useState<Record<string, boolean>>({})
  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  const nextButton = useRef<HTMLButtonElement>(null)
  const article = useRef<HTMLElement>(null)
  const firstQuestion = useRef(true)
  useEffect(() => {
    if (!course || queue) return
    // Taken once. Rebuilding after an answer drops that question and shows the next one as already checked.
    const row = props.progress.courses[course.courseId]
    const missedIds = ((row?.lastMock as { missedIds?: string[] } | null)?.missedIds) || []
    setQueue(orderQueue(queueFor(course, row?.questions || {}, mode, week, missedIds), mode, seed))
  }, [course])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return
      if (document.querySelector('dialog[open]')) return
      keys.current(e)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  // A new question starts at its top, with focus on it for screen readers and the keyboard.
  useEffect(() => {
    if (!queue) return
    if (firstQuestion.current) {
      firstQuestion.current = false
      return
    }
    window.scrollTo({ top: 0 })
    article.current?.focus({ preventScroll: true })
  }, [index, queue])
  useEffect(() => {
    if (checked) nextButton.current?.focus({ preventScroll: true })
  }, [checked])
  const title = modeTitle(mode, week)
  const courseHref = `/c/${props.boot.slug}`
  const closeBar = (sub?: string) => <FocusHeader closeHref={courseHref} closeLabel="Back to the course" title={title} sub={sub} />
  if (failed) {
    return (
      <>
        {closeBar()}
        <main id="main" class="pg narrow">
          <Failed
            title="The questions could not be loaded"
            body="Check your connection and try again. Courses you opened before still work offline."
            onRetry={retry}
            backHref={courseHref}
            backLabel="Back to the course"
          />
        </main>
      </>
    )
  }
  if (!course || !queue) {
    return (
      <>
        {closeBar()}
        <main id="main" class="pg narrow study">
          <Loading label="Loading questions" />
        </main>
      </>
    )
  }
  const records = props.progress.courses[course.courseId]?.questions || {}
  if (queue.length === 0) {
    keys.current = () => {}
    return (
      <>
        {closeBar()}
        <main id="main" class="pg narrow" data-ready="practice" data-mode={mode}>
          <div class="empty-s enter">
            <span class="em-ic"><Icon name="check" /></span>
            <b>{title}</b>
            <p data-empty-queue>{emptyCopy(mode)}</p>
            <div class="acts">
              <a class="btn btn-p" href={courseHref}>Back to the course</a>
            </div>
          </div>
        </main>
      </>
    )
  }
  if (index >= queue.length) {
    keys.current = () => {}
    const right = queue.filter((q) => results[q.id]).length
    return (
      <>
        {closeBar()}
        <main id="main" class="pg narrow study" data-ready="practice" data-summary>
          <section class="score enter">
            <span class="k">{title}, this time</span>
            <div class="big">
              <b>{right}</b>
              <span>of {queue.length} right</span>
            </div>
            <span class="meter" aria-hidden="true"><i style={`width:${Math.round((right / queue.length) * 100)}%`} /></span>
            <p class="s14 tx2">
              {right < queue.length ? 'The ones you missed come back in daily review.' : 'Every one right. They come back later at longer gaps.'}
            </p>
          </section>
        </main>
        <div class="dock">
          <div class="in">
            <div class="row2">
              <button
                class="btn btn-s"
                type="button"
                onClick={() => {
                  setIndex(0)
                  setPicked([])
                  setChecked(false)
                  setShow(false)
                  setResults({})
                }}
              >
                Practise again
              </button>
              <a class="btn btn-p" href={courseHref}>Back to the course</a>
            </div>
          </div>
        </div>
      </>
    )
  }
  const question = queue[index]
  const options = shuffle(question.options, seed + index)
  const correct = checked && isCorrect(question, picked)
  const acceptedText = acceptedLabel(question)
  const want = new Set(question.accepted as string[])
  const pct = Math.round(((index + (checked || show ? 1 : 0)) / queue.length) * 100)
  const last = index === queue.length - 1
  const nextLabel = last ? 'See how you did' : 'Next question'
  const run = question.runs[0]
  const goNext = () => {
    setIndex(index + 1)
    setPicked([])
    setChecked(false)
  }
  const choose = (optionId: string) => {
    if (checked) return
    const on = picked.includes(optionId)
    if (question.type === 'multiple') {
      setPicked(on ? picked.filter((id) => id !== optionId) : [...picked, optionId])
    } else {
      setPicked([optionId])
      grade(true, [optionId])
    }
  }
  keys.current = (e) => {
    const enter = e.key === 'Enter'
    if (mode === 'recall') {
      if (!show && (enter || e.key === ' ') && !isControl(e.target)) {
        e.preventDefault()
        setShow(true)
      }
      return
    }
    if (!checked) {
      const k = e.key.toLowerCase()
      const at = /^[1-9]$/.test(k) ? Number(k) - 1 : /^[a-f]$/.test(k) ? k.charCodeAt(0) - 97 : -1
      if (at >= 0 && at < options.length) {
        e.preventDefault()
        choose(options[at].id)
      } else if (enter && question.type !== 'single' && picked.length > 0 && !isControl(e.target)) {
        e.preventDefault()
        grade(true, picked)
      }
      return
    }
    if ((enter && !isControl(e.target)) || e.key === 'ArrowRight') {
      e.preventDefault()
      goNext()
    }
  }

  return (
    <>
      {closeBar(`${index + 1} of ${queue.length}`)}
      <div class="prog" role="progressbar" aria-label="Progress through this set" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <i style={`width:${pct}%`} />
      </div>
      <main id="main" class="pg narrow study" data-ready="practice" data-mode={mode}>
        <article class="qcard enter" key={question.id} ref={article} tabIndex={-1} aria-label={`Question ${index + 1} of ${queue.length}`}>
          <div class="qmeta">
            {run && <span class="chip">Week {run.week}</span>}
            {run && <span class="code">{run.run} · Q{run.number}</span>}
            <RepeatBadge n={runCount(question)} />
          </div>
          {mode === 'repeated' && repeatedAtLeast(course.questions, 3).length === 0 && (
            <p class="s13 mu" data-repeated-empty>
              No question in this course has been asked in 3 or more runs yet. These are in repeat order, one run each.
            </p>
          )}
          <p class="stem" dangerouslySetInnerHTML={{ __html: rich(question.stem) }} />
          {question.images.map((src) => (
            <img class="figure" src={`/${src}`} alt="Figure from the NPTEL assignment" />
          ))}
          {mode !== 'recall' && (
            <div class="opts" role="group" aria-label="Options">
              {options.map((option, i) => {
                const on = picked.includes(option.id)
                const isRightOpt = checked && want.has(option.id)
                const isWrongPick = checked && !want.has(option.id) && on
                const cls = isRightOpt ? 'opt ok' : isWrongPick ? 'opt no' : on ? 'opt on' : checked ? 'opt dim' : 'opt'
                return (
                  <button
                    class={cls}
                    type="button"
                    data-option={option.id}
                    disabled={checked}
                    aria-pressed={question.type === 'multiple' ? on : undefined}
                    onClick={() => choose(option.id)}
                  >
                    <span class="dot" aria-hidden="true">
                      {isRightOpt ? <Icon name="check" /> : isWrongPick ? <Icon name="close" /> : LETTERS[i]}
                    </span>
                    <span class="txt" dangerouslySetInnerHTML={{ __html: rich(option.text) }} />
                    {isRightOpt && <span class="tag">Accepted answer</span>}
                    {isWrongPick && <span class="tag">Your answer</span>}
                  </button>
                )
              })}
            </div>
          )}
          {mode !== 'recall' && question.type !== 'single' && !checked && (
            <button class="btn btn-p wide" type="button" disabled={picked.length === 0} onClick={() => grade(true, picked)}>
              Check
            </button>
          )}
          {mode === 'recall' && show && (
            <div class="recall">
              <span class="k">Accepted answer</span>
              <b data-accepted>{acceptedText}</b>
            </div>
          )}
          {(checked || (mode === 'recall' && show)) && (
            <div class="after">
              {question.solution && (
                <details class="solution">
                  <summary>NPTEL's solution</summary>
                  <p style="margin-top:8px" dangerouslySetInnerHTML={{ __html: rich(question.solution) }} />
                </details>
              )}
              <div class="lks">
                <a class="lk-btn" href={question.sourceUrl} target="_blank" rel="noopener">
                  <Icon name="link" small />
                  Source PDF
                </a>
                <Mistake courseId={course.courseId} question={question} />
              </div>
              {question.runs.length > 1 && (
                <p class="s13 mu">Also asked in {question.runs.slice(1).map((r) => r.run).join(', ')}.</p>
              )}
              <p class="credit-line">{question.credit}</p>
            </div>
          )}
          {!checked && !(mode === 'recall' && show) && (
            <p class="keys wide-only" aria-hidden="true">
              {mode === 'recall' ? (
                <span><kbd>Enter</kbd> show the answer</span>
              ) : (
                <>
                  <span><kbd>A</kbd>–<kbd>{LETTERS[options.length - 1]}</kbd> pick an option</span>
                  {question.type !== 'single' && <span><kbd>Enter</kbd> check</span>}
                </>
              )}
            </p>
          )}
        </article>
      </main>

      {mode === 'recall' && !show && (
        <div class="dock">
          <div class="in">
            <button class="btn btn-p wide" type="button" onClick={() => setShow(true)}>
              Show answer
            </button>
          </div>
        </div>
      )}
      {mode === 'recall' && show && (
        <div class="dock">
          <div class="in">
            <div class="row2">
              <button class="btn btn-s" type="button" onClick={() => grade(false, [])}>
                I didn't know it
              </button>
              <button class="btn btn-p" type="button" onClick={() => grade(true, question.accepted as string[])}>
                I knew it
              </button>
            </div>
          </div>
        </div>
      )}
      {mode !== 'recall' && checked && (
        <div class="dock">
          <div class="in">
            <div class={correct ? 'res ok' : 'res no'} role="status">
              <span class="bdg">
                <Icon name={correct ? 'check' : 'close'} />
              </span>
              <span class="rt">
                <span class="rh">{correct ? 'Right' : 'Not this one'}</span>
                <span class="ans" data-accepted>
                  Accepted answer: <b>{acceptedText}</b>
                  {mode === 'daily' && records[question.id]?.fsrs && (
                    <>
                      {' '}
                      <span class="mu">Next review on {formatDay(localDay(records[question.id]!.fsrs!.due))}.</span>
                    </>
                  )}
                </span>
              </span>
            </div>
            <button class="btn btn-p wide" type="button" data-action="next" ref={nextButton} onClick={goNext}>
              {nextLabel}
              <kbd class="wide-only" aria-hidden="true">Enter</kbd>
            </button>
          </div>
        </div>
      )}
    </>
  )

  function grade(knew: boolean, choice: string[]) {
    const ok = mode === 'recall' ? knew : isCorrect(question, choice)
    const now = new Date()
    const next = props.progress
    const item = ensure(next, course!.courseId)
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
  if (mode === 'missed') return 'Questions you got wrong'
  return 'Most repeated'
}

function emptyCopy(mode: string): string {
  if (mode === 'repeated') return 'No question in this course has been asked in 3 or more runs yet.'
  if (mode === 'daily') return 'Nothing is due. Questions you miss in practice come back here on their day.'
  if (mode === 'weak') return 'No weak weeks yet. Practise a week first; any week under 60% shows up here.'
  if (mode === 'sprint') return 'Nothing to sprint yet. Miss a question twice, or wait until a question has been asked in 3 runs.'
  return 'Nothing in this set yet.'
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

function Mistake(props: { courseId: string; question: BankQuestion }) {
  const [open, setOpen] = useState(false)
  const [sent, setSent] = useState('')
  const [sending, setSending] = useState(false)
  if (!open) {
    return (
      <button class="lk-btn" type="button" onClick={() => setOpen(true)}>
        <Icon name="flag" small />
        Report a mistake
      </button>
    )
  }
  return (
    <form
      class="card"
      style="width:100%;margin-top:6px"
      onSubmit={async (e) => {
        e.preventDefault()
        setSending(true)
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
        setSending(false)
        setSent(response && response.ok ? 'Sent to the review queue.' : 'The review queue is not set up on this copy. The question bank was not changed.')
      }}
    >
      <div class="fld">
        <label for="note">What is wrong?</label>
        <textarea id="note" name="note" required />
      </div>
      <div class="row2">
        <button class="btn btn-s" type="button" onClick={() => setOpen(false)}>Cancel</button>
        <button class="btn btn-p" type="submit" disabled={sending}>{sending ? 'Sending…' : 'Send report'}</button>
      </div>
      {sent && <p class="s14 tx2" role="status">{sent}</p>}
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

function Mock(props: { boot: Boot; ready: Ready; progress: ProgressFile; update: (p: ProgressFile) => void | Promise<void> }) {
  const { course, failed, retry } = useCourse(props.boot.courseId || '', props.ready)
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
  const courseHref = `/c/${props.boot.slug}`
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
  if (failed) {
    return (
      <>
        <SiteHeader />
        <main id="main" class="pg narrow">
          <Crumb href={courseHref} label="Back to the course" />
          <Failed
            title="The questions could not be loaded"
            body="Check your connection and try again. Courses you opened before still work offline."
            onRetry={retry}
            backHref={courseHref}
            backLabel="Back to the course"
          />
        </main>
      </>
    )
  }
  if (!course || !looked) {
    return (
      <>
        <SiteHeader />
        <main id="main" class="pg narrow">
          <Crumb href={courseHref} label="Back to the course" />
          <Loading label="Loading the mock" lines={2} />
        </main>
      </>
    )
  }
  if (!draft) {
    const count = Math.min(MOCK_N, course.questions.length)
    const rules: [IconName, string][] = [
      ['mock', `${count} questions from every week, in a new order each time`],
      ['daily', '3 hours on the clock, starting when you press Start'],
      ['flag', 'Mark any question to come back to before you submit'],
      ['check', 'Answers and your predicted score show after you submit'],
    ]
    return (
      <>
        <SiteHeader />
        <main id="main" class="pg narrow" data-ready="mock-start">
          <section class="phead">
            <Crumb href={courseHref} label={course.title} />
            <h1>Mock exam</h1>
            <p class="lede">A full sitting from {course.title}, timed and scored like the exam.</p>
          </section>
          <div class="card rules">
            {rules.map(([icon, copy]) => (
              <div>
                <span class="ri"><Icon name={icon} small /></span>
                <span>{copy}</span>
              </div>
            ))}
          </div>
          <div class="banner info">
            <Icon name="info" />
            <span>Unanswered questions count as wrong. Only questions you answer wrong come back in daily review.</span>
          </div>
        </main>
        <div class="dock">
          <div class="in">
            <button class="btn btn-p wide" type="button" data-action="start-mock" onClick={begin}>
              Start mock
              <Icon name="arrow" small />
            </button>
          </div>
        </div>
      </>
    )
  }
  const left = Math.max(0, MOCK_MS - (now - new Date(draft.startedAt).getTime()))
  const question = course.questions.find((q) => q.id === draft.ids[draft.index])
  const options = question ? shuffle(question.options, hashSeed(draft.startedAt + question.id)) : []
  const answered = Object.keys(draft.answers).length
  function patch(next: Draft) {
    const file = props.progress
    const item = ensure(file, course!.courseId)
    item.mockDraft = next
    item.mockDraftAt = new Date().toISOString()
    void props.update(file)
    setDraft(next)
  }
  async function submit() {
    if (finishing.current || !draft || !course) return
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
  const mockBar = (extra?: preact.ComponentChildren) => (
    <FocusHeader closeHref={courseHref} closeLabel="Leave the mock, your answers are kept" title="Mock exam" links={false}>
      {extra}
    </FocusHeader>
  )
  if (!question) {
    return (
      <>
        {mockBar()}
        <main id="main" class="pg narrow">
          <div class="empty-s">
            <p>That question is no longer in this course.</p>
          </div>
        </main>
      </>
    )
  }
  const clock = formatLeft(left)
  const isMarked = draft.marked.includes(question.id)
  return (
    <>
      {mockBar(
        <>
          <span class={left < 10 * 60 * 1000 ? 'clock low' : 'clock'} role="timer" aria-label="Time left">{clock}</span>
          <button class="btn btn-s sm" type="button" data-action="submit" onClick={() => setConfirming(true)}>
            Submit
          </button>
        </>,
      )}
      <div class="sub">
        <div class="in">
          <span><b>Question {draft.index + 1}</b> of {draft.ids.length}</span>
          <span class="grow">{answered} answered</span>
          <button class="gb" type="button" onClick={() => setPalette(true)}>
            <Icon name="grid" small />
            All {draft.ids.length}
          </button>
        </div>
      </div>
      <main id="main" class="pg narrow study" data-ready="mock">
        <article class="qcard enter" key={question.id}>
          <p class="stem" dangerouslySetInnerHTML={{ __html: rich(question.stem) }} />
          {question.images.map((src) => (
            <img class="figure" src={`/${src}`} alt="Figure from the NPTEL assignment" />
          ))}
          <div class="opts" role="group" aria-label="Options">
            {options.map((option, i) => {
              const on = (draft.answers[question.id] || []).includes(option.id)
              return (
                <button
                  class={on ? 'opt on' : 'opt'}
                  type="button"
                  data-option={option.id}
                  aria-pressed={on}
                  disabled={left === 0}
                  onClick={() => {
                    if (left === 0) return
                    const answers = { ...draft.answers, [question.id]: [option.id] }
                    patch({ ...draft, answers, seen: [...new Set([...draft.seen, question.id])] })
                  }}
                >
                  <span class="dot" aria-hidden="true">{LETTERS[i]}</span>
                  <span class="txt" dangerouslySetInnerHTML={{ __html: rich(option.text) }} />
                </button>
              )
            })}
          </div>
          {left === 0 && <p class="s14 mu">Time is up. Submitting the mock.</p>}
        </article>
      </main>
      <div class="dock">
        <div class="in">
          <div class="mnav">
            <button
              class="btn btn-s"
              type="button"
              disabled={draft.index === 0}
              onClick={() => patch(jump(draft, draft.index - 1))}
            >
              Previous
            </button>
            <button
              class={isMarked ? 'btn btn-s on' : 'btn btn-s'}
              type="button"
              data-action="mark"
              aria-pressed={isMarked}
              onClick={() => {
                const marked = isMarked
                  ? draft.marked.filter((id) => id !== question.id)
                  : [...draft.marked, question.id]
                patch({ ...draft, marked })
              }}
            >
              <Icon name="flag" small />
              {isMarked ? 'Marked' : 'Mark'}
            </button>
            <button
              class="btn btn-p grow"
              type="button"
              data-action="save-next"
              onClick={() => patch(jump(draft, draft.index + 1))}
            >
              Save and next
            </button>
          </div>
        </div>
      </div>

      {palette && (
        <BottomSheet label={`All ${draft.ids.length} questions`} onClose={() => setPalette(false)}>
          <h2>All {draft.ids.length} questions</h2>
          <div class="lgd">
            <span><i class="cell a" />Answered</span>
            <span><i class="cell s" />Seen, not answered</span>
            <span><i class="cell m" />Marked</span>
            <span><i class="cell" />Not seen</span>
          </div>
          <div class="pal" data-palette>
            {draft.ids.map((id, i) => {
              const isAns = Boolean(draft.answers[id])
              const isMk = draft.marked.includes(id)
              const isSeen = draft.seen.includes(id)
              const cls = `cell${isAns ? ' a' : isSeen ? ' s' : ''}${isMk ? ' m' : ''}${i === draft.index ? ' cur' : ''}`
              const state = isMk && isAns ? 'answered-marked' : isMk ? 'marked' : isAns ? 'answered' : isSeen ? 'seen' : 'unseen'
              return (
                <button
                  type="button"
                  class={cls}
                  data-state={state}
                  aria-label={`Question ${i + 1}`}
                  onClick={() => {
                    patch(jump(draft, i))
                    setPalette(false)
                  }}
                >
                  {i + 1}
                </button>
              )
            })}
          </div>
          <button class="btn btn-s wide" type="button" onClick={() => setPalette(false)}>
            Close
          </button>
        </BottomSheet>
      )}

      {confirming && (
        <BottomSheet label="Submit the mock" onClose={() => setConfirming(false)}>
          <div data-confirm style="display:flex;flex-direction:column;gap:14px">
            <h2>Submit the mock?</h2>
            <p class="s14 tx2">
              You answered {answered} of {draft.ids.length}. Unanswered questions count as wrong. Only the ones you answer wrong come back in daily review.
            </p>
            <div class="row2">
              <button class="btn btn-s" type="button" onClick={() => setConfirming(false)}>Keep going</button>
              <button class="btn btn-p" type="button" data-action="confirm-submit" onClick={submit}>Submit mock</button>
            </div>
          </div>
        </BottomSheet>
      )}
    </>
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

function formatLeft(ms: number): string {
  const total = Math.ceil(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function nextBandNote(total: number): string {
  for (let i = BANDS.length - 1; i >= 0; i--) {
    if (total < BANDS[i].min) {
      const diff = round1(BANDS[i].min - total).toFixed(1)
      return `${diff} more marks reach ${BANDS[i].name}`
    }
  }
  return 'Highest certificate band'
}

function Result(props: { boot: Boot; ready: Ready; progress: ProgressFile }) {
  const { course, failed, retry } = useCourse(props.boot.courseId || '', props.ready)
  const row = props.progress.courses[props.boot.courseId || '']
  const last = row?.lastMock as {
    correct: number
    asked: number
    share: number
    assignmentMarks: number
    missedIds: string[]
    at: string
  } | null
  const courseHref = `/c/${props.boot.slug}`
  if (failed) {
    return (
      <>
        <SiteHeader />
        <main id="main" class="pg narrow">
          <Crumb href={courseHref} label="Back to the course" />
          <Failed
            title="The questions could not be loaded"
            body="Check your connection and try again."
            onRetry={retry}
            backHref={courseHref}
            backLabel="Back to the course"
          />
        </main>
        <Footer />
      </>
    )
  }
  if (!course) {
    return (
      <>
        <SiteHeader />
        <main id="main" class="pg mid">
          <Crumb href={courseHref} label="Back to the course" />
          <Loading label="Loading your result" lines={2} />
        </main>
        <Footer />
      </>
    )
  }
  if (!last) {
    return (
      <>
        <SiteHeader />
        <main id="main" class="pg narrow" data-ready="result">
          <Crumb href={courseHref} label={course.title} />
          <div class="empty-s enter">
            <span class="em-ic"><Icon name="mock" /></span>
            <b>No mock yet</b>
            <p>Sit a mock exam and your predicted score shows here.</p>
            <div class="acts">
              <a class="btn btn-p" href={`${courseHref}/mock`}>Sit the mock</a>
            </div>
          </div>
        </main>
        <Footer />
      </>
    )
  }
  const scored = scoreMock(last)
  const shown = round1(scored.total).toFixed(1)
  const bandRows = [
    ...BANDS.map((band, i) => ({
      name: band.name,
      range: i === 0 ? `${band.min} or more` : `${band.min} to ${BANDS[i - 1].min - 1}`,
      active: scored.band === band.name,
    })),
    {
      name: 'Below pass',
      range: `under ${BANDS[BANDS.length - 1].min}`,
      active: scored.band === 'Below pass',
    },
  ]
  const scoreCard = (
    <section class="score">
      <span class="k">Your final score will be at least</span>
      <div class="big">
        <b data-score>{shown}</b>
        <span>of 100</span>
      </div>
      <span class="meter" aria-hidden="true"><i style={`width:${Math.min(100, Math.max(0, scored.total))}%`} /></span>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        <span class={scored.band === 'Below pass' ? 'chip r' : 'chip g'}>{scored.band}</span>
        <span class="s14 tx2">{nextBandNote(scored.total)}</span>
      </div>
    </section>
  )
  const addsCard = (
    <section>
      <div class="hd">
        <h2>How it adds up</h2>
      </div>
      <div class="sum" data-working>
        <div>
          <span>Mock: {last.correct} of {last.asked} right</span>
          <b>{Math.round(scored.accuracy * 100)}%</b>
        </div>
        <div>
          <span>Exam marks from assignment questions</span>
          <b>{round1(scored.examOutOf75).toFixed(1)} of 75</b>
        </div>
        <div>
          <span>Your weekly assignment marks</span>
          <b>{last.assignmentMarks} of 25</b>
        </div>
        <div>
          <span>Predicted final score, at least</span>
          <b>{shown} of 100</b>
        </div>
      </div>
      <p class="s14 tx2" style="margin-top:10px">
        About {Math.round((1 - last.share) * 100)}% of the exam is not from past assignments. It counts as 0 here, so your real score can only be higher.
      </p>
    </section>
  )
  const minsCard = (
    <section>
      <div class="hd">
        <h2>Both minimums</h2>
      </div>
      <div class="sum">
        <div>
          <span>Assignments: {last.assignmentMarks} of 25, needs {ASSIGNMENT_MINIMUM}</span>
          <span class={scored.assignmentMinimumMet ? 'ok' : 'no'}>{scored.assignmentMinimumMet ? 'Met' : 'Not met'}</span>
        </div>
        <div>
          <span>Exam: {round1(scored.examOutOf75).toFixed(1)} of 75, needs {EXAM_MINIMUM}</span>
          <span class={scored.examMinimumMet ? 'ok' : 'no'}>{scored.examMinimumMet ? 'Met' : 'Not met'}</span>
        </div>
      </div>
    </section>
  )
  const ladderCard = (
    <section>
      <div class="hd">
        <h2>Certificate bands</h2>
      </div>
      <div class="lad">
        {bandRows.map((item) => (
          <div class={item.active ? 'you' : ''}>
            <span>{item.active ? `${item.name}, you are here` : item.name}</span>
            <span>{item.range}</span>
          </div>
        ))}
      </div>
    </section>
  )
  const missedSection = last.missedIds.length > 0 && (
    <section>
      <div class="hd">
        <h2>Accepted answers</h2>
        <span class="aside">{last.missedIds.length} missed</span>
      </div>
      <div class="card missed">
        {last.missedIds.slice(0, 8).map((id) => {
          const q = course.questions.find((item) => item.id === id)
          if (!q) return null
          return (
            <div data-accepted>
              <span class="q">{fromMarkdown(q.stem)}</span>
              <span class="a"><b>Accepted answer:</b> {acceptedLabel(q)}</span>
              <span class="credit-line">{q.credit}</span>
            </div>
          )
        })}
      </div>
    </section>
  )
  const missedBtnHref = `${courseHref}/practice?mode=missed`
  const missedBtnLabel = `Practise the ${last.missedIds.length} you got wrong`

  return (
    <>
      <SiteHeader />
      <main id="main" class="pg mid" data-ready="result">
        <section class="phead">
          <Crumb href={courseHref} label={course.title} />
          <h1>Mock exam result</h1>
          <p class="lede">{course.title}</p>
        </section>
        <div class="split">
          <div class="result-left">
            {scoreCard}
            {addsCard}
            {minsCard}
            <div class="narrow-only">
              {ladderCard}
            </div>
            {missedSection}
          </div>
          <div class="wide-only result-side">
            {ladderCard}
            {last.missedIds.length > 0 && (
              <a class="btn btn-p wide" href={missedBtnHref}>{missedBtnLabel}</a>
            )}
            <a class="btn btn-s wide" href={courseHref}>Back to the course</a>
          </div>
        </div>
      </main>
      {last.missedIds.length > 0 && (
        <div class="dock narrow-only">
          <div class="in">
            <a class="btn btn-p wide" href={missedBtnHref}>{missedBtnLabel}</a>
          </div>
        </div>
      )}
      <Footer />
    </>
  )
}

function Backup(props: { progress: ProgressFile; update: (p: ProgressFile) => void }) {
  const [saved, setSaved] = useState('')
  const [codes, setCodes] = useState<string[]>([])
  const [qrOpen, setQrOpen] = useState(false)
  const [note, setNote] = useState('')
  const [noteOk, setNoteOk] = useState(true)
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
      setNoteOk(false)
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
    setSaved(`Saved as ${name} (${Math.max(1, Math.round(blob.size / 1024))} KB)`)
  }
  async function restoreText(text: string) {
    try {
      const incoming = JSON.parse(await unpackBackup(text.trim())) as ProgressFile
      if (incoming.app !== 'repeats' || incoming.version !== 1) throw new Error('not-a-repeats-backup')
      props.update(mergeProgress(props.progress, incoming))
      setNoteOk(true)
      setNote('Restored. Each question kept its newer record.')
    } catch {
      setNoteOk(false)
      setNote('That backup could not be read. Nothing was changed.')
    }
  }
  return (
    <>
      <SiteHeader current="backup" />
      <main id="main" class="pg mid" data-ready="backup">
        <section class="phead">
          <h1>Backup and restore</h1>
          <p class="lede">Move your progress to another phone or browser, or keep a copy safe.</p>
        </section>
        <SaveNotice />
        <div class="banner">
          <Icon name="warn" />
          <span>
            Your progress is kept only in this browser. Clearing browser data or changing phones loses it unless you save a backup.
          </span>
        </div>
        <div class="backup-grid">
          <section class="card">
            <h2><Icon name="save" />Save a backup</h2>
            <p class="s14 tx2">
              {props.progress.lastBackupAt ? `Last backup: ${formatDay(localDay(props.progress.lastBackupAt))}` : 'No backup saved from this phone yet.'}
            </p>
            <button class="btn btn-p" type="button" data-action="save-backup" onClick={saveFile}>
              <Icon name="save" small />
              Save backup file
            </button>
            {saved && <p class="done" data-saved role="status">{saved}</p>}
            <button class="btn btn-s" type="button" data-action="show-qr" onClick={showCodes}>
              <Icon name="qr" small />
              {qrOpen ? 'Hide QR code' : 'Show QR code'}
            </button>
            {qrOpen && codes.map((svg, i) => (
              <div class="qr-wrap">
                <figure class="qr" dangerouslySetInnerHTML={{ __html: svg }} />
                <p class="s13 tx2">
                  {codes.length > 1 ? `Code ${i + 1} of ${codes.length}. ` : ''}
                  Open Backup on the other phone and scan this with its camera.
                </p>
              </div>
            ))}
          </section>

          <section class="card">
            <h2><Icon name="retry" />Restore</h2>
            <p class="s14 tx2">
              Restoring keeps the newer record of each question, so nothing you did later on this phone is lost.
            </p>
            <div class="fld">
              <label for="backup-file">Choose backup file</label>
              <input
                id="backup-file"
                name="backup-file"
                class="file-in"
                type="file"
                accept="application/json"
                onChange={async (e) => {
                  const file = (e.target as HTMLInputElement).files?.[0]
                  if (!file) return
                  try {
                    await restoreText(await file.text())
                  } catch {
                    setNoteOk(false)
                    setNote('That backup could not be read. Nothing was changed.')
                  }
                }}
              />
            </div>
            <form
              style="display:flex;flex-direction:column;gap:12px"
              onSubmit={async (e) => {
                e.preventDefault()
                try {
                  const raw = String(new FormData(e.currentTarget).get('code') || '')
                  const parts = raw.split(/\n(?=repeats:)/).map((s) => s.trim()).filter(Boolean)
                  const text = parts[0]?.startsWith('repeats:') ? decodeQrChunks(parts) : raw
                  await restoreText(text)
                } catch {
                  setNoteOk(false)
                  setNote('That backup could not be read. Nothing was changed.')
                }
              }}
            >
              <div class="fld">
                <label for="code">Or paste a backup code</label>
                <textarea id="code" name="code" placeholder="repeats:1:..." />
              </div>
              <button class="btn btn-s" type="submit">Restore from code</button>
            </form>
            {note && <p class={noteOk ? 'done' : 'err'} data-restored role="status">{note}</p>}
          </section>
        </div>
      </main>
      <Footer />
    </>
  )
}

function Upload() {
  const [parsed, setParsed] = useState<{ refused: boolean; questions: { stem: string; acceptedText: string }[]; reason: string | null } | null>(null)
  const [title, setTitle] = useState('')
  const [courseName, setCourseName] = useState(() => new URLSearchParams(location.search).get('q') || '')
  const [sent, setSent] = useState('')
  const [sending, setSending] = useState(false)
  return (
    <>
      <SiteHeader current="upload" />
      <main id="main" class="pg narrow" data-ready="upload">
        <section class="phead">
          <h1>Send a saved assignment page</h1>
          <p class="lede">
            Drop a page you saved from NPTEL after the due date. The browser reads the accepted answers and can send them to the review queue. It does not add them to the question bank.
          </p>
        </section>
        <section class="card">
          <div class="fld">
            <label for="page">Saved page</label>
            <input
              id="page"
              name="page"
              class="file-in"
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
          </div>
          {parsed && !parsed.refused && (
            <p class="done" data-extracted>Read {parsed.questions.length} accepted answers. Nothing was added to the question bank.</p>
          )}
          {parsed?.refused && (
            <p class="err" data-refused>No accepted answers on that page, so it was not sent.</p>
          )}
          {parsed && !parsed.refused && (
            <div style="display:flex;flex-direction:column;gap:12px">
              <div class="fld">
                <label for="course-name">Course name or run code</label>
                <input
                  id="course-name"
                  name="course-name"
                  type="text"
                  required
                  value={courseName}
                  onInput={(e) => setCourseName((e.target as HTMLInputElement).value)}
                />
              </div>
              <button
                class="btn btn-p"
                type="button"
                disabled={!courseName.trim() || sending}
                onClick={async () => {
                  if (!courseName.trim()) {
                    setSent('Name the course or its run code so the review queue can route the page.')
                    return
                  }
                  setSending(true)
                  const response = await fetch('/api/upload', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ courseId: courseName.trim(), pageTitle: title, questions: parsed.questions }),
                  }).catch(() => null)
                  setSending(false)
                  setSent(response && response.ok ? 'Sent to the review queue.' : 'The review queue is not set up on this copy. Nothing was added to the question bank.')
                }}
              >
                <Icon name="upload" small />
                {sending ? 'Sending…' : 'Send to the review queue'}
              </button>
            </div>
          )}
          {sent && <p class="s14 tx2" role="status">{sent}</p>}
        </section>
      </main>
      <Footer />
    </>
  )
}
