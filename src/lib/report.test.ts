import assert from 'node:assert/strict'
import test from 'node:test'
import { reportResult } from './report.ts'

// Intent: the UX audit fixes ask that mistake-report messages fit the cause. 503 is what api/issue.js
// answers when the site has nowhere to file reports; null means the request never arrived.

test('each way a report can end has its own message', () => {
  assert.deepEqual(reportResult(201), { sent: true, text: 'Thanks, your report was sent.' })
  assert.deepEqual(reportResult(null), { sent: false, text: 'Could not send. Check your connection and try again.' })
  assert.deepEqual(reportResult(503), { sent: false, text: 'Reports are not switched on for this site, so nothing was sent.' })
  assert.deepEqual(reportResult(502), { sent: false, text: 'The report could not be filed. Try again later.' })
})
