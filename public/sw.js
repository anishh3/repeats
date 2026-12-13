const CACHE = 'repeats-1'

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/')) return
  event.respondWith(fromCache(event, event.request, url))
})

async function fromCache(event, request, url) {
  const cache = await caches.open(CACHE)
  const cached = await cache.match(request) || await matchPage(cache, request, url)
  const asset = url.pathname.startsWith('/data/') || url.pathname.startsWith('/fonts/') || url.pathname.startsWith('/build/') || url.pathname === '/paper.css'
  if (asset && cached) {
    event.waitUntil(refresh(cache, request))
    return cached
  }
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

async function matchPage(cache, request, url) {
  if (request.mode !== 'navigate') return undefined
  return cache.match(url.origin + url.pathname)
}

async function refresh(cache, request) {
  try {
    const response = await fetch(request)
    if (response.ok) await cache.put(request, response.clone())
  } catch {
    // Offline. The cached copy stays.
  }
}
