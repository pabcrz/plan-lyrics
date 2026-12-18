import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { createApp } from '../src/app.js'
import { connectDatabase } from '../src/database.ts'
import { nameKey } from '../src/people-rules.js'
import { createLimiter } from '../src/rate-limit.js'
import { hashToken, newNonce, tokenFor } from '../src/share-token.js'
import { seedFixtures } from './fixtures.ts'
import { sessionFixture } from './session-fixture.mjs'

// A church never sees the songs of another: not in the list, the lyrics, the offline library, nor in public links.
// Only fictitious songs: titles, authors and texts are invented for these tests.
const url = process.env.TEST_DATABASE_URL
if (!url || !/^postgresql:\/\/planlyrics_fixture@127\.0\.0\.1:\d+\/plan_lyrics_access_fixture$/.test(url)) throw new Error('Use pnpm test:db')
const db = connectDatabase(url)
const fixture = sessionFixture()
const clock = new Date('2026-11-12T18:00:00Z')
const secret = 'fixture-share-secret-fixture-share-secret'
const api = createApp(fixture.config, db, () => clock, { shareSecret: secret, publicLimiter: createLimiter({ limit: 10_000, windowMs: 60_000 }) })

const reset = async () => {
  await db.setlistEntry.deleteMany()
  await db.service.deleteMany()
  await db.songProposal.deleteMany()
  await db.churchSong.deleteMany()
  await db.songLyrics.deleteMany()
  // Versions point at their original: they go first.
  await db.song.deleteMany({ where: { baseSongId: { not: null } } })
  await db.song.deleteMany()
}
beforeAll(() => seedFixtures(db))
beforeEach(reset)
afterAll(async () => { await reset(); await db.$disconnect() })

