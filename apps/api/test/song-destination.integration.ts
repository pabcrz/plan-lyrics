import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { createApp } from '../src/app.js'
import { connectDatabase } from '../src/database.ts'
import { nameKey } from '../src/people-rules.js'
import { seedFixtures } from './fixtures.ts'
import { sessionFixture } from './session-fixture.mjs'

// Where a new song goes (General or one church) and how a church song enters General. Only fictitious songs and texts.
const url = process.env.TEST_DATABASE_URL
if (!url || !/^postgresql:\/\/planlyrics_fixture@127\.0\.0\.1:\d+\/plan_lyrics_access_fixture$/.test(url)) throw new Error('Use pnpm test:db')
const db = connectDatabase(url)
const fixture = sessionFixture()
const api = createApp(fixture.config, db, () => new Date('2026-11-12T18:00:00Z'))
const reset = async () => {
  await db.setlistEntry.deleteMany()
  await db.service.deleteMany()
  await db.songPreference.deleteMany()
  await db.churchSong.deleteMany()
  await db.songLyrics.deleteMany()
  await db.song.deleteMany({ where: { replacesSongId: { not: null } } })
  await db.song.deleteMany({ where: { baseSongId: { not: null } } })
  await db.song.deleteMany()
}
beforeAll(() => seedFixtures(db))
beforeEach(reset)
afterAll(async () => { await reset(); await db.$disconnect() })

