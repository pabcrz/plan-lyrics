import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { createApp } from '../src/app.js'
import { connectDatabase } from '../src/database.ts'
import { nameKey } from '../src/people-rules.js'
import { hashToken, newNonce, tokenFor } from '../src/share-token.js'
import { seedFixtures } from './fixtures.ts'
import { sessionFixture } from './session-fixture.mjs'

// Who edits General, and the church version born from editing it. Only fictitious songs and texts.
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
const list = async (subject: string) => (await json<Array<{ id: string }>>(await call(subject, 'GET', '/api/songs'))).map(row => row.id).sort()
const read = async (subject: string, id: string) => json(await call(subject, 'GET', `/api/songs/${id}/lyrics`))
const meta = { title: 'Canto base', author: 'Autora Uno' }
/** The body the editor sends: every section with its ref, and `change` applied to the first one. */
async function saving(subject: string, id: string, change: object = {}, over: object = {}) {
  const { version, sections } = await read(subject, id)
  const body = sections.map(({ ref, type, chordPro }: { ref: string; type: string; chordPro: string }, index: number) => ({ ref, type, chordPro, ...(index === 0 ? change : {}) }))
  return call(subject, 'PUT', `/api/songs/${id}/lyrics`, { version, sections: body, ...over })
}
async function general() {
  const verse = await db.sectionType.findFirstOrThrow({ where: { system: 'VERSE' } })
  const { id } = await db.song.create({ data: { ...meta, titleKey: nameKey(meta.title), authorKey: nameKey(meta.author) } })
  expect((await call('owner', 'PUT', `/api/songs/${id}/lyrics`, { version: 0, sections: [{ type: verse.id, chordPro: '[G]Camino bajo el [C]cielo' }] })).status).toBe(200)
  return id
}
const versions = () => db.song.findMany({ where: { replacesSongId: { not: null } }, select: { id: true, churchId: true, replacesSongId: true, baseSongId: true } })

test('editing a General song creates the version of that church and leaves General and the others as they were', async () => {
  const id = await general()
  await db.churchSong.createMany({ data: [{ churchId: 'church-a', songId: id, isNew: true }, { churchId: 'church-b', songId: id }] })
  const service = (churchId: string) => db.service.create({ data: { churchId, title: 'Servicio ficticio', date: new Date('2026-11-15T00:00:00Z'), slot: 'SINGLE', time: '10:00', setlist: { create: { position: 0, songId: id } } }, select: { id: true } })
  const [serviceA, serviceB] = [await service('church-a'), await service('church-b')]
  const nonce = newNonce()
  await db.proposalLink.create({ data: { churchId: 'church-a', serviceId: serviceA.id, nonce, tokenHash: hashToken(tokenFor('fixture-share-secret-fixture-share-secret', nonce)), activeUntil: new Date('2026-11-15T00:00:00Z'), songIds: [id] } })
  await db.songPreference.createMany({ data: [{ userId: 'editor', songId: id, key: 'A', note: 'nota ficticia' }, { userId: 'member', songId: id, key: 'D' }, { userId: 'b-editor', songId: id, key: 'E' }] })

  const response = await saving('editor', id, { chordPro: '[Am]Camino bajo el [F]cielo' })
  expect(response.status).toBe(200)
  const saved = await json(response)
  const [version] = await versions()
  expect(version).toEqual({ id: saved.songId, churchId: 'church-a', replacesSongId: id, baseSongId: id })
  expect(saved.sections[0].chordPro).toBe('[Am]Camino bajo el [F]cielo')
  expect((await read('b-editor', id)).sections[0].chordPro).toBe('[G]Camino bajo el [C]cielo')
  expect(await list('editor')).toEqual([version!.id])
  expect(await list('b-editor')).toEqual([id])
  expect((await json(await call('editor', 'GET', '/api/songs/library'))).map((song: { id: string }) => song.id)).toEqual([version!.id])
  const entry = async (serviceId: string) => (await db.setlistEntry.findFirstOrThrow({ where: { serviceId } })).songId
  expect([await entry(serviceA.id), await entry(serviceB.id)]).toEqual([version!.id, id])
  expect((await db.proposalLink.findFirstOrThrow()).songIds).toEqual([version!.id])
  expect(await db.churchSong.findMany({ where: { churchId: 'church-a' }, select: { songId: true, isNew: true } })).toEqual([{ songId: version!.id, isNew: true }])
  const preferences = await db.songPreference.findMany({ where: { songId: version!.id }, orderBy: { userId: 'asc' }, select: { userId: true, key: true, note: true } })
  expect(preferences).toEqual([{ userId: 'editor', key: 'A', note: 'nota ficticia' }, { userId: 'member', key: 'D', note: null }])
  expect(await db.songPreference.count({ where: { songId: id } })).toBe(3)
})

