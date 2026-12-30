// Records the live site as a guest: one clip per step in assets/footage, and the pointer's path in cursor.js.
// CHROME=<path to Chrome> node record.mjs
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'

const SITE = 'https://repeats-zbve.vercel.app'
const COURSE = `${SITE}/c/problem-solving-through-programming-in-c`
// Week 1 in order. Questions 2 and 5 are answered wrong on purpose, so there is something to retry.
const ANSWERS = ['a', 'b', 'b', 'c', 'a', 'b', 'b', 'd', 'c', 'b']
const DAYS_TO_EXAM = 17
const FPS = 30
const OUT = fileURLToPath(new URL('assets/footage/', import.meta.url))
const CHROME = process.env.CHROME || {
  win32: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
}[process.platform] || '/usr/bin/google-chrome'

// A sharp screenshot takes about 80 ms, too slow for 30 a second. So the page and the pointer run SLOW times
// slower than life, and every time below is in seconds of the finished clip.
const SLOW = 4
let slow = SLOW
let clock = { at: 0, real: performance.now() }
const now = () => clock.at + (performance.now() - clock.real) / 1000 / slow
const wait = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000 * slow))

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--lang=en-GB', '--hide-scrollbars'],
  defaultViewport: null,
})
const [page] = await browser.pages()
const devtools = await page.createCDPSession()
// Under 900 px the site keeps the search results and the answer bar in view without scrolling. Set on the session
// that takes the screenshots: one that did not set the pixel ratio itself gets them at 1x.
await devtools.send('Emulation.setDeviceMetricsOverride', { width: 880, height: 550, deviceScaleFactor: 2, mobile: false })
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }])
await devtools.send('Animation.enable')

async function setSlow(factor) {
  clock = { at: now(), real: performance.now() }
  slow = factor
  await devtools.send('Animation.setPlaybackRate', { playbackRate: 1 / factor })
}

async function open(url) {
  await page.goto(url, { waitUntil: 'networkidle0' })
  await page.evaluate(() => document.fonts.ready)
  await setSlow(slow)
}

// Input that arrives while Chrome takes a 2x screenshot lands at the wrong place, so the two take turns.
let last = Promise.resolve()
const inTurn = (job) => (last = last.then(job))

const pointer = { x: 700, y: 620 }
const log = {}
let take = null

async function clip(name, act) {
  take = { start: now(), shots: [], moves: [], clicks: [] }
  const mine = take
  let rolling = true
  const camera = (async () => {
    while (rolling) {
      await inTurn(async () => {
        const before = now()
        const { data } = await devtools.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })
        mine.shots.push({ t: (before + now()) / 2 - mine.start, png: Buffer.from(data, 'base64') })
      })
    }
  })()
  const from = { ...pointer }
  await act()
  const length = now() - mine.start
  rolling = false
  await camera
  await encode(name, mine.shots, length)
  log[name] = { length: round(length), from, moves: mine.moves, clicks: mine.clicks }
  console.log(name, `${length.toFixed(2)} s`, `${(mine.shots.length / length).toFixed(0)} shots a second`)
}

function encode(name, shots, length) {
  const ffmpeg = spawn('ffmpeg', [
    '-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-g', String(FPS), '-movflags', '+faststart',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', `${OUT}${name}.mp4`,
  ], { stdio: ['pipe', 'inherit', 'inherit'] })
  const done = new Promise((resolve, reject) => {
    ffmpeg.on('error', reject)
    ffmpeg.on('exit', (code) => (code ? reject(new Error(`ffmpeg ended with ${code}`)) : resolve()))
  })
  let shot = 0
  for (let frame = 0; frame < Math.round(length * FPS); frame++) {
    while (shot + 1 < shots.length && shots[shot + 1].t <= (frame + 0.5) / FPS) shot++
    ffmpeg.stdin.write(shots[shot].png)
  }
  ffmpeg.stdin.end()
  return done
}

const round = (n) => Math.round(n * 1000) / 1000
// The same curves as GSAP's power2.inOut and sine.inOut, which draw the pointer in index.html.
const alongX = (p) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2)
const alongY = (p) => (1 - Math.cos(Math.PI * p)) / 2

