import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

/** Registra la aplicación con una versión ya instalada y en espera. `cached` son los archivos de esa versión. */
async function start(cached: string[]) {
  vi.resetModules()
  vi.stubEnv('PROD', true)
  const registration = Object.assign(new EventTarget(), { waiting: Object.assign(new EventTarget(), { postMessage: vi.fn() }), installing: null, update: vi.fn(async () => {}) })
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { serviceWorker: Object.assign(new EventTarget(), { controller: {}, register: vi.fn(async () => registration) }) }))
  vi.stubGlobal('caches', { keys: async () => ['pl-app-vieja', 'pl-app-nueva', 'pl-fonts-v1'], open: async (name: string) => ({ match: async (url: string) => (name === 'pl-app-nueva' && cached.includes(new URL(url).pathname) ? new Response('') : undefined) }) })
  const pwa = await import('./pwa')
  pwa.registerServiceWorker()
  window.dispatchEvent(new Event('load'))
  return { registration, hook: renderHook(() => pwa.useUpdate()) }
}
beforeEach(() => { document.head.innerHTML = '<script type="module" src="/assets/index-actual.js"></script>' })
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); document.head.innerHTML = '' })

test('an old page is told that a new version is waiting', async () => {
  const { hook } = await start(['/assets/index-otra.js'])
  await waitFor(() => expect(hook.result.current.available).toBe(true))
})

test('a page that already loaded the new version is not told to update', async () => {
  const { hook, registration } = await start(['/assets/index-actual.js'])
  // La búsqueda al volver a la pantalla se conecta después de decidir el aviso.
  await waitFor(() => { document.dispatchEvent(new Event('visibilitychange')); expect(registration.update).toHaveBeenCalled() })
  await new Promise((done) => setTimeout(done, 20))
  expect(hook.result.current.available).toBe(false)
})
