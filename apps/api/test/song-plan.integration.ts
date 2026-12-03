import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { connectDatabase } from '../src/database.ts'
import { applySongPlan, type PlanStep } from '../src/song-plan.js'
import { nameKey } from '../src/people-rules.js'
import { seedFixtures } from './fixtures.ts'

const url = process.env.TEST_DATABASE_URL
if (!url || !/^postgresql:\/\/planlyrics_fixture@127\.0\.0\.1:\d+\/plan_lyrics_access_fixture$/.test(url)) throw new Error('Use pnpm test:db')
const db = connectDatabase(url)

// Only invented songs and texts: no real lyrics ever enter this repository.
const reset = async () => {
  await db.setlistEntry.deleteMany()
  await db.service.deleteMany()
  await db.songLyrics.deleteMany()
  await db.song.deleteMany()
}
beforeAll(() => seedFixtures(db))
beforeEach(reset)
afterAll(async () => { await reset(); await db.$disconnect() })

const newSong = (title: string, author = '') => db.song.create({ data: { title, author, titleKey: nameKey(title), authorKey: nameKey(author) } })
const withLyrics = async (title: string, author = '', texts = ['uno', 'dos']) => {
  const song = await newSong(title, author)
  await db.songLyrics.create({ data: { songId: song.id, sections: { create: texts.map((text, position) => ({ position, kind: 'VERSE' as const, text })) } } })
  return song
}
const lyricsOf = (songId: string) => db.songLyrics.findUnique({ where: { songId }, include: { sections: { orderBy: { position: 'asc' } } } })
const songs = () => db.song.findMany({ orderBy: [{ titleKey: 'asc' }, { authorKey: 'asc' }], select: { title: true, author: true } })

test('a step without find creates the song with its title as lyrics, its key and unpublished', async () => {
  const report = await applySongPlan(db, [{ op: 'song', title: 'Canto Nuevo', author: 'Ana Lopez', key: 'Bb' }], true)
  expect(report).toEqual({ applied: true, steps: [{ label: 'Canto Nuevo — Ana Lopez', outcome: 'created' }] })
  const [song] = await db.song.findMany({ include: { lyrics: { include: { sections: true } } } })
  expect(song).toMatchObject({ title: 'Canto Nuevo', author: 'Ana Lopez', lyrics: { key: 'Bb', published: false, sections: [{ kind: 'VERSE', label: null, text: 'Canto Nuevo' }] } })
})

test('a step without find on an existing song only sets the key, keeping its lyrics', async () => {
  const song = await withLyrics('Canto Uno', 'Ana Lopez')
  const report = await applySongPlan(db, [{ op: 'song', title: 'CANTO UNO', author: 'ana lopez', key: 'G' }], true)
  expect(report.steps).toEqual([{ label: 'CANTO UNO — ana lopez', outcome: 'updated' }])
  expect(await lyricsOf(song.id)).toMatchObject({ key: 'G', version: 2, sections: [{ text: 'uno' }, { text: 'dos' }] })
  expect(await songs()).toEqual([{ title: 'Canto Uno', author: 'Ana Lopez' }])
})

test('find renames the song and sets its author and key, keeping its id and lyrics', async () => {
  const song = await withLyrics('Canto Dos Largo')
  await applySongPlan(db, [{ op: 'song', find: { title: 'Canto Dos Largo', author: '' }, title: 'Canto Dos', author: 'Juan Perez', key: 'F#m' }], true)
  expect(await db.song.findUniqueOrThrow({ where: { id: song.id } })).toMatchObject({ title: 'Canto Dos', author: 'Juan Perez', titleKey: 'canto dos', authorKey: 'juan perez' })
  expect(await lyricsOf(song.id)).toMatchObject({ key: 'F#m', sections: [{ text: 'uno' }, { text: 'dos' }] })
})

test('a step without key keeps the stored one', async () => {
  const song = await withLyrics('Canto Once', 'Jar')
  await db.songLyrics.update({ where: { songId: song.id }, data: { key: 'E' } })
  await applySongPlan(db, [{ op: 'song', find: { title: 'Canto Once', author: 'Jar' }, title: 'Canto Once', author: 'Ana Lopez' }], true)
  expect(await db.song.findUniqueOrThrow({ where: { id: song.id } })).toMatchObject({ author: 'Ana Lopez' })
  expect(await lyricsOf(song.id)).toMatchObject({ key: 'E', version: 1 })
})