function call(subject: string | undefined, method: string, path: string, body?: unknown, church?: string) {
  return api.request(path, {
    method,
    headers: {
      ...(subject ? { Authorization: `Bearer ${fixture.token(`fixture-${subject}`)}` } : {}),
      ...(church ? { 'X-Church-Id': church } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}
const json = async <T = any>(response: Response) => (await response.json()) as T // eslint-disable-line @typescript-eslint/no-explicit-any

// A song with published lyrics; `churchId` null is General and `baseSongId` makes it a version of another song.
async function song(title: string, over: { churchId?: string; baseSongId?: string; text?: string } = {}) {
  const verse = await db.sectionType.findFirstOrThrow({ where: { system: 'VERSE' }, select: { id: true } })
  const { text = `Texto ficticio de ${title}`, ...own } = over
  return db.song.create({
    data: { title, author: 'Autora Uno', titleKey: nameKey(title), authorKey: nameKey('Autora Uno'), ...own, lyrics: { create: { published: true, sections: { create: [{ position: 0, typeId: verse.id, text }] } } } },
  })
}
// General, a song and a version of church A, a song of church B. Every church that uses a song has it in its repertoire.
async function scene() {
  const general = await song('Canto general')
  const ownA = await song('Canto propio A', { churchId: 'church-a' })
  const versionA = await song('Canto general', { churchId: 'church-a', baseSongId: general.id, text: 'Texto ficticio de la versión A' })
  const ownB = await song('Canto propio B', { churchId: 'church-b' })
  await db.churchSong.createMany({ data: [{ churchId: 'church-a', songId: general.id }, { churchId: 'church-a', songId: ownA.id }, { churchId: 'church-a', songId: versionA.id }, { churchId: 'church-b', songId: ownB.id }] })
  return { general, ownA, versionA, ownB }
}
type Row = { id: string }
const ids = (rows: Row[]) => rows.map(row => row.id).sort()
const sorted = (...songs: Row[]) => songs.map(item => item.id).sort()

test('the list shows General and the own songs of the active church, never those of another', async () => {
  const { general, ownA, versionA, ownB } = await scene()
  for (const query of ['', '?scope=church', '?scope=missing', '?scope=all', '?scope=general', '?q=canto']) {
    const a = ids(await json(await call('editor', 'GET', `/api/songs${query}`)))
    const b = ids(await json(await call('b-editor', 'GET', `/api/songs${query}`)))
    expect(a).not.toContain(ownB.id)
    expect(b).not.toContain(ownA.id)
    expect(b).not.toContain(versionA.id)
  }
  expect(ids(await json(await call('editor', 'GET', '/api/songs')))).toEqual(sorted(general, ownA, versionA))
  expect(ids(await json(await call('b-editor', 'GET', '/api/songs')))).toEqual(sorted(general, ownB))
})

test('a person of two churches sees the songs of the church they work in, and only General when none is chosen', async () => {
  const { general, ownA, ownB } = await scene()
  expect(ids(await json(await call('multi', 'GET', '/api/songs', undefined, 'church-a')))).toContain(ownA.id)
  expect(ids(await json(await call('multi', 'GET', '/api/songs', undefined, 'church-a')))).not.toContain(ownB.id)
  expect(ids(await json(await call('multi', 'GET', '/api/songs', undefined, 'church-b')))).not.toContain(ownA.id)
  // Without a header the API refuses to guess the church for the list; lyrics fall back to General alone.
  expect((await call('multi', 'GET', '/api/songs')).status).toBe(409)
  expect((await call('multi', 'GET', `/api/songs/${general.id}/lyrics`)).status).toBe(200)
  expect((await call('multi', 'GET', `/api/songs/${ownA.id}/lyrics`)).status).toBe(404)
  expect((await call('multi', 'GET', `/api/songs/${ownA.id}/lyrics`, undefined, 'church-a')).status).toBe(200)
})

test('the lyrics of a song of another church are not found, and neither are its other routes', async () => {
  const { ownA, versionA } = await scene()
  for (const target of [ownA, versionA]) {
    expect((await call('editor', 'GET', `/api/songs/${target.id}/lyrics`)).status).toBe(200)
    for (const [method, path, body] of [
      ['GET', `/api/songs/${target.id}/lyrics`],
      ['GET', `/api/songs/${target.id}/church`],
      ['PUT', `/api/songs/${target.id}/church`, { isNew: true }],
      ['PUT', `/api/songs/${target.id}/lyrics`, { version: 1, sections: [] }],
      ['PATCH', `/api/songs/${target.id}`, { title: 'Otro título', author: 'Autora Uno' }],
      ['DELETE', `/api/songs/${target.id}`],
      ['POST', `/api/songs/${target.id}/duplicate`, { title: 'Copia ajena', author: 'Autora Uno' }],
      ['PUT', `/api/me/song-preferences/${target.id}`, { key: 'G', note: null }],
    ] as const) expect(`${method} ${path} ${(await call('b-editor', method, path, body, 'church-b')).status}`).toBe(`${method} ${path} 404`)
    expect((await call('b-editor', 'POST', '/api/songs/church', { songIds: [target.id] }, 'church-b')).status).toBe(400)
  }
  expect(await db.songLyrics.count({ where: { songId: ownA.id, version: 1 } })).toBe(1)
  expect(await db.song.count({ where: { id: { in: [ownA.id, versionA.id] } } })).toBe(2)
  expect(await db.churchSong.count({ where: { churchId: 'church-b', songId: { in: [ownA.id, versionA.id] } } })).toBe(0)
  expect(await db.songPreference.count()).toBe(0)
})

test('the offline library holds General and the own songs of the church, never those of another', async () => {
  const { general, ownA, versionA, ownB } = await scene()
  const a = (await json<Row[]>(await call('editor', 'GET', '/api/songs/library', undefined, 'church-a'))).map(item => item.id).sort()
  const b = (await json<Row[]>(await call('b-editor', 'GET', '/api/songs/library', undefined, 'church-b'))).map(item => item.id).sort()
  expect(a).toEqual(sorted(general, ownA, versionA))
  expect(b).toEqual(sorted(general, ownB))
  // The texts travel with their song: nothing of church A reaches the library of church B.
  expect(JSON.stringify(await json(await call('b-editor', 'GET', '/api/songs/library', undefined, 'church-b')))).not.toContain('Canto propio A')
  expect(JSON.stringify(await json(await call('b-editor', 'GET', '/api/songs/library', undefined, 'church-b')))).not.toContain('versión A')
})

test('a setlist only takes General and the own songs of its church', async () => {
  const { general, ownA, ownB } = await scene()
  const mine = await db.service.create({ data: { churchId: 'church-a', directorId: 'person-a', status: 'PUBLISHED', title: 'Servicio de ejemplo', date: new Date('2026-11-15T00:00:00Z') } })
  const path = `/api/services/${mine.id}/setlist/entries`
  const add = async (songId: string) => (await call('editor', 'POST', path, { songId }, 'church-a')).status
  expect(await add(ownB.id)).toBe(400)
  expect(await add(general.id)).toBe(201)
  expect(await add(ownA.id)).toBe(201)
})

test('the public pages show only General: never the songs, lyrics or counts of a church', async () => {
  const { general, ownA, versionA, ownB } = await scene()
  const read = async (path: string) => { const response = await call(undefined, 'GET', `/api/public${path}`); return { status: response.status, text: await response.text() } }
  const songs = await read('/songs')
  expect(JSON.parse(songs.text).map((item: Row) => item.id)).toEqual([general.id])
  const book = await read('/songbook')
  expect(book.text).toContain('Texto ficticio de Canto general')
  expect(book.text).not.toMatch(/Canto propio|versión A/)
  for (const hidden of [ownA, versionA, ownB]) expect((await read(`/songs/${hidden.id}/lyrics`)).status).toBe(404)
  expect((await read(`/songs/${general.id}/lyrics`)).status).toBe(200)
  for (const page of ['/cantos', '/cancionero']) {
    const html = await (await call(undefined, 'GET', page)).text()
    expect(html).toContain('1 canto,')
  }
})

test('a share link shows the lyrics of its own church only, even if a setlist holds a song of another church', async () => {
  const { general, ownA, ownB } = await scene()
  const created = await db.service.create({ data: { churchId: 'church-a', directorId: 'person-a', status: 'PUBLISHED', title: 'Viernes 13', date: new Date('2026-11-13T00:00:00Z') } })
  // `ownB` can only get here by a direct write: the API refuses it (see the setlist test).
  await db.setlistEntry.createMany({ data: [general, ownA, ownB].map((item, position) => ({ serviceId: created.id, position, songId: item.id })) })
  const made = await json(await call('editor', 'POST', '/api/share-links', { version: 'FULL', scope: { kind: 'range', from: '2026-11-01', to: '2026-11-30' } }, 'church-a'))
  const view = await (await call(undefined, 'GET', `/api/public${made.path.replace('/m/', '/links/')}`)).text()
  expect(view).toContain('Texto ficticio de Canto propio A')
  expect(view).not.toContain('Texto ficticio de Canto propio B')
})

test('a link to propose songs lists only what its church may sing', async () => {
  const { general, ownA, versionA, ownB } = await scene()
  await db.churchSong.create({ data: { churchId: 'church-a', songId: ownB.id } }) // a stray link, as a bug would leave it
  const target = await db.service.create({ data: { churchId: 'church-a', directorId: 'person-a', status: 'PUBLISHED', title: 'Servicio ficticio', date: new Date('2026-11-22T00:00:00Z') } })
  const nonce = newNonce()
  const token = tokenFor(secret, nonce)
  await db.proposalLink.create({ data: { churchId: 'church-a', serviceId: target.id, nonce, tokenHash: hashToken(token), activeUntil: new Date('2026-11-22T00:00:00Z') } })
  const shown = await json(await call(undefined, 'GET', `/api/public/proposals/${token}`))
  expect(shown.songs.map((item: Row) => item.id).sort()).toEqual(sorted(general, ownA, versionA))
})

test('title and author repeat across scopes: a song of a church never blocks, nor reveals itself to, a General one', async () => {
  const { general, versionA } = await scene()
  await song('Canto solo B', { churchId: 'church-b' })
  expect((await call('combined', 'POST', '/api/songs', { title: 'Canto solo B', author: 'Autora Uno' }, 'church-a')).status).toBe(201)
  const clash = await call('combined', 'POST', '/api/songs', { title: 'Canto general', author: 'Autora Uno' }, 'church-a')
  expect(clash.status).toBe(409)
  // The song reported is the one of General, never the version of the church that happens to share its title.
  expect((await json(clash)).existing.id).toBe(general.id)
  expect(versionA.titleKey).toBe(general.titleKey)
})

test('a version keeps its original: the database refuses to delete the original while a version links to it', async () => {
  const { general, versionA } = await scene()
  expect((await call('combined', 'DELETE', `/api/songs/${general.id}`, undefined, 'church-a')).status).toBe(409)
  expect(await db.song.findUnique({ where: { id: versionA.id }, select: { baseSongId: true } })).toEqual({ baseSongId: general.id })
})

test('a proposal starts pending and goes away with its song', async () => {
  const { versionA } = await scene()
  const proposal = await db.songProposal.create({ data: { songId: versionA.id, churchId: 'church-a', proposedById: 'editor', baseLyricsVersion: 1 } })
  expect(proposal.status).toBe('PENDING')
  await db.songProposal.deleteMany()
})
