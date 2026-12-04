import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { createApp } from '../src/app.js'
import { connectDatabase } from '../src/database.ts'
import { nameKey } from '../src/people-rules.js'
import { createLimiter } from '../src/rate-limit.js'
import { seedFixtures } from './fixtures.ts'
import { sessionFixture } from './session-fixture.mjs'

const url = process.env.TEST_DATABASE_URL
if (!url || !/^postgresql:\/\/planlyrics_fixture@127\.0\.0\.1:\d+\/plan_lyrics_access_fixture$/.test(url)) throw new Error('Use pnpm test:db')
const db = connectDatabase(url)
const fixture = sessionFixture()
const clock = new Date('2026-11-12T18:00:00Z')
const api = createApp(fixture.config, db, () => clock, { shareSecret: 'fixture-share-secret-fixture-share-secret', publicLimiter: createLimiter({ limit: 10_000, windowMs: 60_000 }) })

// Solo cantos inventados.
const reset = async () => {
  await db.songPreference.deleteMany()
  await db.shareLink.deleteMany()
  await db.service.deleteMany()
  await db.songLyrics.deleteMany()
  await db.song.deleteMany()
}
beforeAll(async () => { await seedFixtures(db) })
beforeEach(reset)
afterAll(async () => { await reset(); await db.$disconnect() })

function call(subject: string | undefined, method: string, path: string, body?: unknown) {
  return api.request(path, {
    method,
    headers: { ...(subject ? { Authorization: `Bearer ${fixture.token(`fixture-${subject}`)}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}
const json = async <T = any>(response: Response) => (await response.json()) as T // eslint-disable-line @typescript-eslint/no-explicit-any
const newSong = (title = 'Canción ficticia uno', author = 'Autora Uno') => db.song.create({ data: { title, author, titleKey: nameKey(title), authorKey: nameKey(author) } })
const list = '/api/me/song-preferences'
const one = (songId: string) => `${list}/${songId}`
const mine = async (subject: string) => (await json<Array<{ songId: string; key: string | null; note: string | null }>>(await call(subject, 'GET', list))).map(({ songId, key, note }) => ({ songId, key, note }))

test('each account keeps its own key and note per song, and nobody reads another\'s', async () => {
  const song = await newSong()
  const saved = await call('member', 'PUT', one(song.id), { key: 'A', note: 'capo 1' })
  expect(saved.status).toBe(200)
  expect(saved.headers.get('cache-control')).toBe('no-store')
  expect(await json(saved)).toMatchObject({ songId: song.id, key: 'A', note: 'capo 1' })
  expect((await call('editor', 'PUT', one(song.id), { key: 'D', note: null })).status).toBe(200)
  expect(await mine('member')).toEqual([{ songId: song.id, key: 'A', note: 'capo 1' }])
  expect(await mine('editor')).toEqual([{ songId: song.id, key: 'D', note: null }])
  expect(await mine('admin')).toEqual([])
  // Guardar otra vez reemplaza, no duplica; la nota se recorta.
  await call('member', 'PUT', one(song.id), { key: 'Bb', note: '  intro en Re  ' })
  expect(await mine('member')).toEqual([{ songId: song.id, key: 'Bb', note: 'intro en Re' }])
})

test('clearing both fields deletes the preference', async () => {
  const song = await newSong()
  await call('member', 'PUT', one(song.id), { key: 'A', note: null })
  expect((await call('member', 'PUT', one(song.id), { key: null, note: '   ' })).status).toBe(204)
  expect(await mine('member')).toEqual([])
  expect(await db.songPreference.count()).toBe(0)
})

test('invalid keys, long notes and extra fields are refused, and nothing is stored', async () => {
  const song = await newSong()
  for (const body of [{ key: 'H', note: null }, { key: 'Fb', note: null }, { key: null, note: 'x'.repeat(201) }, { key: 'A', note: null, extra: 1 }, { key: 'A' }, 'texto']) {
    const response = await call('member', 'PUT', one(song.id), body)
    expect(response.status, JSON.stringify(body)).toBe(400)
    expect(await json(response)).toEqual({ error: 'Invalid request' })
  }
  expect((await call('member', 'PUT', one(song.id), { key: null, note: 'x'.repeat(200) })).status).toBe(200)
  expect(await db.songPreference.count()).toBe(1)
})

test('without session, without library access or for a missing song, nothing happens', async () => {
  const song = await newSong()
  expect((await call(undefined, 'GET', list)).status).toBe(401)
  expect((await call(undefined, 'PUT', one(song.id), { key: 'A', note: null })).status).toBe(401)
  expect((await call('accounts', 'GET', list)).status).toBe(403)
  expect((await call('accounts', 'PUT', one(song.id), { key: 'A', note: null })).status).toBe(403)
  expect((await call('member', 'PUT', one('does-not-exist'), { key: 'A', note: null })).status).toBe(404)
  expect(await db.songPreference.count()).toBe(0)
})

test('deleting a song deletes its preferences', async () => {
  const song = await newSong()
  await call('member', 'PUT', one(song.id), { key: 'A', note: 'capo 2' })
  await db.song.delete({ where: { id: song.id } })
  expect(await mine('member')).toEqual([])
})
