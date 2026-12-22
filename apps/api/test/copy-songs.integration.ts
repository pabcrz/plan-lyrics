import { afterAll, beforeEach, expect, test } from 'vitest'
import { connectDatabase } from '../src/database.ts'
import { copySongs } from '../src/copy-songs.js'
import type { PrismaClient } from '../src/generated/prisma/client.ts'
import { nameKey } from '../src/people-rules.js'

const url = process.env.TEST_DATABASE_URL
if (!url || !/^postgresql:\/\/planlyrics_fixture@127\.0\.0\.1:\d+\/plan_lyrics_access_fixture$/.test(url)) throw new Error('Use pnpm test:db')
const db = connectDatabase(url)

// Only invented songs and texts: no real lyrics ever enter this repository.
const reset = async () => {
  await db.songLyrics.deleteMany()
  await db.song.deleteMany()
  await db.sectionType.deleteMany({ where: { system: null } })
}
beforeEach(reset)
afterAll(async () => { await reset(); await db.$disconnect() })

// The source is only read through `song.findMany`, so a stub with the same row shape stands in for the other database.
const sourceOf = (songs: unknown[]) => ({ song: { findMany: async ({ where }: { where?: { churchId?: null } }) =>
  where?.churchId === null ? (songs as { churchId?: string }[]).filter(row => !row.churchId) : songs } }) as unknown as PrismaClient
const known = await db.sectionType.findFirstOrThrow({ where: { system: { not: null } }, orderBy: { position: 'asc' } })
const section = (position: number, type: { name: string; nameKey: string; keywords: string[] }) =>
  ({ position, ref: `ref-${position}`, label: String(position + 1), text: `texto ${position}`, chordPro: `[G]texto ${position}`, repeat: 2, type })
const song = (title: string, lyrics: unknown = null) => ({ title, author: 'Ana', titleKey: nameKey(title), authorKey: nameKey('Ana'), bpm: 72, links: ['https://youtu.be/ejemplo'], visibleToCongregation: false, lyrics })
const lyrics = (...sections: ReturnType<typeof section>[]) => ({ version: 3, published: false, key: 'G', arrangement: [{ ref: 'ref-0', times: 2 }], sections })
const custom = { name: 'Etiqueta', nameKey: 'etiqueta', keywords: ['et'] }
const sources = () => [
  song('Canto Uno', lyrics(section(0, known), section(1, custom))),
  song('Canto Dos'),
]
const stored = () => db.song.findMany({ orderBy: { title: 'asc' }, include: { lyrics: { include: { sections: { orderBy: { position: 'asc' } } } } } })

test('a dry run reports the counts and writes nothing', async () => {
  const report = await copySongs(sourceOf(sources()), db, false)
  expect(report).toEqual({ created: 2, skipped: 0, sectionTypesCreated: 1 })
  expect(await stored()).toEqual([])
  expect(await db.sectionType.count({ where: { nameKey: custom.nameKey } })).toBe(0)
})

test('applying creates the songs with their lyrics, sections, key, order and visibility, and the missing section type', async () => {
  const last = (await db.sectionType.aggregate({ _max: { position: true } }))._max.position ?? -1
  expect(await copySongs(sourceOf(sources()), db, true)).toEqual({ created: 2, skipped: 0, sectionTypesCreated: 1 })
  const [one, two] = await stored()
  expect(one).toMatchObject({ title: 'Canto Dos', bpm: 72, links: ['https://youtu.be/ejemplo'], visibleToCongregation: false, lyrics: null })
  expect(two).toMatchObject({
    title: 'Canto Uno', bpm: 72, visibleToCongregation: false,
    lyrics: { version: 3, published: false, key: 'G', arrangement: [{ ref: 'ref-0', times: 2 }] },
  })
  const created = await db.sectionType.findUniqueOrThrow({ where: { nameKey: custom.nameKey } })
  expect(created).toMatchObject({ name: 'Etiqueta', keywords: ['et'], position: last + 1, system: null })
  expect(two!.lyrics!.sections.map(({ position, ref, typeId, label, text, chordPro, repeat }) => ({ position, ref, typeId, label, text, chordPro, repeat }))).toEqual([
    { position: 0, ref: 'ref-0', typeId: known.id, label: '1', text: 'texto 0', chordPro: '[G]texto 0', repeat: 2 },
    { position: 1, ref: 'ref-1', typeId: created.id, label: '2', text: 'texto 1', chordPro: '[G]texto 1', repeat: 2 },
  ])
})

test('a song the target already has is never touched, and running it again creates nothing', async () => {
  await db.song.create({ data: { title: 'Canto Dos', author: 'Ana', titleKey: nameKey('Canto Dos'), authorKey: nameKey('Ana'), bpm: 99 } })
  expect(await copySongs(sourceOf(sources()), db, true)).toEqual({ created: 1, skipped: 1, sectionTypesCreated: 1 })
  expect((await stored()).find(row => row.title === 'Canto Dos')).toMatchObject({ bpm: 99, lyrics: null })
  expect(await copySongs(sourceOf(sources()), db, true)).toEqual({ created: 0, skipped: 2, sectionTypesCreated: 0 })
  expect(await db.song.count()).toBe(2)
})

test('only General is copied: what belongs to a church neither travels nor hides a General song', async () => {
  const church = await db.church.create({ data: { name: 'Iglesia inventada' } })
  await db.song.create({ data: { title: 'Canto Dos', author: 'Ana', titleKey: nameKey('Canto Dos'), authorKey: nameKey('Ana'), churchId: church.id } })
  const theirs = { ...song('Canto Privado'), churchId: 'otra-iglesia' }
  expect(await copySongs(sourceOf([...sources(), theirs]), db, true)).toMatchObject({ created: 2, skipped: 0 })
  expect((await stored()).map(row => [row.title, row.churchId])).toEqual(expect.arrayContaining([['Canto Uno', null], ['Canto Dos', null]]))
  expect(await db.song.count({ where: { title: 'Canto Privado' } })).toBe(0)
  await reset()
  await db.church.delete({ where: { id: church.id } })
})
