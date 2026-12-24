import { Fragment } from 'preact'

// Writes a preact tree as HTML at build time, so a page as sent holds the same markup the app draws over it.
// Only for views without hooks: a component is called as a plain function.
const VOID = new Set(['br', 'hr', 'img', 'input', 'link', 'meta'])
const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
const escape = (text: string) => text.replace(/[&<>"]/g, (c) => ENTITIES[c])

type Node = { type: string | ((props: object) => unknown); props: Record<string, any> }

export function toHtml(node: unknown): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (Array.isArray(node)) return node.map(toHtml).join('')
  if (typeof node !== 'object') return escape(String(node))
  const { type, props } = node as Node
  if (typeof type === 'function') return toHtml(type === (Fragment as unknown) ? props.children : type(props))
  let out = `<${type}`
  for (const [name, value] of Object.entries(props)) {
    if (name === 'children' || name === 'ref' || name === 'dangerouslySetInnerHTML') continue
    if (value === null || value === undefined || typeof value === 'function') continue
    // aria- and data- attributes keep "false"; a false HTML attribute such as disabled is left out.
    const spelled = name.includes('-')
    if (value === false && !spelled) continue
    out += value === true && !spelled ? ` ${name.toLowerCase()}` : ` ${name.toLowerCase()}="${escape(String(value))}"`
  }
  out += '>'
  if (VOID.has(type)) return out
  const inner = props.dangerouslySetInnerHTML ? String(props.dangerouslySetInnerHTML.__html) : toHtml(props.children)
  return `${out}${inner}</${type}>`
}
