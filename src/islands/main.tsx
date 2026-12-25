import { render } from 'preact'
import { configureAccounts, startAccounts } from '../lib/account'
import { App, HOLD_MS, prepare, type Boot } from './app'

const boot: Boot = JSON.parse(document.getElementById('repeats-boot')?.textContent || '{"screen":"missing"}')
configureAccounts(boot.accountJs)
const root = document.getElementById('app')
// The privacy page is plain server-drawn text; the app draws only its header, so the account shows there too.
const target = boot.screen === 'privacy' ? document.getElementById('site-head') : root
if (target) {
  // The server-drawn page stays up until progress and the course file are read, then is replaced in one step.
  // Its buttons do nothing yet, so on a slow connection they stop looking ready.
  const waiting = setTimeout(() => {
    for (const button of target.querySelectorAll('button')) {
      button.disabled = true
      button.setAttribute('aria-busy', 'true')
    }
  }, HOLD_MS)
  prepare(boot).then((ready) => {
    clearTimeout(waiting)
    // Before the first render, so the account is known and the first-visit box does not vanish and come back.
    startAccounts()
    target.replaceChildren()
    render(<App boot={boot} ready={ready} />, target)
  })
}
