import { render } from 'preact'
import { App, prepare, type Boot } from './app'

const boot: Boot = JSON.parse(document.getElementById('repeats-boot')?.textContent || '{"screen":"missing"}')
const root = document.getElementById('app')
if (root) {
  // The server-drawn page stays up until progress and the course file are read, then is replaced in one step.
  prepare(boot).then((ready) => {
    root.replaceChildren()
    render(<App boot={boot} ready={ready} />, root)
  })
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').then(async () => {
    await navigator.serviceWorker.ready
    const stylesheet = document.querySelector('link[rel="stylesheet"]')?.getAttribute('href') || '/paper.css'
    const script = document.querySelector('script[type="module"][src*="/build/app.js"]')?.getAttribute('src') || '/build/app.js'
    const urls = [location.href, stylesheet, script, '/favicon.svg', '/fonts/atkinson-next.woff2', '/fonts/atkinson-mono.woff2']
    if (boot.slug && boot.courseId) {
      const cache = 'caches' in window ? await caches.open('repeats-1').catch(() => null) : null
      const cached = cache ? await cache.match(`/data/${boot.courseId}.json`) : null
      const course = cached
        ? await cached.json()
        : await fetch(`/data/${boot.courseId}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      const pages = [`/c/${boot.slug}/practice`, `/c/${boot.slug}/mock`, `/c/${boot.slug}/result`]
      const weeks = new Set<number>()
      for (const question of course?.questions || []) for (const run of question.runs || []) if (run.week) weeks.add(run.week)
      for (const week of weeks) pages.push(`/c/${boot.slug}/w/${week}`)
      for (const url of pages) {
        if (cache && await cache.match(url)) continue
        urls.push(url)
      }
    } else if (boot.courseId) {
      urls.push(`/data/${boot.courseId}.json`)
    }
    await Promise.all(urls.map((url) => fetch(url).catch(() => {})))
  }).catch(() => {})
}
