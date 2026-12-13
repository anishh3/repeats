export function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

export function slugsFor(courses: { courseId: string; title: string }[]): Map<string, string> {
  const used = new Map<string, string>()
  const slugs = new Map<string, string>()
  for (const course of courses) {
    let slug = slugify(course.title)
    if (used.has(slug) && used.get(slug) !== course.courseId) slug = `${slug}-${course.courseId}`
    if (used.has(slug)) throw new Error(`Two courses would share the page ${slug}`)
    used.set(slug, course.courseId)
    slugs.set(course.courseId, slug)
  }
  return slugs
}
