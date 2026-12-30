// Views shared by the app and by the pages as sent, so the app draws over the same markup and nothing moves
// when it starts. No hooks here: the build calls each component as a plain function (lib/html.ts).
import { weekAnswer, weekQuestions, weeksIn, type BankQuestion, type CourseFile, type QuestionRecord } from '../lib/modes'
import { acceptedLabel, LETTERS, optionPicture, rich } from '../lib/rich'
import { highlightParts } from '../lib/search'
import { courseLine } from '../lib/seo'

export const RECALL_SET = 10
const TINTS = ['lime', 'yellow', 'purple', 'coral', 'teal']

export type IndexCourse = {
  courseId: string
  title: string
  instructor: string
  institute: string
  discipline?: string
  runs: string[]
  questionCount: number
  verification?: string
  slug?: string
}

const ICON_PATHS = {
  back: 'M15 5l-7 7 7 7',
  close: 'M6 6l12 12M18 6L6 18',
  courses: 'M4 5.5A1.5 1.5 0 0 1 5.5 4H10l2 2h6.5A1.5 1.5 0 0 1 20 7.5v11a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5z',
  menu: 'M4 7h16M4 12h16M4 17h16',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  edit: 'M4 20l1.2-4.4L16 4.8a2 2 0 0 1 2.8 0l.4.4a2 2 0 0 1 0 2.8L8.4 18.8z',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16.5 16.5L21 21',
  repeated: 'M6 5v14M10 5v14M14 5v14M18 5v14M3.5 15.5l17-7',
  recall: 'M4 7a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM8 2.8h10a2 2 0 0 1 2 2V17',
  check: 'M5 12.5l4.5 4.5L19 7',
  warn: 'M12 3l9.5 17h-19zM12 10v4.5M12 17.5v.01',
  flag: 'M6 21V4h11l-2 4 2 4H6',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0',
  building: 'M4 20V6l8-3 8 3v14M3 20h18M10 20v-4h4v4M8 9h.01M12 9h.01M16 9h.01M8 13h.01M12 13h.01M16 13h.01',
  retry: 'M4 12a8 8 0 1 0 2.4-5.7M4 4v5h5',
  link: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
} as const

export type IconName = keyof typeof ICON_PATHS

export function Icon(props: { name: IconName; small?: boolean; className?: string }) {
  const cls = `${props.small ? 'ic sm' : 'ic'}${props.className ? ` ${props.className}` : ''}`
  return (
    <svg class={cls} viewBox="0 0 24 24" aria-hidden="true">
      <path d={ICON_PATHS[props.name]} />
    </svg>
  )
}

export function Logo() {
  return (
    <span class="logo">
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M4 3v14M8 3v14M12 3v14M16 3v14M2 13l16-6" />
      </svg>
    </span>
  )
}

export function Crumb(props: { href: string; label: string }) {
  return (
    <nav class="crumbs" aria-label="Breadcrumb">
      <a href={props.href}>
        <Icon name="back" small />
        {props.label}
      </a>
    </nav>
  )
}

export function daysUntil(iso: string, now = new Date()): number {
  const [y, m, d] = iso.split('-').map(Number)
  const exam = new Date(y, m - 1, d)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((exam.getTime() - today.getTime()) / 86400000)
}

export function formatDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
}

export function dayFromNow(days: number): string {
  const now = new Date()
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days)
  return at.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
}

export function count(n: number): string {
  return `${n} ${n === 1 ? 'question' : 'questions'}`
}

// The sign-up, sign-in and guest choice of a first visit: a box under the header, over a page that stays
// readable. ready is false in the page as sent, whose buttons do nothing until the app takes it over.
export function FirstChoiceBox(props: {
  ready?: boolean
  opening?: 'up' | 'in' | null
  problem?: string | null
  onStart?: (button: 'up' | 'in') => void
  onGuest?: () => void
  google?: preact.ComponentChildren
}) {
  const busy = Boolean(props.opening)
  return (
    <section class="ask" aria-labelledby="ask-h" data-ready={props.ready ? 'first-choice' : undefined}>
      <div class="in">
        <div>
          <h2 id="ask-h">Welcome to Repeats</h2>
          <p id="guest-note">No progress will be saved as a guest. Sign up to save it.</p>
        </div>
        <div class="acts">
          {props.google || (
            <>
              <button class="btn btn-p" type="button" disabled={busy} onClick={() => props.onStart?.('up')}>{props.opening === 'up' ? 'Opening Google…' : 'Sign up with Google'}</button>
              <button class="btn btn-s" type="button" disabled={busy} onClick={() => props.onStart?.('in')}>{props.opening === 'in' ? 'Opening Google…' : 'Sign in with Google'}</button>
              <button class="btn btn-s" type="button" aria-describedby="guest-note" onClick={props.onGuest}>Continue as guest</button>
            </>
          )}
        </div>
        {props.problem && <p class="acct-note" role="alert">{props.problem}</p>}
      </div>
    </section>
  )
}

