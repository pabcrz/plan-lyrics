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