const call = (subject: string, method: string, path: string, body?: unknown, church = subject === 'b-editor' ? 'church-b' : 'church-a') => api.request(path, {
  method,
  headers: { Authorization: `Bearer ${fixture.token(`fixture-${subject}`)}`, 'X-Church-Id': church, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
  body: body === undefined ? undefined : JSON.stringify(body),
})
const json = async <T = any>(response: Response) => (await response.json()) as T // eslint-disable-line @typescript-eslint/no-explicit-any
const read = async (subject: string, id: string) => json(await call(subject, 'GET', `/api/songs/${id}/lyrics`))
const meta = { title: 'Canto base', author: 'Autora Uno' }
async function general() {
  const verse = await db.sectionType.findFirstOrThrow({ where: { system: 'VERSE' } })
  const { id } = await db.song.create({ data: { ...meta, titleKey: nameKey(meta.title), authorKey: nameKey(meta.author) } })
  expect((await call('owner', 'PUT', `/api/songs/${id}/lyrics`, { version: 0, sections: [{ type: verse.id, chordPro: '[G]Camino bajo el [C]cielo' }] })).status).toBe(200)
  return id
}

const churchOf = async (id: string) => (await db.song.findUniqueOrThrow({ where: { id }, select: { churchId: true } })).churchId
const create = (subject: string, body: object = {}, church?: string) => call(subject, 'POST', '/api/songs', { title: 'Canto propio', author: 'Autora Uno', ...body }, church)
const promote = (subject: string, id: string, church?: string) => call(subject, 'POST', `/api/songs/${id}/general`, undefined, church)

test('who edits General chooses where a new song goes, and it goes to General when nothing is said', async () => {
  expect(await json(await call('owner', 'GET', '/api/songs/access'))).toEqual({ canCreate: true, canChoose: true })
  expect(await json(await call('editor', 'GET', '/api/songs/access'))).toEqual({ canCreate: true, canChoose: false })
  const shared = await json(await create('owner', { title: 'Canto de todas' }))
  const own = await create('owner', { forChurch: true })
  expect(own.status).toBe(201)
  const { id } = await json(own)
  expect(await churchOf(shared.id)).toBeNull()
  expect(await churchOf(id)).toBe('church-a')
  expect(await db.churchSong.count({ where: { churchId: 'church-a', songId: id } })).toBe(1)
  expect((await call('b-editor', 'GET', `/api/songs/${id}/lyrics`)).status).toBe(404)
})

test('a church editor cannot send a song to General, whatever the body says', async () => {
  const { id } = await json(await create('editor', { forChurch: false }))
  expect(await churchOf(id)).toBe('church-a')
  expect((await create('member', { title: 'Otro', forChurch: true })).status).toBe(403)
})

test('a library editor who does not edit the services of the church can only create in General', async () => {
  await db.user.update({ where: { clerkSubject: 'fixture-member' }, data: { libraryEditor: true } })
  try {
    expect(await json(await call('member', 'GET', '/api/songs/access'))).toEqual({ canCreate: true, canChoose: false })
    expect((await create('member', { forChurch: true })).status).toBe(403)
    const original = await general()
    expect((await call('member', 'POST', `/api/songs/${original}/duplicate`, { title: 'Arreglo', forChurch: true })).status).toBe(403)
    expect(await db.song.count()).toBe(1)
    expect((await create('member')).status).toBe(201)
  } finally { await db.user.update({ where: { clerkSubject: 'fixture-member' }, data: { libraryEditor: false } }) }
})

test('a song for one church is told when General already has it', async () => {
  const id = await general()
  const repeated = await create('owner', { ...meta, forChurch: true })
  expect(repeated.status).toBe(409)
  expect((await json(repeated)).existing.id).toBe(id)
})

test('an arrangement of a General song may stay in the church, and one of a church song always does', async () => {
  const original = await general()
  const own = await json(await call('owner', 'POST', `/api/songs/${original}/duplicate`, { title: 'Arreglo local', forChurch: true }))
  const shared = await json(await call('owner', 'POST', `/api/songs/${original}/duplicate`, { title: 'Arreglo de todas' }))
  expect([await churchOf(own.id), await churchOf(shared.id)]).toEqual(['church-a', null])
  const again = await json(await call('owner', 'POST', `/api/songs/${own.id}/duplicate`, { title: 'Arreglo del arreglo', forChurch: false }))
  expect(await churchOf(again.id)).toBe('church-a')
})

test('the owner moves a church song to General: the same song, with its lyrics, setlists and personal keys', async () => {
  const { id } = await json(await create('editor'))
  const verse = await db.sectionType.findFirstOrThrow({ where: { system: 'VERSE' } })
  expect((await call('editor', 'PUT', `/api/songs/${id}/lyrics`, { version: 0, key: 'G', sections: [{ type: verse.id, chordPro: '[G]Texto inventado' }] })).status).toBe(200)
  const user = await db.user.findUniqueOrThrow({ where: { clerkSubject: 'fixture-member' } })
  await db.songPreference.create({ data: { songId: id, userId: user.id, key: 'A' } })
  const service = await db.service.create({ data: { churchId: 'church-a', title: 'Servicio ficticio', date: new Date('2026-11-15T00:00:00Z'), slot: 'SINGLE', setlist: { create: { position: 0, songId: id } } } })
  const before = await read('owner', id)
  expect(before.toGeneral).toBe('ready')
  await db.song.update({ where: { id }, data: { pending: true } })
  expect((await promote('owner', id)).status).toBe(200)
  // Taking it in is reviewing it: no church sees it as one still to be registered.
  expect(await db.song.count({ where: { pending: true } })).toBe(0)
  const after = await read('owner', id)
  expect(after).not.toHaveProperty('toGeneral')
  expect(after).not.toHaveProperty('ofChurch')
  expect({ ...after, toGeneral: 'ready', ofChurch: true }).toEqual(before)
  expect(await churchOf(id)).toBeNull()
  expect(await db.churchSong.count({ where: { churchId: 'church-a', songId: id } })).toBe(1)
  expect(await db.setlistEntry.count({ where: { serviceId: service.id, songId: id } })).toBe(1)
  expect(await db.songPreference.count({ where: { songId: id, key: 'A' } })).toBe(1)
  expect((await call('b-editor', 'GET', `/api/songs/${id}/lyrics`)).status).toBe(200)
  // A second press, or another tab, finds it done.
  expect((await promote('owner', id)).status).toBe(200)
})

test('only the owner moves songs to General, and only those of the church they work in', async () => {
  const { id } = await json(await create('editor'))
  for (const subject of ['editor', 'member', 'admin']) expect((await promote(subject, id)).status).toBe(403)
  expect((await promote('owner', id, 'church-b')).status).toBe(404)
  expect(await churchOf(id)).toBe('church-a')
  const seen = await read('editor', id)
  expect(seen).not.toHaveProperty('toGeneral')
})

test('a song General already has by title and author does not enter twice', async () => {
  const { id } = await json(await create('editor', { title: 'Canto repetido' }))
  const shared = await json(await create('owner', { title: 'Canto repetido' }))
  const refused = await promote('owner', id)
  expect(refused.status).toBe(409)
  expect(await json(refused)).toMatchObject({ error: 'Song exists', existing: { id: shared.id } })
  expect(await churchOf(id)).toBe('church-a')
})

test('an arrangement enters General after its original, and keeps the link', async () => {
  const { id: original } = await json(await create('editor'))
  const { id } = await json(await call('editor', 'POST', `/api/songs/${original}/duplicate`, { title: 'Arreglo propio' }))
  expect((await read('owner', id)).toGeneral).toBe('original')
  const refused = await promote('owner', id)
  expect([refused.status, (await json(refused)).error]).toEqual([409, 'Original in church'])
  expect((await promote('owner', original)).status).toBe(200)
  expect(await churchOf(id)).toBe('church-a')
  expect((await promote('owner', id)).status).toBe(200)
  expect(await db.song.findUniqueOrThrow({ where: { id }, select: { churchId: true, baseSongId: true } })).toEqual({ churchId: null, baseSongId: original })
})

test('the version a church made by editing a General song stays in the church', async () => {
  const id = await general()
  const version = await json(await call('editor', 'PATCH', `/api/songs/${id}`, { ...meta, bpm: 80 }))
  expect(await read('owner', version.id)).not.toHaveProperty('toGeneral')
  const refused = await promote('owner', version.id)
  expect([refused.status, (await json(refused)).error]).toEqual([409, 'Song replaces another'])
  expect(await churchOf(version.id)).toBe('church-a')
})
