import assert from 'node:assert/strict'
import test from 'node:test'
import { h } from 'preact'
import { toHtml } from './html.ts'

// User's ask: the pages as sent hold the questions. An option that is an HTML tag, as in the bank's
// Modern Application Development course, has to arrive as words and not as an element.
test('words that look like markup stay words in a page as sent', () => {
  const View = () => h('li', { title: 'say "<a>"', 'aria-pressed': false, disabled: false }, '<a> & <br>')
  assert.equal(
    toHtml(h(View, {})),
    '<li title="say &quot;&lt;a&gt;&quot;" aria-pressed="false">&lt;a&gt; &amp; &lt;br&gt;</li>',
  )
})
