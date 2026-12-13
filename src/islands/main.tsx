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
    await Promise.all(urls.map((url) => fetch(url).catch(() => {})))
  }).catch(() => {})
}
