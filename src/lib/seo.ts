// What each page tells a search engine about itself.
export const SITE_NAME = 'Repeats'

type Course = { title: string; institute: string; runs: string[]; questionCount: number }

export type Meta = { title: string; description: string }

const plural = (n: number) => (n === 1 ? 'question' : 'questions')

// A run code such as noc18-mg14 names its year.
function from(course: Course): string {
  const years = [...new Set(course.runs.map((run) => `20${run.slice(3, 5)}`))].sort()
  return `${course.title} (${course.institute}, ${years.join(' and ')} ${years.length === 1 ? 'run' : 'runs'})`
}

export function homeMeta(courses: Course[]): Meta {
  const questions = courses.reduce((sum, course) => sum + course.questionCount, 0)
  return {
    title: `NPTEL past assignment questions and answers · ${SITE_NAME}`,
    description: `${questions} past NPTEL weekly assignment questions with accepted answers, from ${courses.length} courses. Free, no sign-in needed.`,
  }
}

export function courseLine(questions: number): string {
  return `${questions} past NPTEL assignment ${plural(questions)}`
}

export function courseMeta(course: Course): Meta {
  return {
    title: `NPTEL ${course.title}: past assignment questions`,
    description: `${courseLine(course.questionCount)} from ${from(course)}, week by week, with options and accepted answers. Free, no sign-in needed.`,
  }
}

export function weekMeta(course: Course, week: number, questions: number): Meta {
  return {
    title: `NPTEL Week ${week} assignment: ${course.title}`,
    description: `${questions} past ${plural(questions)} from Week ${week} of NPTEL's ${from(course)}, with options and accepted answers. Free, no sign-in needed.`,
  }
}

export function websiteLabel(site: URL) {
  return { '@context': 'https://schema.org', '@type': 'WebSite', name: SITE_NAME, url: new URL('/', site).href }
}

/** The path from the home page to this page, as [name, path] steps. */
export function breadcrumbLabel(site: URL, steps: [string, string][]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [[SITE_NAME, '/'], ...steps].map(([name, path], i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name,
      item: new URL(path, site).href,
    })),
  }
}
