import { createContext } from 'preact'
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { del, get, set } from 'idb-keyval'
import { emptyProgress, type ProgressFile } from '../lib/progress'
import { mergeProgress } from '../lib/backup'
import { claim, KEY, release, unowned, type Store } from '../lib/local'
import { reportResult } from '../lib/report'
import {
  accountsEnabled,
  closeGoogle,
  drawGoogle,
  fetchOnline,
  fetchStamp,
  hasStoredSession,
  mayBeSignedIn,
  openGoogle,
  registerSaver,
  saveNow,
  saveOnline,
  sessionUserId,
  setSync,
  signOut,
  syncFailed,
  useAccount,
  useGooglePlace,
  useSignInProblem,
  useSync,
  type Account,
  type GooglePlace,
} from '../lib/account'
import { slugsFor } from '../lib/slug'
import { isCorrect } from '../lib/score'
import { scheduleAnswer } from '../lib/schedule'
import { weekAnswer, weekQuestions, weeksIn, type BankQuestion, type CourseFile, type QuestionRecord } from '../lib/modes'
import { stillWrong, studyPlan, todayWork, weekNames, type Plan } from '../lib/plan'
import { fromMarkdown } from '../lib/markdown'
import { acceptedLabel, ownWords } from '../lib/rich'
import { searchCourses } from '../lib/search'
import {
  count,
  CourseBody,
  CourseGrid,
  Crumb,
  dayFromNow,
  daysUntil,
  FigureImg,
  FirstChoiceBox,
  formatDay,
  GuestNote,
  Hero,
  Hl,
  Icon,
  KeysHint,
  ListHead,
  Logo,
  QuestionFace,
  ReadOptions,
  RECALL_SET,
  type IndexCourse,
} from './views'

const store: Store = { get: (key) => get(key), set: (key, value) => set(key, value), del: (key) => del(key) }

export type Boot = {
  screen: string
  accountJs?: string
  courseId?: string
  courseTitle?: string
  imageSizes?: Record<string, [number, number]>
  slug?: string
  mode?: string
  week?: number
  courses?: IndexCourse[]
}
// owner is the student whose device copy the page started from.
export type Ready = { progress: ProgressFile; guest: boolean; owner: string | null; saved: boolean; course: CourseFile | null; courseFailed: boolean }

// The signed-in picture button and its menu: name, email, save state and Sign out. It closes on Escape and
// on a tap outside it.
function AccountMenu(props: { account: Account }) {
  const { account } = props
  const sync = useSync()
  const [busy, setBusy] = useState(false)
  const [warning, setWarning] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [noPicture, setNoPicture] = useState(false)
  const menu = useRef<HTMLDetailsElement>(null)
  const stay = useRef<HTMLButtonElement>(null)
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
  useEffect(() => {
    if (warning) stay.current?.focus()
  }, [warning])
  const leave = async () => {
    setBusy(true)
    const failed = await signOut()
    setProblem(failed)
    setBusy(false)
  }
  const ask = async () => {
    setBusy(true)
    setProblem(null)
    if (await saveNow()) return leave()
    setBusy(false)
    setWarning(true)
  }
  const unsaved = sync === 'failed'
  return (
    <details
      class="acct-m"
      ref={menu}
      onToggle={(e) => {
        if (!e.currentTarget.open) setWarning(false)
      }}
    >
      <summary class={unsaved ? 'av warn' : 'av'} aria-label={`Account: ${account.name}${unsaved ? ', progress not saved online' : ''}`}>
        {account.picture && !noPicture ? (
          <img src={account.picture} alt="" referrerpolicy="no-referrer" onError={() => setNoPicture(true)} />
        ) : (
          account.firstName.slice(0, 1).toUpperCase()
        )}
      </summary>
      <div class="acct-p">
        <b>{account.name}</b>
        <span class="em">{account.email}</span>
        <span class={unsaved ? 'sv no' : 'sv'} role="status">
          <Icon name={unsaved ? 'warn' : sync === 'ok' ? 'check' : 'retry'} small />
          {unsaved ? 'Not saved online yet. It will try again after your next answer.' : sync === 'ok' ? 'Progress saved' : 'Saving your progress…'}
        </span>
        {warning ? (
          <div class="acct-ask" role="alertdialog" aria-label="Sign out with unsaved answers">
            <p>Some answers are not saved online. If you sign out now, they stay on this device and are saved when you sign in here again.</p>
            <button class="btn btn-p sm" type="button" ref={stay} disabled={busy} onClick={() => setWarning(false)}>Stay signed in</button>
            <button class="btn btn-s sm" type="button" data-action="sign-out-anyway" disabled={busy} onClick={() => void leave()}>{busy ? 'Signing out…' : 'Sign out anyway'}</button>
          </div>
        ) : (
          <button class="btn btn-s sm" type="button" data-action="sign-out" disabled={busy} onClick={() => void ask()}>{busy ? 'Signing out…' : 'Sign out'}</button>
        )}
        {problem && <small class="acct-err" role="alert">{problem}</small>}
      </div>
    </details>
  )
}

