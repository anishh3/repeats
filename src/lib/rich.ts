import { drawMatrices, fromMarkdown } from './markdown.ts'
import type { BankQuestion } from './modes'

export const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F']

/** A stem's own words: what follows the shared text, each part of which ends in a blank line. */
export function ownWords(stem: string): string {
  return stem.split('\n\n').at(-1)!
}

/** A bank text as safe HTML. */
export function rich(text: string): string {
  const held = text.replace(/\\`/g, '\u0000')
  const escaped = fromMarkdown(held).replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'))
  return drawMatrices(escaped)
    // A data-file question can only be answered with the file NPTEL links to. The bracket and full stop
    // the sentence puts after an address are not part of it.
    .replace(/https?:\/\/[^\s"'`]+[^\s"'`).,]/g, (url) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\n/g, '<br>')
    .replaceAll('\u0000', '`')
}

export function acceptedLabel(question: BankQuestion): string {
  if (question.type === 'single' || question.type === 'multiple') {
    const ids = new Set(question.accepted as string[])
    return question.options.filter((o) => ids.has(o.id)).map((o) => rich(o.text)).join('; ')
  }
  return (question.accepted as Array<{ text?: string; value?: number; min?: number; max?: number }>)
    .map((a) => rich(a.text || (a.value !== undefined ? String(a.value) : `${a.min}–${a.max}`)))
    .join('; ')
}