export function GuestNote(props: { opening?: boolean; failed?: string | null; onSignUp?: () => void; google?: preact.ComponentChildren }) {
  // A div holds Google's button, which a paragraph cannot.
  if (props.google) {
    return (
      <div class="guest-bar guest-only">
        No progress will be saved as a guest. Sign up to save it.
        {props.google}
      </div>
    )
  }
  return (
    <p class="guest-bar guest-only">
      No progress will be saved as a guest. <button type="button" disabled={props.opening} onClick={props.onSignUp}>Sign up</button> to save it.
      {props.failed && <b role="alert"> {props.failed}</b>}
    </p>
  )
}

export function Hero(props: { two?: boolean; searching?: boolean; children?: preact.ComponentChildren }) {
  return (
    <section class={`hero${props.two ? ' two' : ''}${props.searching ? ' searching' : ''}`}>
      <div class="hero-t">
        <h1><span class="ln">NPTEL asks</span> <span class="ln"><span class="ul">the same questions</span>.</span> <span class="ln">Revise them first.</span></h1>
        <p class="lede">Past weekly assignment questions with NPTEL's accepted answers. Free.<span class="guest-only"> Sign in to save your progress.</span></p>
      </div>
      {props.children}
    </section>
  )
}

export function ListHead(props: { title: string; status: string }) {
  return (
    <div class="hd rule">
      <h2 id="all-h">{props.title}</h2>
      <span class="aside" aria-live="polite">[{props.status}]</span>
    </div>
  )
}

export function Hl(props: { text: string; q: string }) {
  return <>{highlightParts(props.text, props.q).map((part) => (part.hit ? <mark>{part.text}</mark> : part.text))}</>
}

function CourseCard(props: { course: IndexCourse; q: string; tint: string }) {
  const { course, q } = props
  return (
    <li>
      <a class={`cc t-${props.tint}`} href={`/c/${course.slug}`} data-course={course.slug}>
        <b class="cc-t"><Hl text={course.title} q={q} /></b>
        <span class="cc-tags">
          <span class="tag tint">{course.questionCount} questions</span>
          {course.runs.map((run) => <span class="tag ink"><Hl text={run} q={q} /></span>)}
        </span>
        <span class="cc-p"><Hl text={course.instructor} q={q} />, <Hl text={course.institute} q={q} /></span>
        <span class="go" aria-hidden="true"><Icon name="arrow" small /></span>
      </a>
    </li>
  )
}

/** all is every course in its listed order, which gives each card the same colour in any subset. */
export function CourseGrid(props: { courses: IndexCourse[]; all: IndexCourse[]; q: string }) {
  return (
    <ul class="cgrid" id="course-list">
      {props.courses.map((course) => <CourseCard course={course} q={props.q} tint={TINTS[props.all.indexOf(course) % TINTS.length]} />)}
    </ul>
  )
}

function runCodes(course: CourseFile): string[] {
  const codes = new Set<string>()
  for (const question of course.questions) for (const run of question.runs) codes.add(run.run)
  return [...codes].sort()
}