// Google's button and a way back to the site's own buttons.
function GoogleChoice() {
  const box = useRef<HTMLDivElement>(null)
  const all = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // The pressed button is gone, so the focus moves here and Tab reaches Google's button next.
    all.current?.focus()
    if (box.current) void drawGoogle(box.current)
  }, [])
  return (
    <div class="gsi" ref={all} tabIndex={-1} role="group" aria-label="Sign in with Google">
      <div class="gsi-slot" ref={box} />
      <button class="gsi-back" type="button" onClick={closeGoogle}>Back</button>
    </div>
  )
}

// While Google's script loads, or the page leaves for Google, the pressed button stays busy; coming back
// with the browser's Back button frees it.
function useGoogleSignIn(place: GooglePlace) {
  const shown = useGooglePlace() === place
  const [opening, setOpening] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const returned = useSignInProblem()
  useEffect(() => {
    const back = () => setOpening(false)
    window.addEventListener('pageshow', back)
    return () => window.removeEventListener('pageshow', back)
  }, [])
  const start = async () => {
    setOpening(true)
    setProblem(null)
    const { leaving, problem: failed } = await openGoogle(place)
    if (failed) setProblem(failed)
    if (!leaving) setOpening(false)
  }
  return { opening, problem: problem || returned, failed: problem, start, choice: shown ? <GoogleChoice /> : null }
}

// Signed out: the Sign in button. Signed in: the account menu. While a stored session is read, its space is held.
function AccountArea(props: { signedInOnly?: boolean }) {
  const account = useAccount()
  const google = useGoogleSignIn('header')
  const asking = useContext(Ask) !== null
  if (!accountsEnabled()) return null
  if (account) return <span class="acct-wrap"><AccountMenu account={account} /></span>
  if (account === undefined) return mayBeSignedIn() ? <span class="acct-wrap"><span class="av hold" aria-hidden="true" /></span> : null
  if (props.signedInOnly) return null
  // With the first-visit box up, that box already says what went wrong on a return from Google.
  const problem = asking ? google.failed : google.problem
  return (
    <>
      <span class="acct-wrap">
        {google.choice || (
          <button class="gb acct-in" type="button" disabled={google.opening} onClick={() => void google.start()}>
            {google.opening ? 'Opening Google…' : <span>Sign in<span class="wide-lb"> with Google</span></span>}
          </button>
        )}
      </span>
      {problem && <p class="acct-note" role="alert">{problem}</p>}
    </>
  )
}

// The first-visit choice while it is being asked; every header draws it under itself.
const Ask = createContext<preact.ComponentChildren>(null)

function SiteHeader(props: { children?: preact.ComponentChildren }) {
  const ask = useContext(Ask)
  return (
    <>
    <header class="bar">
      <div class="in">
        <a class="brand" href="/" aria-label="Repeats, all courses">
          <Logo />
          Repeats
        </a>
        {props.children}
        <AccountArea />
      </div>
    </header>
    {ask}
    </>
  )
}

// A stored session that cannot load yet is not a guest's: its answers are still kept in this browser.
function GuestBar() {
  const account = useAccount()
  const google = useGoogleSignIn('note')
  const asking = useContext(Ask) !== null
  // While the first-visit box is up it carries the same warning, so this notice waits for the choice.
  if (!accountsEnabled() || asking || account !== null || hasStoredSession()) return null
  // The header already shows what went wrong on a return from Google, so only this button's problem shows here.
  return <GuestNote opening={google.opening} failed={google.failed} onSignUp={() => void google.start()} google={google.choice} />
}

