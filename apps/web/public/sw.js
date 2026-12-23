/* Service worker de Plan & Lyrics: abrir la aplicación sin red tras una primera visita.
 * Guarda solo archivos de la propia aplicación y las tipografías. Nunca toca /api (datos). Las páginas públicas (/m, /cancionero)
 * se abren sin red con el mismo index.html; su contenido lo guarda la propia página en el dispositivo. */
// `sw-build.ts` escribe estos dos valores al compilar: así cada publicación cambia este archivo y el navegador la detecta.
const BUILD = 'dev'
const FILES = []
const PREFIX = 'pl-app-'
const APP = PREFIX + BUILD
const FONTS = 'pl-fonts-v1'
const KEEP = [APP, FONTS]

self.addEventListener('install', (event) => {
  // No se activa sola: la página avisa «Hay una versión nueva» y pide el cambio con SKIP_WAITING.
  // `addAll` guarda todo o nada: una versión con '/' está completa.
  event.waitUntil(caches.open(APP).then((cache) => cache.addAll([new Request('/', { cache: 'reload' }), ...FILES])))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(names.filter((name) => !KEEP.includes(name)).map((name) => caches.delete(name)))).then(() => self.clients.claim()))
})

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting()
})

// Avisos del servidor: {body, url}. Al tocarlo se abre el servicio.
self.addEventListener('push', (event) => {
  const data = event.data?.json() ?? {}
  event.waitUntil(self.registration.showNotification('Plan & Lyrics', { body: data.body, icon: '/icons/icon-192.png', data: { url: data.url } }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(self.clients.openWindow(event.notification.data?.url ?? '/'))
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) {
    if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') event.respondWith(staleWhileRevalidate(FONTS, request))
    return
  }
  if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(offlineShell))
    return
  }
  // Los archivos de /assets llevan hash en el nombre: nunca cambian y se guardaron todos al instalar.
  if (url.pathname.startsWith('/assets/')) event.respondWith(caches.match(request, { ignoreVary: true }).then((saved) => saved ?? fetch(request)))
  else event.respondWith(staleWhileRevalidate(APP, request))
})

/** La página de la versión completa más reciente, aunque todavía no haya tomado el control. */
const offlineShell = async () => {
  for (const name of (await caches.keys()).filter((key) => key.startsWith(PREFIX)).reverse()) {
    const shell = await (await caches.open(name)).match('/')
    if (shell) return shell
  }
  return Response.error()
}
const fetchAndPut = async (cache, request) => {
  const response = await fetch(request)
  if (response.ok) cache.put(request, response.clone())
  return response
}
const staleWhileRevalidate = async (name, request) => {
  const cache = await caches.open(name)
  const cached = await cache.match(request)
  const network = fetchAndPut(cache, request).catch(() => cached)
  return cached ?? network
}
