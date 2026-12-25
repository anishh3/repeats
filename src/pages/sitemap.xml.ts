import type { APIRoute } from 'astro'
import { loadCourses, weeksFor } from '../lib/catalog'

// Every page a search engine should list. Practice pages open empty and carry noindex, so they are left out.
export const GET: APIRoute = ({ site }) => {
  const paths = [
    '/',
    '/privacy',
    ...loadCourses().flatMap((course) => [
      `/c/${course.slug}`,
      ...weeksFor(course.courseId).map((week) => `/c/${course.slug}/w/${week}`),
    ]),
  ]
  const urls = paths.map((path) => `  <url><loc>${new URL(path, site).href}</loc></url>`).join('\n')
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
    { headers: { 'Content-Type': 'application/xml' } },
  )
}
