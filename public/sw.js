// Earlier versions of Repeats registered a worker here that cached pages. Browsers that still hold it
// fetch this file, which empties every cache and removes the worker, so nothing is served from a cache again.
self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
      .then(() => self.registration.unregister()),
  )
})