/** A course page below the header. children is the plan for today, which only a set exam date has. */
export function CourseBody(props: {
  course: CourseFile
  slug: string | undefined
  records: Record<string, QuestionRecord>
  examDate: string | null
  planned: Map<string, number>
  onDate?: () => void
  children?: preact.ComponentChildren
}) {
  const { course, slug, records, examDate } = props
  const examDays = examDate ? daysUntil(examDate) : null
  return (
    <>
      <section class="phead">
        <Crumb href="/" label="All courses" />
        <h1>{course.title}</h1>
        <p class="lede">{courseLine(course.questions.length)}</p>
        <div class="meta">
          <span><Icon name="user" small />{course.instructor}</span>
          <span><Icon name="building" small />{course.institute}</span>
          <span class="code">{runCodes(course).join(', ')} · ID {course.courseId}</span>
        </div>
      </section>

      <section class="top" aria-label="Exam date">
        {examDate ? (
          <div class="st">
            <span class="lb">Exam</span>
            <span class="v">
              {examDays === 0 ? 'Today' : examDays! < 0 ? 'Over' : `${examDays} ${examDays === 1 ? 'day' : 'days'} left`}
            </span>
            <span class="k">{examDays! < 0 ? `It was on ${formatDay(examDate)}` : formatDay(examDate)}</span>
            <button class="ed" type="button" aria-label="Change exam date" onClick={props.onDate}>
              <Icon name="edit" small />
            </button>
          </div>
        ) : (
          <div class="st empty">
            <span class="lb">Exam</span>
            <span class="v">When is your exam?</span>
            <button class="btn btn-s sm set" type="button" onClick={props.onDate}>
              Set date
            </button>
            <span class="k">Set it to get a plan for each day.</span>
          </div>
        )}
        {props.children}
      </section>

      <section aria-labelledby="modes-h">
        <div class="hd">
          <h2 id="modes-h">Practise</h2>
          <span class="aside">{course.questions.length} questions</span>
        </div>
        <div class="modes">
          <a class="md" href={`/c/${slug}/practice?mode=recall`} data-mode="recall">
            <span class="mi"><Icon name="recall" /></span>
            <b>Quick recall</b>
            <span class="d">See a question, recall the answer, check.</span>
            <span class="chip">{RECALL_SET} at a time</span>
          </a>
        </div>
      </section>

      <section aria-labelledby="weeks-h">
        <div class="hd">
          <h2 id="weeks-h">Weeks</h2>
          <span class="aside">Pick a week to practise it</span>
        </div>
        <ul class="weeks">
          {weeksIn(course.questions).map((week) => {
            const asked = weekQuestions(course.questions, week)
            const open = asked.filter((q) => !weekAnswer(records[q.id]))
            const done = asked.length - open.length
            const days = open.flatMap((q) => props.planned.get(q.id) ?? [])
            const planned = days.length > 0 ? Math.max(...days) : null
            return (
              <li>
                <a class="wk" href={`/c/${slug}/w/${week}`} data-mode="week" data-week={week}>
                  <span class="l">Week {week}</span>
                  <span class="n">
                    {done === asked.length ? (
                      <><Icon name="check" small /> Done</>
                    ) : done > 0 ? (
                      `${done} of ${asked.length} done`
                    ) : (
                      `${asked.length} questions`
                    )}
                  </span>
                  {planned !== null && <span class={planned === 0 ? 'on now' : 'on'}>{planned === 0 ? 'Today' : dayFromNow(planned)}</span>}
                </a>
              </li>
            )
          })}
        </ul>
      </section>
      <p class="license">
        {course.verification === 'hand-checked' ? 'Accepted answers were also checked by a person.' : 'Accepted answers were read from NPTEL’s assignment pages.'}{' '}
        Questions are NPTEL's, shared under CC BY-NC-SA 4.0.
      </p>
    </>
  )
}

type Options = BankQuestion['options']

function optionHtml(option: Options[number], i: number, sizes?: Record<string, [number, number]>): string {
  return option.image ? optionPicture(option.image, LETTERS[i], sizes?.[option.image]) : rich(option.text)
}

/** The options as Quick recall and the question list show them: to read, not to press. */
export function ReadOptions(props: { options: Options; imageSizes?: Record<string, [number, number]> }) {
  return (
    <ul class="ro" aria-label="Options">
      {props.options.map((option, i) => (
        <li key={option.id}>
          <span class="dot" aria-hidden="true">{LETTERS[i]}</span>
          <span dangerouslySetInnerHTML={{ __html: optionHtml(option, i, props.imageSizes) }} />
        </li>
      ))}
    </ul>
  )
}

export function FigureImg(props: { src: string; size?: [number, number]; onError?: () => void }) {
  const [width, height] = props.size || []
  return (
    <div class="fig">
      <img class="figure" src={props.src} width={width} height={height} alt="Figure from the NPTEL assignment" onError={props.onError} />
    </div>
  )
}

