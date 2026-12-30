import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { createApp } from '../src/app.js'
import { connectDatabase } from '../src/database.ts'
import { nameKey } from '../src/people-rules.js'
import { seedFixtures } from './fixtures.ts'
import { sessionFixture } from './session-fixture.mjs'

// Versions over shared lyrics. Only fictitious songs and texts, invented for these tests.
const url = process.env.TEST_DATABASE_URL
if (!url || !/^postgresql:\/\/planlyrics_fixture@127\.0\.0\.1:\d+\/plan_lyrics_access_fixture$/.test(url)) throw new Error('Use pnpm test:db')
const db = connectDatabase(url)
const fixture = sessionFixture()
const api = createApp(fixture.config, db)
const reset = async () => {
  await db.churchSong.deleteMany()
  await db.songLyrics.deleteMany()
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
type Section = { ref: string; type: string; text: string; chordPro: string | null; ownText?: boolean; reviewChords?: boolean }
type Lyrics = { version: number; sections: Section[] }
const read = async (subject: string, id: string) => (await (await call(subject, 'GET', `/api/songs/${id}/lyrics`)).json()) as Lyrics
/** Saves the lyrics of a song as the editor does: every section, keeping its ref. */
async function save(subject: string, id: string, change: (sections: Section[]) => Array<Partial<Section>>) {
  const { version, sections } = await read(subject, id)
  const body = change(sections).map(({ ref, type, chordPro, text }) => ({ ...(ref ? { ref } : {}), type, ...(chordPro ? { chordPro } : { text, chordPro: null }) }))
  expect((await call(subject, 'PUT', `/api/songs/${id}/lyrics`, { version, sections: body })).status).toBe(200)
}
const chorded = (section: Section | undefined, chordPro: string) => ({ ...section!, chordPro, text: undefined })
const versionOf = async (subject: string, id: string, title: string) => {
  const response = await call(subject, 'POST', `/api/songs/${id}/duplicate`, { title, author: 'Autora Uno' })
  expect(response.status).toBe(201)
  return ((await response.json()) as { id: string }).id
}
async function original() {
  const verse = await db.sectionType.findFirstOrThrow({ where: { system: 'VERSE' } })
  const chorus = await db.sectionType.findFirstOrThrow({ where: { system: 'CHORUS' } })
  const { id } = await db.song.create({ data: { title: 'Canto base', author: 'Autora Uno', titleKey: nameKey('Canto base'), authorKey: nameKey('Autora Uno') } })
  const sections = [{ type: verse.id, chordPro: '[G]Camino bajo el [C]cielo' }, { type: chorus.id, chordPro: '[D]Canto de la [G]tarde' }]
  expect((await call('combined', 'PUT', `/api/songs/${id}/lyrics`, { version: 0, sections })).status).toBe(200)
  return { id, verse: verse.id }
}

test('a version made by a church is private to it and hangs from the root original', async () => {
  const { id } = await original()
  const acoustic = await versionOf('editor', id, 'Canto base acústico')
  const again = await versionOf('editor', acoustic, 'Canto base acústico 2')
  const general = await versionOf('owner', id, 'Canto base a dos voces')
  const rows = await db.song.findMany({ where: { id: { in: [acoustic, again, general] } }, select: { id: true, churchId: true, baseSongId: true } })
  expect(new Set(rows.map(row => row.baseSongId))).toEqual(new Set([id]))
  expect(Object.fromEntries(rows.map(row => [row.id, row.churchId]))).toEqual({ [acoustic]: 'church-a', [again]: 'church-a', [general]: null })
  expect((await call('b-editor', 'GET', `/api/songs/${acoustic}/lyrics`)).status).toBe(404)
})

test('a version has its own chords and follows the corrections of the sections it shares', async () => {
  const { id } = await original()
  const a = await versionOf('editor', id, 'Canto base acústico')
  const b = await versionOf('b-editor', id, 'Canto base de la iglesia B')
  await save('editor', a, ([verse, chorus]) => [chorded(verse, '[Am]Camino bajo el [F]cielo'), chorus!])
  await save('b-editor', b, ([verse, chorus]) => [verse!, chorded(chorus, '[E]Coro propio de la [A]iglesia')])
  const before = await read('editor', a)
  expect((await read('b-editor', b)).sections.map(section => section.ownText ?? false)).toEqual([false, true])

  await save('combined', id, ([verse, chorus]) => [chorded(verse, 'Una línea nueva\n[G]Camino bajo el [C]ciélo'), chorded(chorus, '[D]Canto de la [G]noche')])

  const afterA = await read('editor', a)
  expect(afterA.version).toBe(before.version + 1)
  expect(afterA.sections.map(section => section.chordPro)).toEqual(['Una línea nueva\n[Am]Camino bajo el [F]ciélo', '[D]Canto de la [G]noche'])
  // A replaced word asks for review; an accent and a new line do not.
  expect(afterA.sections.map(section => section.reviewChords ?? false)).toEqual([false, true])
  const afterB = await read('b-editor', b)
  expect(afterB.sections.map(section => section.chordPro)).toEqual(['Una línea nueva\n[G]Camino bajo el [C]ciélo', '[E]Coro propio de la [A]iglesia'])
})

test('a section added to the original stays out of its versions, and one removed stays in them as their own', async () => {
  const { id, verse } = await original()
  const version = await versionOf('editor', id, 'Canto base acústico')
  await save('combined', id, ([first]) => [{ type: verse, chordPro: '[G]Sección nueva al inicio' }, first!])
  const { sections } = await read('editor', version)
  expect(sections.map(section => [section.chordPro, section.ownText ?? false])).toEqual([['[G]Camino bajo el [C]cielo', false], ['[D]Canto de la [G]tarde', true]])
})

test('the review mark stays until the section is saved with a change', async () => {
  const { id } = await original()
  const version = await versionOf('editor', id, 'Canto base acústico')
  await save('combined', id, ([verse, chorus]) => [verse!, chorded(chorus, '[D]Canto de la [G]noche')])
  await save('editor', version, ([verse, chorus]) => [chorded(verse, '[Am]Camino bajo el [C]cielo'), chorus!])
  expect((await read('editor', version)).sections[1]!.reviewChords).toBe(true)
  await save('editor', version, ([verse, chorus]) => [verse!, chorded(chorus, '[D]Canto de la [Em]noche')])
  expect((await read('editor', version)).sections[1]!.reviewChords).toBeUndefined()
})

test('the review mark is cleared by saying the chords were reviewed, without changing the section', async () => {
  const { id } = await original()
  const version = await versionOf('editor', id, 'Canto base acústico')
  await save('combined', id, ([verse, chorus]) => [verse!, chorded(chorus, '[D]Canto de la [G]noche')])
  const { version: number, sections } = await read('editor', version)
  const body = sections.map(({ ref, type, chordPro }) => ({ ref, type, chordPro, reviewed: true }))
  expect((await call('editor', 'PUT', `/api/songs/${version}/lyrics`, { version: number, sections: body })).status).toBe(200)
  expect((await read('editor', version)).sections.map(section => section.reviewChords ?? false)).toEqual([false, false])
})

test('the last notice follows the song into the church version, so nobody hears that the list changed', async () => {
  const { id } = await original()
  const told = JSON.stringify([[id, null, null, null, null, null]])
  const service = await db.service.create({ data: { churchId: 'church-a', title: 'Servicio ficticio', date: new Date('2026-11-15T00:00:00Z'), slot: 'SINGLE', notified: { setlist: told, songs: true, team: {} }, setlist: { create: [{ position: 0, songId: id }] } } })
  await save('editor', id, ([first, second]) => [chorded(first, '[A]Camino sobre el mar'), second!])
  const entry = await db.setlistEntry.findFirstOrThrow({ where: { serviceId: service.id } })
  expect(entry.songId).not.toBe(id)
  const after = await db.service.findUniqueOrThrow({ where: { id: service.id } })
  expect((after.notified as { setlist: string }).setlist).toBe(told.replace(id, entry.songId!))
  await db.service.delete({ where: { id: service.id } })
})
