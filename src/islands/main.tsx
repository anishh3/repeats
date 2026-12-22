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
