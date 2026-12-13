import { render } from 'preact'
import { App } from './app'

const boot = JSON.parse(document.getElementById('repeats-boot')?.textContent || '{"screen":"missing"}')
const root = document.getElementById('app')
if (root) {
  root.replaceChildren()
  render(<App boot={boot} />, root)
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').then(async () => {
    await navigator.serviceWorker.ready
    const urls = [location.href, '/paper.css', '/build/app.js', '/favicon.svg', '/fonts/atkinson-next.woff2']
    if (boot.courseId) urls.push(`/data/${boot.courseId}.json`)
    if (boot.screen === 'search') urls.push('/data/index.json')
    if (boot.slug) {
      urls.push(`/c/${boot.slug}/practice`, `/c/${boot.slug}/mock`, `/c/${boot.slug}/result`)
      if (boot.courseId) {
        const course = await fetch(`/data/${boot.courseId}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
        const weeks = new Set<number>()
        for (const question of course?.questions || []) for (const run of question.runs || []) if (run.week) weeks.add(run.week)
        for (const week of weeks) urls.push(`/c/${boot.slug}/w/${week}`)
      }
    }
    await Promise.all(urls.map((url) => fetch(url).catch(() => {})))
  }).catch(() => {})
}
