// 「即刻落槌」PWA App Shell + 藏品图标缓存
const APP_VERSION = 'v24'
const APP_CACHE = `gavel-app-${APP_VERSION}`
const RUNTIME_CACHE = `gavel-runtime-${APP_VERSION}`
const ICON_CACHE = 'gavel-item-icons-v6'
const ICON_PATH_MARKER = '/icons/items/'

const scopeUrl = new URL(self.registration.scope)
const appShellUrl = new URL('./', scopeUrl).href
const precacheUrls = [
  appShellUrl,
  new URL('manifest.webmanifest', scopeUrl).href,
  new URL('icons/pwa-192.png', scopeUrl).href,
  new URL('icons/pwa-512.png', scopeUrl).href,
  new URL('icons/apple-touch-icon.png', scopeUrl).href,
  new URL('favicon.svg', scopeUrl).href,
]

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(APP_CACHE)
    await cache.addAll(precacheUrls)

    const shellResponse = await fetch(appShellUrl, { cache: 'reload' })
    if (shellResponse.ok) {
      await cache.put(appShellUrl, shellResponse.clone())
      const html = await shellResponse.text()
      const assetPaths = [...html.matchAll(/(?:src|href)="([^"]*\/assets\/[^"]+)"/g)]
        .map((match) => match[1])
      const assetUrls = [...new Set(assetPaths)].map((path) => new URL(path, scopeUrl).href)
      await Promise.allSettled(assetUrls.map((url) => cache.add(url)))
    }
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([APP_CACHE, RUNTIME_CACHE, ICON_CACHE])
    const keys = await caches.keys()
    await Promise.all(
      keys
        .filter((key) => key.startsWith('gavel-') && !keep.has(key))
        .map((key) => caches.delete(key)),
    )
    await self.clients.claim()
  })())
})

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName)
  const cached = await cache.match(request, { ignoreSearch: true })
  if (cached) return cached
  const response = await fetch(request)
  if (response.ok) await cache.put(request, response.clone())
  return response
}

async function networkFirstNavigation(request) {
  const cache = await caches.open(APP_CACHE)
  try {
    const response = await fetch(request)
    if (response.ok) await cache.put(appShellUrl, response.clone())
    return response
  } catch {
    const fallback = await cache.match(appShellUrl, { ignoreSearch: true })
    if (fallback) return fallback
    throw new Error('offline and app shell is unavailable')
  }
}

function staleWhileRevalidate(event, request) {
  const update = (async () => {
    const cache = await caches.open(RUNTIME_CACHE)
    try {
      const response = await fetch(request)
      if (response.ok) await cache.put(request, response.clone())
      return response
    } catch {
      return cache.match(request, { ignoreSearch: true })
    }
  })()
  event.waitUntil(update.then(() => undefined).catch(() => undefined))
  return caches.match(request, { ignoreSearch: true }).then((cached) => cached || update)
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/admin/') || url.pathname.startsWith('/admin-api/')) return

  if (url.pathname.includes(ICON_PATH_MARKER)) {
    event.respondWith(cacheFirst(request, ICON_CACHE))
    return
  }

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request))
    return
  }

  const isStaticAsset =
    ['script', 'style', 'image', 'font', 'manifest'].includes(request.destination)
    || /\.(?:js|css|png|svg|webp|woff2?|webmanifest)$/.test(url.pathname)
  if (isStaticAsset) {
    event.respondWith(staleWhileRevalidate(event, request))
  }
})
