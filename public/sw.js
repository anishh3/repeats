const CACHE = 'repeats-1'

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/')) return
  event.respondWith(fromCache(event.request, url))
})

async function fromCache(request, url) {
  const cache = await caches.open(CACHE)
  const cached = await cache.match(request)
  const asset = url.pathname.startsWith('/data/') || url.pathname.startsWith('/fonts/') || url.pathname.startsWith('/build/') || url.pathname === '/paper.css'
  if (asset && cached) return cached
  try {
    const response = await fetch(request)
    if (response.ok) await cache.put(request, response.clone())
    return response
  } catch (error) {
    if (cached) return cached
    if (request.mode === 'navigate') {
      const home = await cache.match('/')
      if (home) return home
    }
    throw error
  }
}
