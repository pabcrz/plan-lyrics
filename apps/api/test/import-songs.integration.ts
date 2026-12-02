import { afterAll, beforeEach, expect, test } from 'vitest'
import { connectDatabase } from '../src/database.ts'
import { importSongs, type ImportFile } from '../src/import-songs.js'
import { nameKey } from '../src/people-rules.js'

const url = process.env.TEST_DATABASE_URL
if (!url || !/^postgresql:\/\/planlyrics_fixture@127\.0\.0\.1:\d+\/plan_lyrics_access_fixture$/.test(url)) throw new Error('Use pnpm test:db')
const db = connectDatabase(url)

// Only invented songs and texts: no real lyrics ever enter this repository.
const reset = async () => {
  await db.songLyrics.deleteMany()
  await db.song.deleteMany()
}
beforeEach(reset)
afterAll(async () => { await reset(); await db.$disconnect() })

const verse = (label: string, ...lines: string[]) => `{start_of_verse: label="${label}"}\n${lines.join('\n')}\n{end_of_verse}`
const chorus = (label: string, ...lines: string[]) => `{start_of_chorus: label="${label}"}\n${lines.join('\n')}\n{end_of_chorus}`
const file = (name: string, content = verse('E1', 'Línea inventada uno')): ImportFile => ({ file: `${name}.cho`, content })
const newSong = (title: string, author = '') => db.song.create({ data: { title, author, titleKey: nameKey(title), authorKey: nameKey(author) } })
const stored = () => db.songLyrics.findMany({ include: { song: true, sections: { orderBy: { position: 'asc' } } } })

test('creates a song and its unpublished lyrics from a structured file', async () => {
  const report = await importSongs(db, [file('CANTO UNO (ANA LOPEZ)', `${verse('E1', 'uno')}\n${chorus('Coro', 'dos')}`)], true)
  expect(report).toMatchObject({ created: 1, filled: 0, skipped: [], ambiguous: [], problems: [] })
  const [row] = await stored()
  expect(row).toMatchObject({ published: false, song: { title: 'CANTO UNO', author: 'Ana Lopez' } })
  expect(row!.sections.map(({ kind, label, text }) => [kind, label, text])).toEqual([['VERSE', 'Verso 1', 'uno'], ['CHORUS', 'Coro', 'dos']])
})

test('fills an existing song that has no lyrics and keeps its id', async () => {
  const song = await newSong('Canto Dos')
  const report = await importSongs(db, [file('CANTO DOS')], true)
  expect(report).toMatchObject({ created: 0, filled: 1 })
  expect((await stored())[0]!.songId).toBe(song.id)
})

test('never touches a song that already has lyrics, and a second run does nothing', async () => {
  const song = await newSong('Canto Tres')
  await db.songLyrics.create({ data: { songId: song.id, sections: { create: [{ position: 0, kind: 'VERSE', text: 'texto propio' }] } } })
  const first = await importSongs(db, [file('CANTO TRES'), file('CANTO CUATRO')], true)
  expect(first).toMatchObject({ created: 1, skipped: [{ file: 'CANTO TRES.cho' }] })
  const second = await importSongs(db, [file('CANTO TRES'), file('CANTO CUATRO')], true)
  expect(second).toMatchObject({ created: 0, filled: 0, skipped: [{ file: 'CANTO CUATRO.cho' }, { file: 'CANTO TRES.cho' }] })
  expect((await db.lyricsSection.findMany({ where: { lyrics: { songId: song.id } } })).map(row => row.text)).toEqual(['texto propio'])
})

test.each([['A', 'B (ANA LOPEZ)'], ['A (ANA LOPEZ)', 'B']])('files %s and %s of the same title are two songs, whatever sorts first', async (a, b) => {
  const same = (name: string) => file(name, `{title: Tu Canto}\n${verse('E1', 'línea')}`)
  const report = await importSongs(db, [same(a), same(b)], true)
  expect(report).toMatchObject({ created: 2, skipped: [] })
  expect(await db.song.count()).toBe(2)
})

test('a file without author and two lyricless songs with that title is ambiguous and writes nothing', async () => {
  await newSong('Canto Cinco', 'Uno')
  await newSong('Canto Cinco', 'Dos')
  const report = await importSongs(db, [file('CANTO CINCO')], true)
  expect(report).toMatchObject({ created: 0, filled: 0, ambiguous: [{ file: 'CANTO CINCO.cho' }] })
  expect(await db.songLyrics.count()).toBe(0)
})

test('a section that is too long is a problem and the other files still import', async () => {
  const report = await importSongs(db, [file('LARGO', verse('E1', 'x'.repeat(4001))), file('VACIO', '{title: X}'), file('BUENO')], true)
  expect(report).toMatchObject({ created: 1, problems: [{ file: 'LARGO.cho', reason: 'invalid' }, { file: 'VACIO.cho', reason: 'empty' }] })
})

test('the dry run reports like an apply and leaves nothing written, even for two files of the same song', async () => {
  const files = [file('CANTO SEIS'), file('CANTO SEIS', verse('E1', 'otra línea'))]
  const dry = await importSongs(db, files, false)
  expect(await db.song.count()).toBe(0)
  expect(await db.songLyrics.count()).toBe(0)
  expect(await importSongs(db, files, true)).toEqual(dry)
  expect(dry).toMatchObject({ created: 1, skipped: [{ file: 'CANTO SEIS.cho' }] })
})

test('a {chorus} directive stores an order that repeats the chorus', async () => {
  await importSongs(db, [file('CANTO SIETE', `${verse('E1', 'uno')}\n${chorus('Coro', 'dos')}\n${verse('E2', 'tres')}\n{chorus}`)], true)
  const [row] = await stored()
  const chorusRef = row!.sections[1]!.ref
  expect((row!.arrangement as Array<{ ref: string }>).map(entry => entry.ref)).toEqual([row!.sections[0]!.ref, chorusRef, row!.sections[2]!.ref, chorusRef])
})
