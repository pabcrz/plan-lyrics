import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { clearActiveChurch, setActiveChurch } from './calendar/active-church'
import { ApiError } from './calendar/api'
import { claimCache, forgetCache, hasOfflineData, persistCache, restoreCache, saveService } from './offline-cache'

beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); forgetCache() })
afterEach(() => { vi.useRealTimers(); clearActiveChurch() })

const save = (client: QueryClient) => { persistCache(client); vi.advanceTimersByTime(2000) }

test('what a person saw is stored and comes back as readable data in a new session', () => {
  const first = new QueryClient()
  save(first)
  first.setQueryData(['church'], { id: 'c1' })
  first.setQueryData(['services', '2026-11'], [{ id: 's1', title: 'Culto' }])
  vi.advanceTimersByTime(2000)
  expect(hasOfflineData()).toBe(false)

  const second = new QueryClient()
  restoreCache(second)
  expect(second.getQueryData(['services', '2026-11'])).toEqual([{ id: 's1', title: 'Culto' }])
  expect(hasOfflineData()).toBe(true)
})

test('a cache saved before section types (version 1, sections with kind) is dropped, and the catalog is kept', () => {
  localStorage.setItem('plan-lyrics.cache', JSON.stringify({ v: 1, owner: null, church: null, queries: [{ key: ['church'], data: { id: 'c1' } }, { key: ['lyrics', 's1'], data: { sections: [{ kind: 'VERSE' }] } }] }))
  const old = new QueryClient()
  restoreCache(old)
  expect(old.getQueryData(['lyrics', 's1'])).toBeUndefined()
  expect(hasOfflineData()).toBe(false)

  const first = new QueryClient()
  save(first)
  first.setQueryData(['church'], { id: 'c1' })
  first.setQueryData(['section-types'], [{ id: 'verso', name: 'Verso' }])
  vi.advanceTimersByTime(2000)
  const second = new QueryClient()
  restoreCache(second)
  expect(second.getQueryData(['section-types'])).toEqual([{ id: 'verso', name: 'Verso' }])
})

test('a public link is not kept on the device unless the person saves it, and what an earlier version kept is dropped', () => {
  const first = new QueryClient()
  save(first)
  first.setQueryData(['church'], { id: 'c1' })
  first.setQueryData(['public-link', 'enlace'], { view: { church: 'Betel' }, copy: false })
  first.setQueryData(['church-songs', 'betel', 'lyrics', 's1'], [])
  vi.advanceTimersByTime(2000)
  expect(localStorage.getItem('plan-lyrics.cache')).not.toContain('public-link')
  expect(localStorage.getItem('plan-lyrics.cache')).not.toContain('church-songs')

  localStorage.setItem('plan-lyrics.cache', JSON.stringify({ v: 2, owner: null, church: null, queries: [{ key: ['church'], data: { id: 'c1' } }, { key: ['public-link', 'enlace'], data: { view: {} } }] }))
  const second = new QueryClient()
  restoreCache(second)
  expect(second.getQueryData(['church'])).toEqual({ id: 'c1' })
  expect(second.getQueryData(['public-link', 'enlace'])).toBeUndefined()
  expect(localStorage.getItem('plan-lyrics.cache')).not.toContain('public-link')
})

test('data of another church is not restored', () => {
  setActiveChurch('c1')
  const first = new QueryClient()
  save(first)
  first.setQueryData(['people'], [{ id: 'p1' }])
  vi.advanceTimersByTime(2000)
  setActiveChurch('c2')
  const second = new QueryClient()
  restoreCache(second)
  expect(second.getQueryData(['people'])).toBeUndefined()
  expect(hasOfflineData()).toBe(false)
})

test('signing in as another account drops the saved data, and signing out erases it', () => {
  const first = new QueryClient()
  save(first)
  claimCache(first, 'ana')
  first.setQueryData(['people'], [{ id: 'p1' }])
  vi.advanceTimersByTime(2000)

  const second = new QueryClient()
  restoreCache(second)
  claimCache(second, 'luis')
  expect(second.getQueryData(['people'])).toBeUndefined()
  expect(localStorage.getItem('plan-lyrics.cache')).toBeNull()

  first.setQueryData(['people'], [{ id: 'p2' }])
  vi.advanceTimersByTime(2000)
  forgetCache()
  expect(localStorage.getItem('plan-lyrics.cache')).toBeNull()
  expect(hasOfflineData()).toBe(false)
})

test('public data alone never opens the product: a saved church is what marks a signed-in device', () => {
  const first = new QueryClient()
  save(first)
  first.setQueryData(['local-api-health'], { status: 'ok' })
  first.setQueryData(['public-songbook'], [])
  vi.advanceTimersByTime(2000)
  restoreCache(new QueryClient())
  expect(hasOfflineData()).toBe(false)
})