function FocusHeader(props: { closeHref: string; closeLabel: string; title: string; course?: string; sub?: string }) {
  const ask = useContext(Ask)
  return (
    <>
    <header class="bar focus">
      <div class="in">
        <a class="gb icon" href={props.closeHref} aria-label={props.closeLabel}>
          <Icon name="close" />
        </a>
        <span class="ttl two">
          <span class="t1">
            <span>{props.title}</span>
            {props.sub && <small>{props.sub}</small>}
          </span>
          {props.course && <span class="t2">{props.course}</span>}
        </span>
        <nav class="nav desk-only" aria-label="Site">
          <a class="gb" href="/">Courses</a>
        </nav>
        <AccountArea signedInOnly />
      </div>
    </header>
    {ask}
    </>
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
            <a href="/privacy">Privacy</a>
          </nav>
        </div>
        <p>Questions are NPTEL's, shared under CC BY-NC-SA 4.0. Repeats asks; it does not teach. Free, no ads.<span class="guest-only"> Sign-in is optional.</span></p>
      </div>
    </footer>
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

function Failed(props: { title: string; body: string; onRetry?: () => void; backHref?: string; backLabel?: string }) {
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
        {props.backHref && <a class={props.onRetry ? 'btn btn-s' : 'btn btn-p'} href={props.backHref}>{props.backLabel}</a>}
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

// A guest's progress is kept in the tab's own storage, which ends with the tab. A guest who signs in comes
// back to the same tab, so what they answered there is joined to the browser's copy.
async function loadProgress(guest: boolean, userId: string | null): Promise<ProgressFile> {
  const tab = tabProgress()
  if (!guest) {
    // Without a readable session (accounts off, or on the way back from Google) only an unowned copy is safe.
    const stored = userId ? await claim(store, userId) : accountsEnabled() ? await unowned(store) : ((await get(KEY)) as ProgressFile | undefined)
    const copy = stored?.app === 'repeats' && stored.version === 1 ? stored : null
    const file = tab && copy ? mergeProgress(tab, copy) : copy || tab
    // The tab's answers join the student's copy at once, so a session that turns out to have ended sets them aside too.
    if (userId && tab && file) await saveProgress(file, false)
    if (file) return file
  }
  return tab || emptyProgress(new Date().toISOString())
}

function tabProgress(): ProgressFile | null {
  return JSON.parse(sessionStorage.getItem(KEY) || 'null') as ProgressFile | null
}

async function saveProgress(file: ProgressFile, guest: boolean): Promise<void> {
  file.updatedAt = new Date().toISOString()
  if (guest) {
    sessionStorage.setItem(KEY, JSON.stringify(file))
    return
  }
  await set(KEY, file)
  sessionStorage.removeItem(KEY)
}

// How long a page as sent may look ready before the app has started.
export const HOLD_MS = 1500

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
 * on screen until the real one can replace it whole. Course and week pages arrive with their words, so
 * they wait for the file however long it takes; a loading state would take those words away. Other
 * pages stop waiting after a second and a half and show that state.
 */
export async function prepare(boot: Boot): Promise<Ready> {
  let course: CourseFile | null = null
  let courseFailed = false
  const written = boot.screen === 'course' || boot.mode === 'week'
  const loading = boot.courseId
    ? fetchCourse(boot.courseId).then(
        (file) => {
          course = file
        },
        () => {
          courseFailed = true
        },
      )
    : Promise.resolve()
  const courseLoad = written ? loading : Promise.race([loading, new Promise((resolve) => setTimeout(resolve, HOLD_MS))])
  const guest = accountsEnabled() && !mayBeSignedIn()
  const owner = !guest && accountsEnabled() ? sessionUserId() : null
  let progress: ProgressFile
  let saved = true
  try {
    progress = await loadProgress(guest, owner)
  } catch {
    progress = emptyProgress(new Date().toISOString())
    saved = false
  }
  await courseLoad
  return { progress, guest, owner, saved, course, courseFailed }
}

function ensure(file: ProgressFile, courseId: string) {
  if (!file.courses[courseId]) {
    file.courses[courseId] = {
      examDate: null,
      dateUpdatedAt: null,
      openedAt: null,
      questions: {},
    }
  }
  return file.courses[courseId]
}

function Today(props: { course: CourseFile; slug?: string; plan: Plan; records: Record<string, QuestionRecord> }) {
  const work = todayWork(props.plan, props.course.questions, props.records)
  const href = `/c/${props.slug}`
  const box = (title: string, note: string, link?: { href: string; label: string; main?: boolean }) => (
    <div class="st today">
      <span class="lb">Today</span>
      <span class="v">{title}</span>
      <span class="k">{note}</span>
      {link && <a class={`btn ${link.main ? 'btn-p' : 'btn-s'} sm set`} href={link.href}>{link.label}</a>}
    </div>
  )
  if (work.kind === 'study') {
    const { done, total } = work
    return box(weekNames(work.weeks), done > 0 ? `${done} of ${total} done` : count(total), { href: `${href}/w/${work.open}`, label: done > 0 ? 'Continue' : 'Start', main: true })
  }
  if (work.kind === 'redo') return box(`${count(work.count)} to redo`, 'The ones you got wrong', { href: `${href}/practice?mode=missed`, label: 'Start', main: true })
  if (work.kind === 'finished') return box('Every week is done', 'Nothing left to redo', { href: `${href}/practice?mode=recall`, label: 'Quick recall' })
  const next = `Next: ${weekNames(work.next.weeks)}, ${dayFromNow(work.next.day)}`
  if (work.kind === 'done') return box('Done for today', next)
  return box('Nothing planned', next, { href: `${href}/w/${work.next.open}`, label: 'Start early' })
}

// Today's work on a home card. The course file is fetched after the page is drawn, and only for a course
// with an exam still ahead; if that fails the line is left out.
function HomeToday(props: { courseId: string; progress: ProgressFile }) {
  const row = props.progress.courses[props.courseId]
  const [file, setFile] = useState<CourseFile | null>(null)
  useEffect(() => {
    if (row?.examDate && daysUntil(row.examDate) > 0) fetchCourse(props.courseId).then(setFile, () => {})
  }, [row?.examDate])
  const plan = file && row?.examDate ? studyPlan(file.questions, row.questions, row.examDate, new Date()) : null
  if (!file || !plan) return null
  const work = todayWork(plan, file.questions, row.questions)
  const line =
    work.kind === 'study' ? `Today: ${weekNames(work.weeks)}, ${count(work.total - work.done)}`
    : work.kind === 'done' ? 'Done for today'
    : work.kind === 'free' ? `Next: ${weekNames(work.next.weeks)}, ${dayFromNow(work.next.day)}`
    : work.kind === 'redo' ? `Today: ${count(work.count)} to redo`
    : 'Every week is done'
  return <span class="now-l">{line}</span>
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

const GUEST_KEY = 'repeats-guest'

function choseGuest(): boolean {
  try {
    return localStorage.getItem(GUEST_KEY) !== null
  } catch {
    return false
  }
}

// Google sign-in creates the account on first use, so signing up and signing in are the same step.
function FirstChoice(props: { onGuest: () => void }) {
  const google = useGoogleSignIn('box')
  const [pressed, setPressed] = useState<'up' | 'in'>('in')
  const start = (button: 'up' | 'in') => {
    setPressed(button)
    void google.start()
  }
  return (
    <FirstChoiceBox
      ready
      opening={google.opening ? pressed : null}
      problem={google.problem}
      onStart={start}
      onGuest={props.onGuest}
      google={google.choice}
    />
  )
}

export function App(props: { boot: Boot; ready: Ready }) {
  const [progress, setProgress] = useState<ProgressFile>(props.ready.progress)
  const account = useAccount()
  const [chosen, setChosen] = useState(choseGuest)
  const latest = useRef<ProgressFile>(props.ready.progress)
  const sending = useRef<Promise<void>>(Promise.resolve())
  // The student whose answers the page holds. Work queued for anyone else is dropped.
  const who = useRef<string | null>(props.ready.owner)
  // The online row's updated_at as this page last wrote it.
  const seen = useRef<number | null>(null)
  // Counts changes made on this page, and the count the last successful online save covered.
  const version = useRef(0)
  const savedVersion = useRef(-1)

  // A page that opened as a guest's stays one until it signs in itself, so after a sign-in in another tab
  // it cannot replace that student's copy in this browser.
  const isGuest = () => accountsEnabled() && !account && (props.ready.guest || !hasStoredSession())

  // Take a merged file as the current progress, in the page and in this browser.
  const adopt = async (file: ProgressFile) => {
    latest.current = file
    setProgress({ ...file, courses: { ...file.courses } })
    if (props.ready.saved) await saveProgress(file, isGuest())
  }

  // Every online save first merges with the online row, so answers another device saved since this page
  // last read it are kept instead of replaced, and nothing is written before the row has been read.
  const sendOnline = (userId: string) => {
    sending.current = sending.current.then(async () => {
      if (who.current !== userId) return
      // A failure stays marked while the retry runs.
      if (!syncFailed()) setSync('saving')
      const covers = version.current
      try {
        let file = latest.current
        if ((await fetchStamp(userId)) !== seen.current) {
          const online = await fetchOnline(userId)
          if (who.current !== userId) return
          if (online) {
            file = mergeProgress(latest.current, online)
            await adopt(file)
          }
        }
        seen.current = await saveOnline(userId, file)
        savedVersion.current = covers
        if (who.current === userId) setSync('ok')
      } catch {
        if (who.current === userId) setSync('failed')
      }
    })
    return sending.current
  }

  const update = (next: ProgressFile) => {
    latest.current = next
    version.current += 1
    setProgress({ ...next, courses: { ...next.courses } })
    // A progress file that could not be read is never written back over the stored one.
    const kept = props.ready.saved ? saveProgress(next, isGuest()) : Promise.resolve()
    if (account) sendOnline(account.userId)
    return kept
  }

  registerSaver(async () => {
    const userId = who.current
    if (!userId) return false
    // A save that never answers must not leave Sign out stuck.
    await Promise.race([sendOnline(userId), new Promise((resolve) => setTimeout(resolve, 8000))])
    return savedVersion.current === version.current && !syncFailed()
  })

  const show = (file: ProgressFile) => {
    latest.current = file
    setProgress({ ...file, courses: { ...file.courses } })
  }

  useEffect(() => {
    // The stored session is still being read.
    if (account === undefined) return
    if (!account) {
      // No account is also reported when the library cannot load; the student's session is then still stored.
      if (!who.current || sessionUserId() === who.current) return
      who.current = null
      // Signing out clears the device copy once it is online, and otherwise sets it aside under its owner,
      // so the next person on a shared computer starts empty either way.
      sending.current = sending.current
        .then(async () => {
          if (props.ready.saved) await release(store, savedVersion.current === version.current)
          sessionStorage.removeItem(KEY)
          show(emptyProgress(new Date().toISOString()))
          seen.current = null
          savedVersion.current = -1
          setSync('idle')
        })
        .catch(() => setSync('idle'))
      return
    }
    const { userId } = account
    // A different student than a moment ago (signed in from another tab): nothing on screen is theirs.
    if (who.current && who.current !== userId) latest.current = tabProgress() || emptyProgress(new Date().toISOString())
    who.current = userId
    seen.current = null
    savedVersion.current = -1
    setSync('idle')
    sending.current = sending.current
      .then(async () => {
        const mine = props.ready.saved ? await claim(store, userId) : null
        if (who.current !== userId) return
        // Always kept on the device: a guest's answers are only in the tab until then.
        await adopt(mine ? mergeProgress(latest.current, mine) : latest.current)
      })
      .catch(() => {})
    sendOnline(userId)
  }, [account && account.userId])

  const asking = accountsEnabled() && props.boot.screen !== 'privacy' && account === null && !chosen && !hasStoredSession()
  const ask = asking ? (
    <FirstChoice
      onGuest={() => {
        // A sign-in pressed a moment ago must not still take the new guest to Google.
        closeGoogle()
        try {
          localStorage.setItem(GUEST_KEY, '1')
        } catch {
          // Storage is blocked: the choice then holds for this page only.
        }
        // The stylesheet keeps the guest notice hidden until the page has this class.
        document.documentElement.classList.add('chosen')
        setChosen(true)
      }}
    />
  ) : null
  return <Ask.Provider value={ask}>{screenFor()}</Ask.Provider>

  function screenFor() {
    const screen = props.boot.screen
    // The privacy page's text is server-drawn; only its header is the app's.
    if (screen === 'privacy') return <SiteHeader />
    if (screen === 'search') return <Search boot={props.boot} progress={progress} />
    if (screen === 'course') return <CourseHome boot={props.boot} ready={props.ready} progress={progress} update={update} />
    if (screen === 'practice') return <Practice boot={props.boot} ready={props.ready} progress={progress} update={update} />
    return <Missing />
  }
}

function Missing() {
  return (
    <>
      <SiteHeader />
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
  const form = (
    <form
      class={query ? 'srch has-q' : 'srch'}
      role="search"
      onSubmit={(e) => {
        e.preventDefault()
        if (q && matched.length === 1) location.href = `/c/${matched[0].slug}`
        else document.getElementById('all-h')?.scrollIntoView()
      }}
    >
      <span class="lead" aria-hidden="true"><Icon name="search" small /></span>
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
        placeholder="Course, professor or noc code"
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
      {query && (
        <button class="clr" type="button" data-action="clear-search" aria-label="Clear search" onClick={clear}>
          <Icon name="close" small />
        </button>
      )}
      <button class="go-s" type="submit">Search</button>
    </form>
  )
  return (
    <>
      <SiteHeader>{form}</SiteHeader>
      <main id="main" class="pg home" data-ready="search">
        <GuestBar />
        <Hero two={yours.length > 0} searching={Boolean(q)}>
          {yours.length > 0 && (
            <div class="enter">
              <h2 id="mine-h" class="sr-only">Continue revising</h2>
              <ul class="mine" aria-labelledby="mine-h">
                {yours.map((course) => {
                  const record = props.progress.courses[course.courseId]
                  const tried = record ? Object.values(record.questions).filter((item) => item.attempts.length > 0).length : 0
                  const days = record?.examDate ? daysUntil(record.examDate) : null
                  return (
                    <li key={course.courseId}>
                      <a class="yc" href={`/c/${course.slug}`} data-course={course.slug}>
                        <span class="badges">
                          <span class="tag ink">{`${tried} of ${course.questionCount} tried`}</span>
                          {days !== null && (
                            <span class="tag line">
                              {days > 0 ? `Exam in ${days} ${days === 1 ? 'day' : 'days'}` : days === 0 ? 'Exam today' : `Exam on ${formatDay(record!.examDate!)}`}
                            </span>
                          )}
                        </span>
                        <b><Hl text={course.title} q={q} /></b>
                        <span class="m">{course.institute} · {course.questionCount} questions</span>
                        <HomeToday courseId={course.courseId} progress={props.progress} />
                        <span class="foot-r">
                          <span class="bar-t">
                            <span class="meter" aria-hidden="true"><i style={`width:${Math.round((tried / course.questionCount) * 100)}%`} /></span>
                          </span>
                          <span class="go-l"><span class="go" aria-hidden="true"><Icon name="arrow" small /></span>Revise now</span>
                        </span>
                      </a>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </Hero>

        <section aria-labelledby="all-h">
          <ListHead title={q ? 'Matching courses' : yours.length > 0 ? 'More courses' : 'All courses'} status={status} />
          {loadError && (
            <Failed
              title="The course list could not be loaded"
              body="Check your connection and try again."
              onRetry={() => {
                setLoadError(false)
                setAttempt(attempt + 1)
              }}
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
              </div>
            </div>
          )}
          {rest.length > 0 && (
            <CourseGrid courses={rest} all={courses || []} q={q} />
          )}
          {courses !== null && matched.length > 0 && rest.length === 0 && (
            <p class="s14 mu">Every match is shown above.</p>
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

function CourseHome(props: { boot: Boot; ready: Ready; progress: ProgressFile; update: (p: ProgressFile) => void }) {
  const { course, failed, retry } = useCourse(props.boot.courseId || '', props.ready)
  const [sheet, setSheet] = useState(false)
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
            title="The course could not be loaded"
            body="Check your connection and try again."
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
  const slug = props.boot.slug
  const plan = row?.examDate ? studyPlan(course.questions, records, row.examDate, new Date()) : null
  // By question, so a week that repeats an earlier week's questions shows the day those are planned.
  const questionDay = new Map((plan?.study || []).flatMap((d) => d.weeks.flatMap((w) => w.ids.map((id) => [id, d.day] as const))))
  const saveExamDate = (value: string | null) => {
    const next = props.progress
    const item = ensure(next, course.courseId)
    item.examDate = value
    item.dateUpdatedAt = new Date().toISOString()
    props.update(next)
    setSheet(false)
  }

  return (
    <>
      <SiteHeader />
      <main id="main" class="pg" data-ready="course">
        <CourseBody
          course={course}
          slug={slug}
          records={records}
          examDate={row?.examDate || null}
          planned={questionDay}
          onDate={() => setSheet(true)}
        >
          {plan && <Today course={course} slug={slug} plan={plan} records={records} />}
          {plan && accountsEnabled() && <p class="s14 tx2 guest-only plan-note">This plan goes when you close the tab. Sign in to keep it.</p>}
        </CourseBody>
      </main>
      <Footer />

      {sheet && (
        <BottomSheet label="Exam date" onClose={() => setSheet(false)}>
          <h2>When is your exam?</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const value = new FormData(e.currentTarget).get('exam-date')
              if (typeof value !== 'string' || !value) return
              saveExamDate(value)
            }}
          >
            <div class="fld">
              <label for="exam-date">Exam date</label>
              <input id="exam-date" name="exam-date" type="date" required defaultValue={row?.examDate || ''} />
            </div>
            <div class="row2" style="margin-top:16px">
              <button class="btn btn-s" type="button" onClick={() => setSheet(false)}>Cancel</button>
              <button class="btn btn-p" type="submit">Save date</button>
            </div>
            {row?.examDate && (
              <button class="lk-btn remove-date" type="button" data-action="remove-date" onClick={() => saveExamDate(null)}>Remove date</button>
            )}
          </form>
        </BottomSheet>
      )}
    </>
  )
}

function modeFrom(boot: Boot): { mode: string; week?: number } {
  if (boot.mode) return { mode: boot.mode, week: boot.week }
  const params = new URLSearchParams(location.search)
  return { mode: params.get('mode') || '', week: Number(params.get('week') || 0) || undefined }
}

function Practice(props: { boot: Boot; ready: Ready; progress: ProgressFile; update: (p: ProgressFile) => void | Promise<void> }) {
  const { course, failed, retry } = useCourse(props.boot.courseId || '', props.ready)
  const { mode, week } = modeFrom(props.boot)
  // With the course file already read, the first render shows the question; a loading state in between
  // would take away the one the page arrived with.
  const [start] = useState(() => (course ? opening(course, mode, week, props.progress) : null))
  const [index, setIndex] = useState(start?.index || 0)
  const [picked, setPicked] = useState<string[]>([])
  const [checked, setChecked] = useState(false)
  const [show, setShow] = useState(false)
  const [queue, setQueue] = useState<BankQuestion[] | null>(start?.queue || null)
  const [results, setResults] = useState<Record<string, boolean>>(start?.results || {})
  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  const nextButton = useRef<HTMLButtonElement>(null)
  const showButton = useRef<HTMLButtonElement>(null)
  const knewButton = useRef<HTMLButtonElement>(null)
  const article = useRef<HTMLElement>(null)
  const firstQuestion = useRef(true)
  const listed = useRef(false)
  useEffect(() => {
    if (!course || listed.current) return
    listed.current = true
    const first = start || opening(course, mode, week, props.progress)
    if (!start) {
      setQueue(first.queue)
      setIndex(first.index)
      setResults(first.results)
    }
    if (first.queue.length === 0) return
    // Practising from a shared link also puts the course under Continue revising.
    const row = ensure(props.progress, course.courseId)
    if (!row.openedAt) {
      row.openedAt = new Date().toISOString()
      props.update(props.progress)
    }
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
    const target = mode === 'recall' && showButton.current ? showButton.current : article.current
    target?.focus({ preventScroll: true })
  }, [index, queue])
  useEffect(() => {
    if (checked) nextButton.current?.focus({ preventScroll: true })
  }, [checked])
  useEffect(() => {
    if (show) knewButton.current?.focus({ preventScroll: true })
  }, [show])
  const title = modeTitle(mode, week)
  const courseHref = `/c/${props.boot.slug}`
  const courseName = course?.title || props.boot.courseTitle
  const closeBar = (sub?: string) => (
    <FocusHeader closeHref={courseHref} closeLabel="Back to the course" title={title} course={courseName} sub={sub} />
  )
  if (failed) {
    return (
      <>
        {closeBar()}
        <main id="main" class="pg narrow">
          <Failed
            title="The questions could not be loaded"
            body="Check your connection and try again."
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
  if (queue.length === 0) {
    keys.current = () => {}
    return (
      <>
        {closeBar()}
        <main id="main" class="pg narrow" data-ready="practice" data-mode={mode}>
          <div class="empty-s enter">
            <span class="em-ic"><Icon name="check" /></span>
            <b>{title}</b>
            <p data-empty-queue>Nothing in this set yet.</p>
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
    const missed = queue.filter((q) => results[q.id] === false)
    // A missed question keeps its number in the week, also after Retry the missed.
    const whole = mode === 'week' && week ? weekQuestions(course.questions, week) : queue
    const nextWeek = mode === 'week' && week ? weeksIn(course.questions).find((w) => w > week) : undefined
    const restart = (next: BankQuestion[]) => {
      setQueue(next)
      setIndex(0)
      setPicked([])
      setChecked(false)
      setShow(false)
      setResults({})
    }
    return (
      <>
        {closeBar()}
        <main id="main" class="pg narrow study" data-ready="practice" data-summary>
          <h1 class="sr-only">{title}, {course.title}</h1>
          <section class="score enter">
            <span class="k">{title}, this time</span>
            <div class="big">
              <b>{right}</b>
              <span>of {queue.length} right</span>
            </div>
            <span class="meter" aria-hidden="true"><i style={`width:${Math.round((right / queue.length) * 100)}%`} /></span>
            {missed.length > 0 && (
              <ul class="missed" data-missed>
                {missed.map((q) => (
                  <li key={q.id}>
                    <span class="mn">{whole.indexOf(q) + 1}</span>
                    <span class="mt">{fromMarkdown(ownWords(q.stem))}</span>
                    {q.images[0] && <img src={`/${q.images[0]}`} alt="Picture in this question" />}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </main>
        <div class="dock">
          <div class="in">
            <div class="row2 end">
              {missed.length > 0 && (
                <button class="btn btn-s" type="button" data-action="retry-missed" onClick={() => restart(missed)}>
                  Retry the {missed.length} missed
                </button>
              )}
              {/* Not for the redo set: a right answer takes a question out, so only the missed ones are offered again. */}
              {mode !== 'missed' && (
                <button
                  class="btn btn-s"
                  type="button"
                  onClick={() => restart(mode === 'recall' ? queueFor(course, mode, week, props.progress) : queue)}
                >
                  {mode === 'recall' ? 'Next 10 questions' : 'Practise again'}
                </button>
              )}
              <a class={nextWeek ? 'btn btn-s' : 'btn btn-p'} href={courseHref}>Back to the course</a>
              {nextWeek && <a class="btn btn-p" data-action="next-week" href={`${courseHref}/w/${nextWeek}`}>Next: Week {nextWeek}</a>}
            </div>
          </div>
        </div>
      </>
    )
  }
  const question = queue[index]
  const options = question.options
  const correct = checked && isCorrect(question, picked)
  const acceptedHtml = acceptedLabel(question, props.boot.imageSizes)
  const pct = Math.round(((index + (checked || show ? 1 : 0)) / queue.length) * 100)
  const last = index === queue.length - 1
  const nextLabel = last ? 'See how you did' : 'Next question'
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
        <h1 class="sr-only">{title}, {course.title}</h1>
        <article class={mode === 'week' && index === 0 ? 'qcard' : 'qcard enter'} key={question.id} ref={article} tabIndex={-1} aria-label={`Question ${index + 1} of ${queue.length}`}>
          <QuestionFace
            question={question}
            options={mode !== 'recall'}
            picked={picked}
            checked={checked}
            onChoose={choose}
            figure={(src) => <Figure key={src} src={src} size={props.boot.imageSizes?.[src]} sourceUrl={question.sourceUrl} />}
            imageSizes={props.boot.imageSizes}
          />
          {mode !== 'recall' && question.type !== 'single' && !checked && (
            <button class="btn btn-p wide" type="button" disabled={picked.length === 0} onClick={() => grade(true, picked)}>
              Check
            </button>
          )}
          {mode === 'recall' && <ReadOptions options={question.options} imageSizes={props.boot.imageSizes} />}
          {mode === 'recall' && show && (
            <div class="recall">
              <span class="k">Accepted answer</span>
              <b data-accepted dangerouslySetInnerHTML={{ __html: acceptedHtml }} />
            </div>
          )}
          {(checked || (mode === 'recall' && show)) && (
            <div class="after">
              <div class="lks">
                <a class="lk-btn" href={question.sourceUrl} target="_blank" rel="noopener">
                  <Icon name="link" small />
                  Source PDF
                </a>
                <Mistake courseId={course.courseId} question={question} />
              </div>
              <p class="credit-line">{question.credit}</p>
            </div>
          )}
          {!checked && !(mode === 'recall' && show) && (
            <KeysHint recall={mode === 'recall'} options={options.length} multiple={question.type !== 'single'} />
          )}
        </article>
      </main>

      {mode === 'recall' && !show && (
        <div class="dock">
          <div class="in">
            <button class="btn btn-p wide" type="button" ref={showButton} onClick={() => setShow(true)}>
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
              <button class="btn btn-p" type="button" ref={knewButton} onClick={() => grade(true, question.accepted as string[])}>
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
                  Accepted answer: <b dangerouslySetInnerHTML={{ __html: acceptedHtml }} />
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
    const fsrs = !ok || prev?.fsrs || mode === 'recall'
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

// Where a set starts. A week left part-way reopens at its first question not yet answered; the earlier
// answers count.
function opening(course: CourseFile, mode: string, week: number | undefined, progress: ProgressFile) {
  // Taken once. Rebuilding after an answer drops that question and shows the next one as already checked.
  const queue = queueFor(course, mode, week, progress)
  let index = 0
  let results: Record<string, boolean> = {}
  if (mode === 'week') {
    const records = progress.courses[course.courseId]?.questions || {}
    const at = queue.findIndex((q) => !weekAnswer(records[q.id]))
    if (at > 0) {
      index = at
      results = Object.fromEntries(queue.slice(0, at).map((q) => [q.id, weekAnswer(records[q.id])!.correct]))
    }
  }
  return { queue, index, results }
}

function queueFor(course: CourseFile, mode: string, week: number | undefined, progress: ProgressFile): BankQuestion[] {
  if (mode === 'week' && week) return weekQuestions(course.questions, week)
  if (mode === 'recall') {
    // Progress is the bookmark: questions already answered in recall are skipped, and a finished pass starts over.
    const records = progress.courses[course.courseId]?.questions || {}
    const fresh = course.questions.filter((q) => !records[q.id]?.attempts.some((a) => a.mode === 'recall'))
    return (fresh.length ? fresh : course.questions).slice(0, RECALL_SET)
  }
  if (mode === 'missed') return stillWrong(course.questions, progress.courses[course.courseId]?.questions || {})
  return []
}

function modeTitle(mode: string, week?: number): string {
  if (mode === 'week') return `Week ${week}`
  if (mode === 'recall') return 'Quick recall'
  if (mode === 'missed') return 'Mistakes'
  return 'Practice'
}

// The picture's space is held from its real size, so the options below never move under a finger. A failed
// picture's box is sized by a blank drawing of the same shape; the slot around both is at least as tall as the
// message, so a short strip of a picture holds enough room for it too.
function Figure(props: { src: string; size?: [number, number]; sourceUrl: string }) {
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [width, height] = props.size || []
  if (failed) {
    return (
      <div class="fig">
        <div class="figure lost" role="alert">
          {width && <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true" />}
          <div>
            <b>Picture did not load</b>
            <button class="btn btn-s sm" type="button" data-action="retry-picture" onClick={() => { setAttempt(attempt + 1); setFailed(false) }}>Try again</button>
            <a class="lk-btn" href={props.sourceUrl} target="_blank" rel="noopener">
              <Icon name="link" small />
              Source PDF
            </a>
          </div>
        </div>
      </div>
    )
  }
  return <FigureImg src={`/${props.src}${attempt ? `?retry=${attempt}` : ''}`} size={props.size} onError={() => setFailed(true)} />
}

function Mistake(props: { courseId: string; question: BankQuestion }) {
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState<{ sent: boolean; text: string } | null>(null)
  const [sending, setSending] = useState(false)
  if (result?.sent) return <p class="s14 sent" role="status"><Icon name="check" small />{result.text}</p>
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
        setResult(reportResult(response ? response.status : null))
      }}
    >
      <div class="fld">
        <label for="note">What is wrong?</label>
        <textarea id="note" name="note" aria-describedby="note-public" required />
        <p id="note-public" class="s14 tx2">Your note is posted publicly on GitHub, so leave out your name and other personal details.</p>
      </div>
      <div class="row2">
        <button class="btn btn-s" type="button" onClick={() => setOpen(false)}>Cancel</button>
        <button class="btn btn-p" type="submit" disabled={sending}>{sending ? 'Sending…' : 'Send report'}</button>
      </div>
      {result && <p class="s14 tx2" role="status">{result.text}</p>}
    </form>
  )
}