test('a found song without lyrics gets its title as lyrics with the key', async () => {
  const song = await newSong('Canto Tres')
  await applySongPlan(db, [{ op: 'song', find: { title: 'Canto Tres', author: '' }, title: 'Canto Tres', author: '', key: 'Am' }], true)
  expect(await lyricsOf(song.id)).toMatchObject({ key: 'Am', published: false, sections: [{ text: 'Canto Tres' }] })
})

test('copyLyricsFrom gives a new version the sections and order of another song', async () => {
  const source = await withLyrics('Canto Cuatro', 'Uno', ['estrofa', 'coro'])
  const [verse, chorus] = (await lyricsOf(source.id))!.sections
  await db.songLyrics.update({ where: { songId: source.id }, data: { arrangement: [{ ref: verse!.ref, times: 1 }, { ref: chorus!.ref, times: 2 }] } })
  await applySongPlan(db, [{ op: 'song', title: 'Canto Cuatro', author: 'Dos', key: 'Cm', copyLyricsFrom: { title: 'Canto Cuatro', author: 'Uno' } }], true)
  const copy = await db.song.findFirstOrThrow({ where: { authorKey: 'dos' } })
  const lyrics = (await lyricsOf(copy.id))!
  expect(lyrics).toMatchObject({ key: 'Cm', published: false, sections: [{ text: 'estrofa' }, { text: 'coro' }] })
  expect(lyrics.arrangement).toEqual([{ ref: lyrics.sections[0]!.ref, times: 1 }, { ref: lyrics.sections[1]!.ref, times: 2 }])
  expect((await lyricsOf(source.id))!.sections.map(section => section.text)).toEqual(['estrofa', 'coro'])
})

test('delete removes an unused song with its lyrics', async () => {
  await withLyrics('Canto Cinco')
  const report = await applySongPlan(db, [{ op: 'delete', find: { title: 'Canto Cinco', author: '' } }], true)
  expect(report.steps).toEqual([{ label: 'Canto Cinco', outcome: 'deleted' }])
  expect(await db.song.count()).toBe(0)
})

test('any problem leaves the whole plan unwritten: missing, collision and a song in use', async () => {
  const used = await withLyrics('Canto Seis')
  const service = await db.service.create({ data: { churchId: 'church-a', directorId: 'person-a', title: 'Servicio de ejemplo', date: new Date('2026-11-15T00:00:00Z') } })
  await db.setlistEntry.create({ data: { serviceId: service.id, position: 0, songId: used.id } })
  await withLyrics('Canto Siete', 'Ana')
  const steps: PlanStep[] = [
    { op: 'song', title: 'Canto Ocho', author: '', key: 'C' },
    { op: 'song', find: { title: 'No Existe', author: '' }, title: 'No Existe', author: '', key: 'C' },
    { op: 'song', find: { title: 'Canto Siete', author: 'Ana' }, title: 'Canto Seis', author: '', key: 'C' },
    { op: 'delete', find: { title: 'Canto Seis', author: '' } },
  ]
  const report = await applySongPlan(db, steps, true)
  expect(report).toEqual({ applied: false, steps: [
    { label: 'Canto Ocho', outcome: 'created' },
    { label: 'No Existe', outcome: 'missing' },
    { label: 'Canto Seis', outcome: 'collision' },
    { label: 'Canto Seis', outcome: 'in-use' },
  ] })
  expect(await songs()).toEqual([{ title: 'Canto Seis', author: '' }, { title: 'Canto Siete', author: 'Ana' }])
})

test('the dry run reports like an apply and writes nothing', async () => {
  await withLyrics('Canto Nueve')
  const steps: PlanStep[] = [{ op: 'song', title: 'Canto Nueve', author: '', key: 'D' }, { op: 'song', title: 'Canto Diez', author: '', key: 'E' }]
  const dry = await applySongPlan(db, steps, false)
  expect(dry).toEqual({ applied: false, steps: [{ label: 'Canto Nueve', outcome: 'updated' }, { label: 'Canto Diez', outcome: 'created' }] })
  expect(await songs()).toEqual([{ title: 'Canto Nueve', author: '' }])
  expect((await applySongPlan(db, steps, true)).steps).toEqual(dry.steps)
})
