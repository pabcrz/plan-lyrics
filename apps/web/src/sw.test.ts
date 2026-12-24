// @vitest-environment node
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { expect, test } from 'vitest'
import { stampServiceWorker } from '../sw-build'

const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
const ORIGIN = 'https://ejemplo.test'
const path = (request: string | { url: string }) => new URL(typeof request === 'string' ? request : request.url, ORIGIN).pathname

/** El almacenamiento del dispositivo y un servidor con la versión publicada; cada `worker` es una versión del service worker. */
function device() {
  const stores = new Map<string, Map<string, Response>>()
  const server = { online: true, files: {} as Record<string, string> }
  const fetcher = async (request: string | { url: string }) => {
    if (!server.online) throw new TypeError('sin red')
    const body = server.files[path(request)]
    return new Response(body ?? '', { status: body === undefined ? 404 : 200 })
  }
  const open = async (name: string) => {
    const store = stores.get(name) ?? new Map<string, Response>()
    stores.set(name, store)
    return {
      match: async (request: string | { url: string }) => store.get(path(request))?.clone(),
      put: async (request: string | { url: string }, response: Response) => { store.set(path(request), response) },
      addAll: async (requests: Array<string | { url: string }>) => {
        const all = await Promise.all(requests.map(async (request) => [path(request), await fetcher(request)] as const))
        if (all.some(([, response]) => !response.ok)) throw new TypeError('falta un archivo')
        for (const [key, response] of all) store.set(key, response)
      },
    }
  }
  const caches = {
    open, keys: async () => [...stores.keys()], delete: async (name: string) => stores.delete(name),
    match: async (request: string | { url: string }) => { for (const name of stores.keys()) { const hit = await (await open(name)).match(request); if (hit) return hit } return undefined },
  }
  const publish = (version: string) => {
    const files = [`assets/index-${version}.js`, `assets/lazy-${version}.js`]
    server.files = { '/': `index ${version}`, ...Object.fromEntries(files.map((file) => [`/${file}`, `${file} listo`])) }
    const listeners: Record<string, (event: object) => void> = {}
    const self = { addEventListener: (type: string, listener: (event: object) => void) => { listeners[type] = listener }, location: { origin: ORIGIN }, clients: { claim: async () => {} }, skipWaiting: () => {} }
    class LocalRequest { url: string; constructor(url: string) { this.url = new URL(url, ORIGIN).href } }
    runInNewContext(stampServiceWorker(source, files, server.files['/']!), { self, caches, fetch: fetcher, URL, Request: LocalRequest })
    const settle = async (type: string) => { let work: Promise<unknown> | undefined; listeners[type]!({ waitUntil: (promise: Promise<unknown>) => { work = promise } }); await work }
    return {
      install: () => settle('install'), activate: () => settle('activate'),
      get: async (url: string, mode = 'no-cors') => {
        let answer: Promise<Response> | undefined
        listeners.fetch!({ request: { method: 'GET', url: ORIGIN + url, mode }, respondWith: (promise: Promise<Response>) => { answer = promise } })
        return (await answer)?.text()
      },
    }
  }
  return { server, stores, publish }
}

test('after a single visit the page and every file of the build open without network', async () => {
  const { server, publish } = device()
  const worker = publish('v1')
  await worker.install()
  await worker.activate()
  server.online = false
  expect(await worker.get('/servicios/1', 'navigate')).toBe('index v1')
  expect(await worker.get('/assets/index-v1.js')).toBe('assets/index-v1.js listo')
  expect(await worker.get('/assets/lazy-v1.js')).toBe('assets/lazy-v1.js listo')
})

test('the icons and other static files seen with network open again without it', async () => {
  const { server, publish } = device()
  const worker = publish('v1')
  await worker.install()
  server.files['/icons/icon.svg'] = 'icono'
  expect(await worker.get('/icons/icon.svg')).toBe('icono')
  server.online = false
  expect(await worker.get('/icons/icon.svg')).toBe('icono')
})

test('once a new version is installed, it is the one that opens without network, even before it takes over', async () => {
  const { server, publish } = device()
  const first = publish('v1')
  await first.install()
  await first.activate()
  await publish('v2').install()
  server.online = false
  expect(await first.get('/', 'navigate')).toBe('index v2')
  expect(await first.get('/assets/lazy-v2.js')).toBe('assets/lazy-v2.js listo')
})

test('a version that could not be installed whole never replaces the one that works', async () => {
  const { server, publish } = device()
  const first = publish('v1')
  await first.install()
  await first.activate()
  const broken = publish('v2')
  delete server.files['/assets/lazy-v2.js']
  await expect(broken.install()).rejects.toThrow()
  server.online = false
  expect(await first.get('/', 'navigate')).toBe('index v1')
})

test('taking over deletes the files of earlier versions, including the caches of the first service worker', async () => {
  const { stores, publish } = device()
  stores.set('pl-assets-v1', new Map())
  stores.set('pl-shell-v1', new Map())
  await publish('v1').install()
  const second = publish('v2')
  await second.install()
  await second.activate()
  expect([...stores.keys()]).toHaveLength(1)
  expect(await second.get('/', 'navigate')).toBe('index v2')
})

test('each build changes the service worker, so the browser finds out; the same build does not', () => {
  const stamped = stampServiceWorker(source, ['assets/a-1.js'], '<html>')
  expect(stampServiceWorker(source, ['assets/a-1.js'], '<html>')).toBe(stamped)
  expect(stampServiceWorker(source, ['assets/a-2.js'], '<html>')).not.toBe(stamped)
  expect(stampServiceWorker(source, ['assets/a-1.js'], '<html lang="es">')).not.toBe(stamped)
  expect(() => stampServiceWorker('sin marcas', [], '')).toThrow()
})
