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
    // The bank writes a lowered i as one character. The site's typeface and some screen readers handle it
    // badly, so it is drawn as a plain i set low.
    .replaceAll('ᵢ', '<sub>i</sub>')
    // A data-file question can only be answered with the file NPTEL links to. The bracket and full stop
    // the sentence puts after an address are not part of it.
    .replace(/https?:\/\/[^\s"'`]+[^\s"'`).,]/g, (url) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\n/g, '<br>')
    .replaceAll('\u0000', '`')
}

/** An option NPTEL prints as a picture, drawn at 0.65 of its file size so its print is near the page's text size. */
export function optionPicture(src: string, letter: string, size?: [number, number]): string {
  const dims = size ? ` width="${Math.round(size[0] * 0.65)}" height="${Math.round(size[1] * 0.65)}"` : ''
  return `<img class="optimg" src="/${src}"${dims} loading="lazy" alt="Option ${letter} picture">`
}

export function acceptedLabel(question: BankQuestion, sizes?: Record<string, [number, number]>): string {
  if (question.type === 'single' || question.type === 'multiple') {
    const ids = new Set(question.accepted as string[])
    return question.options
      .flatMap((o, i) => {
        if (!ids.has(o.id)) return []
        return o.image ? optionPicture(o.image, LETTERS[i], sizes?.[o.image]) : rich(o.text)
      })
      .join('; ')
  }
  return (question.accepted as Array<{ text?: string; value?: number; min?: number; max?: number }>)
    .map((a) => rich(a.text || (a.value !== undefined ? String(a.value) : `${a.min}–${a.max}`)))
    .join('; ')
}
