// The bank escapes punctuation so Markdown and KaTeX leave it literal.
// Display undoes that escape. An escaped backtick stays a character.

const ESCAPED = /\\([\\`*_$<>[\]])/g

export function fromMarkdown(text: string): string {
  return text
    .replace(ESCAPED, '$1')
    .replace(/^(\d+)\\([.)])/, '$1$2')
    .replace(/^\\([#+-])/, '$1')
}

// The bank writes a matrix in square brackets, one printed row per line. A list in program code can also
// run over lines, but has commas or quotes between its brackets.
const MATRIX = /\[([^[\],"'\n]+(?:\n[^[\],"'\n]+)+)\]/g

/** Takes text already escaped for HTML and draws each matrix in it as rows and columns between tall brackets. */
export function drawMatrices(html: string): string {
  return html.replace(MATRIX, (_, inside: string) => {
    const rows = inside.split('\n')
    const drawn = rows.map((row) => `<span>${row.trim().split(/ +/).map((n) => `<span>${n}</span>`).join('')}</span>`)
    return `<span class="mx" role="img" aria-label="Matrix: ${rows.join('; ')}">${drawn.join('')}</span>`
  })
}