test('after the version exists, the General id never overwrites it and the light writes follow it', async () => {
  const id = await general()
  const renamed = await json(await call('editor', 'PATCH', `/api/songs/${id}`, { ...meta, title: 'Canto base de la iglesia A' }))
  expect(renamed.id).not.toBe(id)
  const late = await call('editor', 'PATCH', `/api/songs/${id}`, { ...meta, bpm: 90 })
  expect([late.status, await json(late)]).toEqual([409, { error: 'Song replaced', songId: renamed.id }])
  const lyrics = await saving('editor', id, { chordPro: '[E]Camino' })
  expect([lyrics.status, await json(lyrics)]).toEqual([409, { error: 'Song replaced', songId: renamed.id }])
  expect((await read('editor', renamed.id)).sections[0].chordPro).toBe('[G]Camino bajo el [C]cielo')
  expect((await call('member', 'PUT', `/api/me/song-preferences/${id}`, { key: 'A', note: null })).status).toBe(200)
  expect((await call('editor', 'PUT', `/api/songs/${id}/church`, { isNew: true })).status).toBe(200)
  const service = await db.service.create({ data: { churchId: 'church-a', title: 'Servicio ficticio', date: new Date('2026-11-15T00:00:00Z'), slot: 'SINGLE', time: '10:00' } })
  expect((await call('editor', 'POST', `/api/services/${service.id}/setlist/entries`, { songId: id })).status).toBe(201)
  // A link proposal reviewed before the version existed is accepted with the version.
  const sentAt = new Date('2026-11-11T12:00:00Z')
  const next = await db.service.create({ data: { churchId: 'church-a', title: 'Servicio ficticio 2', date: new Date('2026-11-22T00:00:00Z'), slot: 'SINGLE', time: '10:00' } })
  const nonce = newNonce()
  const link = await db.proposalLink.create({ data: { churchId: 'church-a', serviceId: next.id, nonce, tokenHash: hashToken(tokenFor('fixture-share-secret-fixture-share-secret', nonce)), activeUntil: new Date('2026-11-22T00:00:00Z'), songIds: [id], proposedAt: sentAt } })
  expect((await call('editor', 'POST', `/api/proposal-links/${link.id}/accept`, { songIds: [id], sentAt: sentAt.toISOString() })).status).toBe(200)
  expect((await db.setlistEntry.findFirstOrThrow({ where: { serviceId: next.id } })).songId).toBe(renamed.id)

  expect(await versions()).toHaveLength(1)
  expect(await db.song.findUniqueOrThrow({ where: { id }, select: { title: true, bpm: true } })).toEqual({ title: meta.title, bpm: null })
  expect((await db.songPreference.findFirstOrThrow()).songId).toBe(renamed.id)
  expect((await db.churchSong.findMany({ select: { songId: true } })).map(row => row.songId)).toEqual([renamed.id])
  expect((await db.setlistEntry.findFirstOrThrow({ where: { serviceId: service.id } })).songId).toBe(renamed.id)
})

test('the platform owner and the library editors edit General directly, and a member edits nothing', async () => {
  const id = await general()
  expect((await saving('owner', id, { chordPro: '[D]Camino bajo el [G]cielo' })).status).toBe(200)
  expect((await call('combined', 'PATCH', `/api/songs/${id}`, { ...meta, bpm: 80 })).status).toBe(200)
  expect((await call('member', 'PATCH', `/api/songs/${id}`, { ...meta, bpm: 100 })).status).toBe(403)
  expect((await saving('member', id, { chordPro: '[E]Camino' })).status).toBe(403)
  expect(await versions()).toEqual([])
  expect((await read('b-editor', id)).sections[0].chordPro).toBe('[D]Camino bajo el [G]cielo')
})

test('the lyrics of a General song tell a church editor whether saving copies it or a version already exists', async () => {
  const id = await general()
  expect((await read('editor', id)).makesCopy).toBe(true)
  for (const subject of ['owner', 'member']) expect(await read(subject, id)).not.toHaveProperty('makesCopy')
  const saved = await json(await saving('editor', id, { chordPro: '[Am]Camino' }))
  expect((await read('editor', id)).replacedBy).toBe(saved.songId)
  expect(await read('editor', saved.songId)).not.toHaveProperty('makesCopy')
  expect(await read('b-editor', id)).not.toHaveProperty('replacedBy')
})

test('saving without changes, or only the visibility, keeps the song in General', async () => {
  const id = await general()
  expect((await saving('editor', id)).status).toBe(200)
  expect((await saving('editor', id, {}, { published: false })).status).toBe(200)
  expect((await call('editor', 'PATCH', `/api/songs/${id}`, { ...meta, visibleToCongregation: false })).status).toBe(200)
  expect(await versions()).toEqual([])
  expect(await db.song.count()).toBe(1)
  expect(await db.song.findUniqueOrThrow({ where: { id }, select: { visibleToCongregation: true, lyrics: { select: { published: true } } } })).toEqual({ visibleToCongregation: false, lyrics: { published: false } })
})

test('a stale save over General creates no version', async () => {
  const id = await general()
  expect((await saving('editor', id, { chordPro: '[Am]Camino' }, { version: 0 })).status).toBe(409)
  expect(await db.song.count()).toBe(1)
})

test('a church creates its own songs and cannot delete from General', async () => {
  const id = await general()
  const created = await json(await call('editor', 'POST', '/api/songs', { title: 'Canto propio', author: 'Autora Uno' }))
  expect((await db.song.findUniqueOrThrow({ where: { id: created.id } })).churchId).toBe('church-a')
  expect((await call('editor', 'DELETE', `/api/songs/${id}`)).status).toBe(403)
  expect((await call('b-editor', 'DELETE', `/api/songs/${created.id}`)).status).toBe(404)
  expect((await call('editor', 'DELETE', `/api/songs/${created.id}`)).status).toBe(204)
})

test('two first edits of a church at once end with one version', async () => {
  const id = await general()
  const statuses = (await Promise.all([80, 90].map(bpm => call('editor', 'PATCH', `/api/songs/${id}`, { ...meta, bpm })))).map(response => response.status)
  expect(statuses.sort()).toEqual([200, 409])
  expect(await versions()).toHaveLength(1)
})
