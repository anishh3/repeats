import { render } from 'preact'
import { configureAccounts, startAccounts } from '../lib/account'
import { App, prepare, type Boot } from './app'

const boot: Boot = JSON.parse(document.getElementById('repeats-boot')?.textContent || '{"screen":"missing"}')
configureAccounts(boot.accountJs)
const root = document.getElementById('app')
// The privacy page is plain server-drawn text; the app draws only its header, so the account shows there too.
const target = boot.screen === 'privacy' ? document.getElementById('site-head') : root
if (target) {
  // The server-drawn page stays up until progress and the course file are read, then is replaced in one step.
  prepare(boot).then((ready) => {
    // Before the first render, so a new student gets the first-open choice without the page flashing past.
    startAccounts()
    target.replaceChildren()
    render(<App boot={boot} ready={ready} />, target)
  })
}
