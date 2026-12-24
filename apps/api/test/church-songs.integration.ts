import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { createApp } from '../src/app.js'
import { rememberSongs } from '../src/church-songs.js'
import { connectDatabase } from '../src/database.ts'
import { nameKey } from '../src/people-rules.js'
import { seedFixtures } from './fixtures.ts'
import { sessionFixture } from './session-fixture.mjs'

const url = process.env.TEST_DATABASE_URL
if (!url || !/^postgresql:\/\/planlyrics_fixture@127\.0\.0\.1:\d+\/plan_lyrics_access_fixture$/.test(url)) throw new Error('Use pnpm test:db')
const db = connectDatabase(url)
const fixture = sessionFixture()
const api = createApp(fixture.config, db)
beforeAll(async () => { await seedFixtures(db) })
// Only fictitious songs: titles and authors are invented for these tests.
beforeEach(async () => {
  await db.setlistEntry.deleteMany()
  await db.service.deleteMany()
  await db.churchSong.deleteMany()
  await db.songLyrics.deleteMany()
  await db.song.deleteMany()
})
afterAll(async () => { await db.churchSong.deleteMany(); await db.songLyrics.deleteMany(); await db.song.deleteMany(); await db.$disconnect() })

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
const newSong = (title: string, author = 'Autora Uno') => db.song.create({ data: { title, author, titleKey: nameKey(title), authorKey: nameKey(author) } })
const links = (churchId: string) => db.churchSong.findMany({ where: { churchId }, select: { songId: true, isNew: true }, orderBy: { songId: 'asc' } })

test('rememberSongs adds the missing links once and keeps isNew of existing ones', async () => {
  const [one, two] = [await newSong('Canción de ejemplo'), await newSong('Himno ficticio')]
  await db.churchSong.create({ data: { churchId: 'church-a', songId: one.id, isNew: true } })
  await rememberSongs(db, 'church-a', [one.id, two.id, two.id])
  const rows = await links('church-a')
  expect(rows).toHaveLength(2)
  expect(rows.find(row => row.songId === one.id)?.isNew).toBe(true)
  expect(rows.find(row => row.songId === two.id)?.isNew).toBe(false)
})

test('a link of church-a does not exist for church-b', async () => {
  const song = await newSong('Canción de ejemplo')
  await rememberSongs(db, 'church-a', [song.id])
  expect(await links('church-b')).toEqual([])
})

type Row = { id: string; title: string; inChurch: boolean; isNew: boolean }
const list = async (subject: string, query = '') => (await (await call(subject, 'GET', `/api/songs${query}`)).json()) as Row[]

test('scope=church lists only the songs of the active church', async () => {
  const [mine, theirs] = [await newSong('Canción de ejemplo'), await newSong('Himno ficticio')]
  await newSong('Otro canto')
  await rememberSongs(db, 'church-a', [mine.id])
  await rememberSongs(db, 'church-b', [theirs.id])
  expect((await list('editor', '?scope=church')).map(song => song.id)).toEqual([mine.id])
  expect((await list('b-editor', '?scope=church')).map(song => song.id)).toEqual([theirs.id])
})

test('scope=general and no scope list every song and flag the ones in the church', async () => {
  const [mine, other] = [await newSong('Canción de ejemplo'), await newSong('Himno ficticio')]
  await rememberSongs(db, 'church-a', [mine.id])
  for (const query of ['', '?scope=general', '?scope=all']) {
    const rows = await list('editor', query)
    expect(Object.fromEntries(rows.map(song => [song.id, song.inChurch]))).toEqual({ [mine.id]: true, [other.id]: false })
    expect(rows).toHaveLength(2)
  }
})

test('scope=missing lists only the general songs the church does not have yet', async () => {
  const [mine, other, theirs] = [await newSong('Canción de ejemplo'), await newSong('Himno ficticio'), await newSong('Otro canto')]
  await rememberSongs(db, 'church-a', [mine.id])
  await rememberSongs(db, 'church-b', [theirs.id])
  expect((await list('editor', '?scope=missing')).map(song => song.id).sort()).toEqual([other.id, theirs.id].sort())
  expect((await list('editor', '?scope=missing')).every(song => !song.inChurch)).toBe(true)
  expect((await list('editor', '?scope=missing&q=himno')).map(song => song.id)).toEqual([other.id])
  await rememberSongs(db, 'church-a', [other.id])
  expect((await list('editor', '?scope=missing')).map(song => song.id)).toEqual([theirs.id])
})

test('isNew comes from the active church only', async () => {
  const song = await newSong('Canción de ejemplo')
  await db.churchSong.create({ data: { churchId: 'church-a', songId: song.id, isNew: true } })
  await rememberSongs(db, 'church-b', [song.id])
  expect((await list('editor', '?scope=church'))[0]).toMatchObject({ isNew: true, inChurch: true })
  expect((await list('b-editor', '?scope=church'))[0]).toMatchObject({ isNew: false, inChurch: true })
})

test('an invalid scope is a 400', async () => {
  expect((await call('editor', 'GET', '/api/songs?scope=otra')).status).toBe(400)
})

const add = (subject: string, songIds: unknown) => call(subject, 'POST', '/api/songs/church', { songIds })

test('an editor adds several songs to the church and repeating the call adds none', async () => {
  const [one, two] = [await newSong('Canción de ejemplo'), await newSong('Himno ficticio')]
  const first = await add('editor', [one.id, two.id])
  expect(first.status).toBe(200)
  expect(await first.json()).toEqual({ added: 2 })
  expect((await links('church-a')).map(row => row.songId).sort()).toEqual([one.id, two.id].sort())
  expect(await (await add('editor', [one.id, two.id, one.id])).json()).toEqual({ added: 0 })
  expect(await links('church-b')).toEqual([])
})