/** Finds a control by its words, or by a selector when find starts with a dot or a hash. */
async function spot(find, across = 0.5) {
  const box = await page.evaluate((find) => {
    const el = /^[.#]/.test(find)
      ? document.querySelector(find)
      : [...document.querySelectorAll('button, a')].find((e) => e.textContent.trim().startsWith(find) && e.offsetParent)
    if (!el) return null
    const { x, y, width, height } = el.getBoundingClientRect()
    return { x, y, width, height }
  }, find)
  if (!box) throw new Error(`Not on the page: ${find}`)
  return { x: box.x + box.width * across, y: box.y + box.height * 0.55 }
}

async function moveTo(find, seconds, across) {
  const to = await spot(find, across)
  const from = { ...pointer }
  const start = now()
  take.moves.push({ t: round(start - take.start), d: seconds, x: round(to.x), y: round(to.y) })
  for (let p = 0; p < 1; ) {
    p = Math.min(1, (now() - start) / seconds)
    pointer.x = from.x + (to.x - from.x) * alongX(p)
    pointer.y = from.y + (to.y - from.y) * alongY(p)
    await inTurn(() => page.mouse.move(pointer.x, pointer.y))
  }
}

async function click() {
  await inTurn(() => page.mouse.down())
  take.clicks.push(round(now() - take.start))
  await wait(0.08)
  await inTurn(() => page.mouse.up())
}

const press = (key) => inTurn(() => page.keyboard.press(key))

async function type(words, perSecond) {
  // At life speed, so the caret blinks as it does for a student.
  await setSlow(1)
  for (const key of words) {
    await press(key)
    await wait(1 / perSecond)
  }
  await setSlow(SLOW)
}

async function scrollTo(top, seconds) {
  const from = await page.evaluate(() => scrollY)
  const start = now()
  for (let p = 0; p < 1; ) {
    p = Math.min(1, (now() - start) / seconds)
    await inTurn(() => page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), from + (top - from) * alongX(p)))
  }
}

mkdirSync(OUT, { recursive: true })

await open(SITE)
await clip('find', async () => {
  await wait(1.6)
  await moveTo('Continue as guest', 0.9)
  await wait(0.15)
  await click()
  await wait(0.5)
  await moveTo('#q', 0.6, 0.3)
  await click()
  await wait(0.2)
  await type('programming', 14)
  // The slowed page would make the caret flicker from here on.
  await page.addStyleTag({ content: '#q { caret-color: transparent }' })
  await wait(0.9)
  await moveTo('.cc', 0.7, 0.55)
  await wait(0.35)
  await click()
})

await open(COURSE)
await clip('date', async () => {
  await wait(1)
  await moveTo('Set date', 0.8)
  await wait(0.1)
  await click()
  await wait(0.45)
  await moveTo('#exam-date', 0.5, 0.06)
  await click()
  await wait(0.1)
  const exam = new Date(Date.now() + DAYS_TO_EXAM * 86400000)
  await type(exam.toLocaleDateString('en-GB').replaceAll('/', ''), 12)
  await wait(0.35)
  await moveTo('Save date', 0.5)
  await click()
  await wait(0.7)
  await scrollTo(464, 1.1)
  await wait(2.1)
  await scrollTo(200, 0.7)
  await moveTo('Start', 0.6)
  await wait(0.2)
  await click()
})

await open(`${COURSE}/w/1`)
await clip('answer', async () => {
  await wait(0.9)
  await moveTo('.opt:nth-child(1)', 0.7, 0.35)
  await wait(0.25)
  await click()
  await wait(1.7)
  await moveTo('Next question', 0.6)
  await click()
  await wait(1.5)
  await moveTo('.opt:nth-child(2)', 0.6, 0.35)
  await wait(0.25)
  await click()
  await wait(2.4)
  await moveTo('Next question', 0.6)
  await click()
  await wait(0.45)
  for (const [i, letter] of ANSWERS.slice(2).entries()) {
    await press(letter)
    await wait(0.27)
    if (i < ANSWERS.length - 3) {
      await press('Enter')
      await wait(0.27)
    }
  }
  await moveTo('See how you did', 0.3)
  await click()
  await wait(0.05)
})

await clip('missed', async () => {
  await wait(2.7)
  await moveTo('Retry the', 0.7)
  await wait(0.2)
  await click()
  await wait(0.8)
  await moveTo('.opt:nth-child(1)', 0.7, 0.35)
  await wait(0.15)
  await click()
  await wait(1.7)
})

await open(COURSE)
await page.evaluate(() => window.scrollTo({ top: 360, behavior: 'instant' }))
await clip('course', async () => {
  await wait(0.5)
  await moveTo('.md', 0.7, 0.4)
  await wait(0.2)
  await click()
})

await open(`${COURSE}/practice?mode=recall`)
await clip('recall', async () => {
  await wait(1.5)
  await moveTo('Show answer', 0.6)
  await wait(0.1)
  await click()
  await wait(1.3)
  await moveTo('I knew it', 0.5)
  await wait(0.15)
  await click()
  await wait(1)
})

writeFileSync(`${OUT}cursor.js`, `window.FOOTAGE = ${JSON.stringify(log, null, 1)}\n`)
await browser.close()
