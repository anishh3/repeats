// The bank escapes punctuation so Markdown and KaTeX leave it literal.
// Display undoes that escape. An escaped backtick stays a character.

const ESCAPED = /\\([\\`*_$<>[\]])/g

export function fromMarkdown(text: string): string {
  return text
    .replace(ESCAPED, '$1')
    .replace(/^(\d+)\\([.)])/, '$1$2')
    .replace(/^\\([#+-])/, '$1')
}
