export type SearchableCourse = {
  courseId: string
  title: string
  instructor: string
  institute: string
  discipline?: string
  runs?: string[]
}

export type Part = { text: string; hit: boolean }

// Same length as the input, so a match position in the folded text is a position in the original.
// Accents fold to their base letter; anything that is not a letter or digit becomes a space,
// which makes "noc20-cs35", "noc20_cs35" and "noc20 cs35" the same words.
function fold(text: string): string {
  let out = ''
  for (const ch of text) {
    const base = ch.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    const one = base.length > 0 ? base[0] : ch.toLowerCase()
    out += /[\p{L}\p{N}]/u.test(one) ? one.repeat(ch.length) : ' '.repeat(ch.length)
  }
  return out
}

export function queryWords(query: string): string[] {
  return fold(query).split(' ').filter(Boolean)
}

function fieldsOf(course: SearchableCourse): string[] {
  return [course.title, course.instructor, course.institute, course.discipline || '', course.courseId, ...(course.runs || [])]
}

/** Every word of the query must appear somewhere in the course's name, professor, institute, discipline or codes. */
export function courseMatches(course: SearchableCourse, query: string): boolean {
  const words = queryWords(query)
  if (words.length === 0) return true
  const spaced = fieldsOf(course).map(fold).join(' | ')
  const joined = spaced.replace(/ /g, '')
  return words.every((word) => spaced.includes(word) || joined.includes(word))
}

export function searchCourses<T extends SearchableCourse>(courses: T[], query: string): T[] {
  return courses.filter((course) => courseMatches(course, query))
}

/** Split text into runs so the words a student typed can be marked where they appear. */
export function highlightParts(text: string, query: string): Part[] {
  const words = queryWords(query)
  if (words.length === 0 || !text) return [{ text, hit: false }]
  const folded = fold(text)
  const marks = new Array<boolean>(text.length).fill(false)
  for (const word of words) {
    let from = folded.indexOf(word)
    while (from !== -1) {
      for (let i = from; i < from + word.length; i++) marks[i] = true
      from = folded.indexOf(word, from + word.length)
    }
  }
  const parts: Part[] = []
  for (let i = 0; i < text.length; i++) {
    const last = parts[parts.length - 1]
    if (last && last.hit === marks[i]) last.text += text[i]
    else parts.push({ text: text[i], hit: marks[i] })
  }
  return parts
}