test('a plain member gets 403 when adding and nothing is stored', async () => {
  const song = await newSong('Canción de ejemplo')
  expect((await add('member', [song.id])).status).toBe(403)
  expect(await db.churchSong.count()).toBe(0)
})

test('an unknown id or a bad body is a 400 and adds none', async () => {
  const song = await newSong('Canción de ejemplo')
  expect((await add('editor', [song.id, 'no-existe'])).status).toBe(400)
  expect((await add('editor', [])).status).toBe(400)
  expect((await add('editor', 'x')).status).toBe(400)
  expect((await call('editor', 'POST', '/api/songs/church', { songIds: [song.id], churchId: 'church-b' })).status).toBe(400)
  expect(await db.churchSong.count()).toBe(0)
})

test('PUT marks a song as new for this church only and creates the link when missing', async () => {
  const song = await newSong('Canción de ejemplo')
  await rememberSongs(db, 'church-b', [song.id])
  const response = await call('editor', 'PUT', `/api/songs/${song.id}/church`, { isNew: true })
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ inChurch: true, isNew: true, visible: true })
  expect(await links('church-a')).toEqual([{ songId: song.id, isNew: true }])
  expect(await links('church-b')).toEqual([{ songId: song.id, isNew: false }])
  expect((await call('editor', 'PUT', `/api/songs/${song.id}/church`, { isNew: false })).status).toBe(200)
  expect(await links('church-a')).toEqual([{ songId: song.id, isNew: false }])
})

test('PUT by a member is a 403 and PUT on an unknown song is a 404', async () => {
  const song = await newSong('Canción de ejemplo')
  expect((await call('member', 'PUT', `/api/songs/${song.id}/church`, { isNew: true })).status).toBe(403)
  expect((await call('editor', 'PUT', '/api/songs/no-existe/church', { isNew: true })).status).toBe(404)
  expect((await call('editor', 'PUT', `/api/songs/${song.id}/church`, { isNew: 'si' })).status).toBe(400)
  expect(await db.churchSong.count()).toBe(0)
})

test('GET tells every member whether the song is in the church, whether it is new and whether they may mark it', async () => {
  const song = await newSong('Canción de ejemplo')
  expect(await (await call('member', 'GET', `/api/songs/${song.id}/church`)).json()).toEqual({ inChurch: false, isNew: false, visible: true, canEdit: false })
  await db.churchSong.create({ data: { churchId: 'church-a', songId: song.id, isNew: true } })
  expect(await (await call('member', 'GET', `/api/songs/${song.id}/church`)).json()).toEqual({ inChurch: true, isNew: true, visible: true, canEdit: false })
  expect(await (await call('editor', 'GET', `/api/songs/${song.id}/church`)).json()).toEqual({ inChurch: true, isNew: true, visible: true, canEdit: true })
  expect(await (await call('b-editor', 'GET', `/api/songs/${song.id}/church`)).json()).toEqual({ inChurch: false, isNew: false, visible: true, canEdit: true })
  expect((await call('member', 'GET', '/api/songs/no-existe/church')).status).toBe(404)
})

test('PATCH song with isNew is a 400 and the lyrics read no longer carries it', async () => {
  const song = await newSong('Canción de ejemplo')
  expect((await call('editor', 'PATCH', `/api/songs/${song.id}`, { title: song.title, author: song.author, isNew: true })).status).toBe(400)
  expect(await (await call('editor', 'GET', `/api/songs/${song.id}/lyrics`)).json()).not.toHaveProperty('isNew')
})

const newService = () => db.service.create({ data: { churchId: 'church-a', directorId: 'person-a', status: 'PUBLISHED', title: 'Servicio de ejemplo', date: new Date('2026-11-15T00:00:00Z') } })

test('adding a song to a setlist links it to the church', async () => {
  const [song, other] = [await newSong('Canción de ejemplo'), await newSong('Himno ficticio')]
  const service = await newService()
  expect((await call('editor', 'POST', `/api/services/${service.id}/setlist/entries`, { songId: song.id })).status).toBe(201)
  expect((await links('church-a')).map(row => row.songId)).toEqual([song.id])
  expect(await links('church-b')).toEqual([])
  expect(other.id).not.toBe(song.id)
})

test('a rejected add to a setlist leaves no link', async () => {
  const song = await newSong('Canción de ejemplo')
  const service = await newService()
  expect((await call('editor', 'POST', `/api/services/${service.id}/setlist/entries`, { songId: song.id })).status).toBe(201)
  await db.churchSong.deleteMany()
  expect((await call('editor', 'POST', `/api/services/${service.id}/setlist/entries`, { songId: song.id })).status).toBe(409)
  expect(await db.churchSong.count()).toBe(0)
  expect((await call('member', 'POST', `/api/services/${service.id}/setlist/entries`, { songId: song.id })).status).toBe(403)
  expect(await db.churchSong.count()).toBe(0)
})

test('creating a song links it to the creator church and duplicating links the copy', async () => {
  const created = await (await call('editor', 'POST', '/api/songs', { title: 'Canción de ejemplo', author: 'Autora Uno' })).json() as { id: string }
  expect((await links('church-a')).map(row => row.songId)).toEqual([created.id])
  const copy = await (await call('editor', 'POST', `/api/songs/${created.id}/duplicate`, { title: 'Canción de ejemplo', author: 'Autor Dos' })).json() as { id: string }
  expect((await links('church-a')).map(row => row.songId).sort()).toEqual([created.id, copy.id].sort())
  expect(await links('church-b')).toEqual([])
  expect((await call('editor', 'POST', '/api/songs', { title: 'Canción de ejemplo', author: 'Autora Uno' })).status).toBe(409)
  expect(await db.churchSong.count()).toBe(2)
})
