const CACHE_NAME = 'doce-shell-v5'
const APP_SHELL = new URL('./', self.location)
const INDEX_URL = new URL('./index.html', self.location)

async function precacheBuiltShell() {
  const cache = await caches.open(CACHE_NAME)
  const indexResponse = await fetch(INDEX_URL, { cache: 'reload' })
  if (!indexResponse.ok) throw new Error('Unable to cache the app shell')

  const html = await indexResponse.clone().text()
  const entryUrls = new Set()
  for (const match of html.matchAll(/<(?:script|link)\b[^>]+(?:src|href)="([^"]+)"/g)) {
    const url = new URL(match[1], INDEX_URL)
    if (url.origin === self.location.origin) entryUrls.add(url.href)
  }

  await cache.put(INDEX_URL.href, indexResponse)
  await cache.put(APP_SHELL.href, new Response(html, { headers: { 'content-type': 'text/html' } }))

  for (const entryUrl of entryUrls) {
    const response = await fetch(entryUrl)
    if (!response.ok) continue
    const copy = response.clone()
    await cache.put(entryUrl, response)

    if (new URL(entryUrl).pathname.endsWith('.css')) {
      const css = await copy.text()
      for (const match of css.matchAll(/url\((['"]?)([^'")]+)\1\)/g)) {
        if (match[2].startsWith('data:')) continue
        const fontUrl = new URL(match[2], entryUrl)
        if (fontUrl.origin !== self.location.origin) continue
        const fontResponse = await fetch(fontUrl.href)
        if (fontResponse.ok) await cache.put(fontUrl.href, fontResponse)
      }
    }
  }

  const audioUrls = [
    'noche.ogg',
    'noche.mp3',
    'medianoche.ogg',
    'medianoche.mp3',
  ].map((file) => new URL(`./audio/${file}`, APP_SHELL).href)
  await Promise.all(
    audioUrls.map(async (audioUrl) => {
      const response = await fetch(audioUrl)
      if (response.ok) await cache.put(audioUrl, response)
    }),
  )

  const artworkUrl = new URL('./art/uvas-principales.jpg', APP_SHELL).href
  const artworkResponse = await fetch(artworkUrl)
  if (artworkResponse.ok) await cache.put(artworkUrl, artworkResponse)
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheBuiltShell())
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone()
          void caches.open(CACHE_NAME).then((cache) => cache.put(INDEX_URL.href, copy))
          return response
        })
        .catch(
          async () =>
            (await caches.match(INDEX_URL.href)) ||
            (await caches.match(APP_SHELL.href)) ||
            Response.error(),
        ),
    )
    return
  }

  event.respondWith(
    caches.match(request, { ignoreVary: true }).then(
      (cached) =>
        cached ||
        fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone()
            void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy))
          }
          return response
        }),
    ),
  )
})