test('a refetch that fails without network keeps what was already saved', async () => {
  const first = new QueryClient()
  save(first)
  first.setQueryData(['setlist', 's1'], { version: 1 })
  await first.fetchQuery({ queryKey: ['setlist', 's1'], queryFn: () => Promise.reject(new Error('offline')), retry: false }).catch(() => {})
  vi.advanceTimersByTime(2000)
  const second = new QueryClient()
  restoreCache(second)
  expect(second.getQueryData(['setlist', 's1'])).toEqual({ version: 1 })
})

test('when the storage budget is exceeded the oldest data is dropped, not the newest', () => {
  const first = new QueryClient()
  save(first)
  first.setQueryData(['lyrics', 'old'], 'a'.repeat(2_000_000), { updatedAt: 1 })
  first.setQueryData(['lyrics', 'new'], 'b'.repeat(1_000_000))
  vi.advanceTimersByTime(2000)
  const second = new QueryClient()
  restoreCache(second)
  expect(second.getQueryData(['lyrics', 'new'])).toBeDefined()
  expect(second.getQueryData(['lyrics', 'old'])).toBeUndefined()
})

test('a service of another church is asked with its own church', async () => {
  const asked: Array<[string, string | undefined]> = []
  const api = async <T,>(path: string, init?: { church?: string }) => {
    asked.push([path, init?.church])
    return (path.endsWith('/setlist') ? { entries: [{ song: { id: 'song' } }] } : {}) as T
  }
  await saveService(new QueryClient(), api, { id: 's1', church: 'c2' })
  expect(asked.length).toBeGreaterThan(0)
  expect(asked.every(([, church]) => church === 'c2')).toBe(true)
})

test('over the budget, what is needed to open without network is never dropped', () => {
  const first = new QueryClient()
  save(first)
  first.setQueryData(['church'], { id: 'c1' }, { updatedAt: 1 })
  first.setQueryData(['lyrics', 'huge'], 'a'.repeat(3_000_000))
  first.setQueryData(['lyrics', 'small'], 'b', { updatedAt: 2 })
  vi.advanceTimersByTime(2000)
  const second = new QueryClient()
  restoreCache(second)
  expect(hasOfflineData()).toBe(true)
  // Una entrada que no cabe no arrastra a las demás.
  expect(second.getQueryData(['lyrics', 'small'])).toBe('b')
})

test.each([403, 404])('what the server refuses with %i is removed from the device', async (status) => {
  const client = new QueryClient()
  save(client)
  client.setQueryData(['setlist', 's1'], { version: 1 })
  await client.fetchQuery({ queryKey: ['setlist', 's1'], queryFn: () => Promise.reject(new ApiError(status)), retry: false }).catch(() => {})
  expect(client.getQueryData(['setlist', 's1'])).toBeUndefined()
})

test('a service is saved with its participations, preaching, every lyrics and your keys, and never asks for transpositions', async () => {
  const asked: string[] = []
  const api = async <T,>(path: string) => {
    asked.push(path)
    if (path.endsWith('/setlist')) return { entries: [{ key: 'A', song: { id: 'song' } }, { key: null, song: null, moment: 'Ofrenda' }] } as T
    return { key: 'G', sections: [{ chordPro: '[G]x' }] } as T
  }
  const client = new QueryClient()
  expect(await saveService(client, api, { id: 's1', preaching: true })).toBe(true)
  expect(asked).toEqual(['/api/services/s1/setlist', '/api/services/s1/assignments', '/api/services/s1/preaching', '/api/me/song-preferences', '/api/songs/song/lyrics'])
  expect(client.getQueryData(['lyrics', 'song'])).toBeDefined()
  // Siempre vuelve a pedirlo, y sin predicación no la pide.
  asked.length = 0
  await saveService(client, api, { id: 's1' })
  expect(asked).not.toContain('/api/services/s1/preaching')
  expect(asked).toHaveLength(4)
})

test('saving says whether everything arrived', async () => {
  let fail = false
  const api = async <T,>(path: string) => {
    if (fail && path.endsWith('/lyrics')) throw new Error('offline')
    return (path.endsWith('/setlist') ? { entries: [{ song: { id: 'song' } }] } : { sections: [] }) as T
  }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  expect(await saveService(client, api, { id: 's1' })).toBe(true)
  fail = true
  expect(await saveService(client, api, { id: 's1' })).toBe(false)
})

test('the downloaded library is never copied into the saved cache: it lives in Cache Storage', () => {
  const client = new QueryClient()
  save(client)
  client.setQueryData(['church'], { id: 'c1' })
  client.setQueryData(['offline-library'], { songs: [{ id: 's1', title: 'Canción de ejemplo' }], savedAt: 1 })
  vi.advanceTimersByTime(2000)
  const saved = localStorage.getItem('plan-lyrics.cache')!
  expect(saved).toContain('"church"')
  expect(saved).not.toContain('offline-library')
})