/** A question's stem, pictures and, unless options is false, its option buttons. */
export function QuestionFace(props: {
  question: BankQuestion
  figure: (src: string) => preact.ComponentChildren
  imageSizes?: Record<string, [number, number]>
  options: boolean
  picked: string[]
  checked: boolean
  onChoose?: (optionId: string) => void
}) {
  const { question, picked, checked } = props
  const want = new Set(question.accepted as string[])
  return (
    <>
      <p class="stem" dangerouslySetInnerHTML={{ __html: rich(question.stem) }} />
      {question.images.map(props.figure)}
      {props.options && (
        <div class="opts" role="group" aria-label="Options">
          {question.options.map((option, i) => {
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
                onClick={() => props.onChoose?.(option.id)}
              >
                <span class="dot" aria-hidden="true">
                  {isRightOpt ? <Icon name="check" /> : isWrongPick ? <Icon name="close" /> : LETTERS[i]}
                </span>
                <span class="txt" dangerouslySetInnerHTML={{ __html: optionHtml(option, i, props.imageSizes) }} />
                {isRightOpt && <span class="tag">Accepted answer</span>}
                {isWrongPick && <span class="tag">Your answer</span>}
              </button>
            )
          })}
        </div>
      )}
    </>
  )
}

export function KeysHint(props: { recall?: boolean; options: number; multiple?: boolean }) {
  return (
    <p class="keys wide-only" aria-hidden="true">
      {props.recall ? (
        <span><kbd>Enter</kbd> show the answer</span>
      ) : (
        <>
          <span><kbd>A</kbd>–<kbd>{LETTERS[props.options - 1]}</kbd> pick an option</span>
          {props.multiple && <span><kbd>Enter</kbd> check</span>}
        </>
      )}
    </p>
  )
}

/** Every question of a week in a closed list, each with its answer behind Show answer. */
export function WeekList(props: { questions: BankQuestion[]; week: number; imageSizes?: Record<string, [number, number]> }) {
  const n = props.questions.length
  // Drawn after #app, so the app never rebuilds it: redrawing a long week held up slow phones, and an
  // answer a student has opened stays open.
  return (
    <div class="week-all">
    <details class="wlist">
      <summary>
        <h2>{n === 1 ? 'The 1 question' : `All ${n} questions`} of Week {props.week}</h2>
      </summary>
      <ol class="wl">
        {props.questions.map((question) => (
          <li key={question.id}>
            <p class="q" dangerouslySetInnerHTML={{ __html: rich(question.stem) }} />
            {question.images.map((src) => {
              const [width, height] = props.imageSizes?.[src] || []
              return <img src={`/${src}`} width={width} height={height} loading="lazy" alt="Figure from the NPTEL assignment" />
            })}
            <ReadOptions options={question.options} imageSizes={props.imageSizes} />
            <details class="ans">
              <summary>Show answer</summary>
              <p>Accepted answer: <b dangerouslySetInnerHTML={{ __html: acceptedLabel(question, props.imageSizes) }} /></p>
            </details>
          </li>
        ))}
      </ol>
      <p class="wl-lic">Questions are NPTEL's, shared under CC BY-NC-SA 4.0.</p>
    </details>
    </div>
  )
}

/** A week page below the header, as a first visit sees it: the first question. */
export function WeekStart(props: {
  course: CourseFile
  week: number
  imageSizes: Record<string, [number, number]>
}) {
  const { course, week } = props
  const questions = weekQuestions(course.questions, week)
  const question = questions[0]
  return (
    <>
      <div class="prog" role="progressbar" aria-label="Progress through this set" aria-valuemin={0} aria-valuemax={100} aria-valuenow={0}>
        <i style="width:0%" />
      </div>
      <main id="main" class="pg narrow study">
        <h1 class="sr-only">Week {week}, {course.title}</h1>
        <article class="qcard as-sent" tabIndex={-1} aria-label={`Question 1 of ${questions.length}`}>
          <QuestionFace
            question={question}
            options
            picked={[]}
            checked={false}
            figure={(src) => <FigureImg src={`/${src}`} size={props.imageSizes[src]} />}
            imageSizes={props.imageSizes}
          />
          <KeysHint options={question.options.length} multiple={question.type !== 'single'} />
        </article>
      </main>
    </>
  )
}
