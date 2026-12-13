import { readFileSync } from 'node:fs'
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
// Thursday 12 Nov 2026, 12:00 in Mexico City.
const clock = new Date('2026-11-12T18:00:00Z')
const api = createApp(fixture.config, db, () => clock, { shareSecret: 'fixture-share-secret-fixture-share-secret', publicLimiter: createLimiter({ limit: 10_000, windowMs: 60_000 }) })

// Only invented songs and texts: no real lyrics ever enter this repository.
const reset = async () => {
  await db.shareLink.deleteMany()
  await db.service.deleteMany()
  await db.songLyrics.deleteMany()
  await db.song.deleteMany()
  // The section type catalog goes back to the one the migration seeds.
  await db.sectionType.deleteMany({ where: { id: { notIn: catalog.map(type => type.id) } } })
  for (const { id, ...type } of catalog) await db.sectionType.update({ where: { id }, data: type })
}
let catalog: Array<{ id: string; name: string; nameKey: string; keywords: string[]; position: number }> = []
beforeAll(async () => {
  await seedFixtures(db)
  catalog = await db.sectionType.findMany({ select: { id: true, name: true, nameKey: true, keywords: true, position: true } })
})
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
const path = (songId: string) => `/api/songs/${songId}/lyrics`
const verse = (text = 'Primera línea inventada\nSegunda línea inventada') => ({ type: 'verso', text })
const chorus = (text = 'Coro inventado', repeat = 1) => ({ type: 'coro', text, repeat })
const put = (subject: string | undefined, songId: string, body: unknown) => call(subject, 'PUT', path(songId), body)
type Lyrics = { version: number; published: boolean; key: string | null; canEdit: boolean; sections: Array<{ type: string; typeName: string; label: string | null; text: string; chordPro: string | null; repeat: number }> }
const read = async (subject: string, songId: string) => json<Lyrics>(await call(subject, 'GET', path(songId)))

test('everyone who sees the library reads the lyrics, the internal data included, and an empty song answers an empty lyrics', async () => {
  const song = await newSong()
  for (const subject of ['member', 'editor', 'admin', 'library', 'owner', 'multi']) {
    const response = await call(subject, 'GET', path(song.id))
    expect(response.status, subject).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await json(response)).toEqual({ title: song.title, author: song.author, bpm: null, links: [], visibleToCongregation: true, isNew: false, version: 0, published: false, key: null, canEdit: ['library', 'owner', 'editor', 'admin'].includes(subject), sections: [], order: [] })
  }
  await put('library', song.id, { version: 0, sections: [verse(), chorus()] })
  expect((await read('member', song.id)).sections.map(section => [section.type, section.typeName])).toEqual([['verso', 'Verso'], ['coro', 'Coro']])
})

test('without a session, without any access, or for a song that does not exist, nothing is read', async () => {
  const song = await newSong()
  expect((await call(undefined, 'GET', path(song.id))).status).toBe(401)
  expect((await call(undefined, 'PUT', path(song.id), { version: 0, sections: [] })).status).toBe(401)
  // An account manager with no church and no library access sees no library.
  expect((await call('accounts', 'GET', path(song.id))).status).toBe(403)
  expect((await call('member', 'GET', path('does-not-exist'))).status).toBe(404)
})

test('the owner, library editors and church administrators and editors write; a plain member never does, and nothing is stored when refused', async () => {
  const song = await newSong()
  for (const subject of ['member', 'accounts']) {
    const response = await put(subject, song.id, { version: 0, sections: [verse()] })
    expect(response.status, subject).toBe(403)
  }
  // The refusal comes before validation and before looking for the song.
  expect((await put('member', song.id, { nonsense: true })).status).toBe(403)
  expect((await put('member', 'does-not-exist', { version: 0, sections: [] })).status).toBe(403)
  expect(await db.songLyrics.count()).toBe(0)
  for (const subject of ['library', 'owner', 'combined', 'editor', 'admin', 'b-editor']) {
    await db.songLyrics.deleteMany()
    expect((await put(subject, song.id, { version: 0, sections: [verse()] })).status, subject).toBe(200)
  }
})

test('a new lyrics keeps its sections in order, with type, label and repeat, and starts published at version 1', async () => {
  const song = await newSong()
  const response = await put('library', song.id, { version: 0, sections: [
    { type: 'intro', text: 'Intro inventada' }, { type: 'verso', label: '1', text: 'Verso uno\nVerso dos' }, chorus('Coro uno', 2), { type: 'puente', text: 'Puente inventado' }, { type: 'final', text: 'Cierre inventado' },
  ] })
  expect(response.status).toBe(200)
  const saved = await json<Lyrics>(response)
  expect(saved).toEqual({ title: song.title, author: song.author, bpm: null, links: [], visibleToCongregation: true, isNew: false, version: 1, published: true, key: null, canEdit: true, sections: [
    { type: 'intro', typeName: 'Intro', label: null, text: 'Intro inventada', chordPro: null, repeat: 1, ref: expect.any(String) },
    { type: 'verso', typeName: 'Verso', label: '1', text: 'Verso uno\nVerso dos', chordPro: null, repeat: 1, ref: expect.any(String) },
    { type: 'coro', typeName: 'Coro', label: null, text: 'Coro uno', chordPro: null, repeat: 2, ref: expect.any(String) },
    { type: 'puente', typeName: 'Puente', label: null, text: 'Puente inventado', chordPro: null, repeat: 1, ref: expect.any(String) },
    { type: 'final', typeName: 'Final', label: null, text: 'Cierre inventado', chordPro: null, repeat: 1, ref: expect.any(String) },
  ], order: [1, 1, 2, 1, 1].map((times, section) => ({ section, times })) })
  expect(await read('member', song.id)).toEqual({ ...saved, canEdit: false })
})

test('every replacement bumps the version, replaces the sections and respects the optimistic check', async () => {
  const song = await newSong()
  await put('library', song.id, { version: 0, sections: [verse(), chorus()] })
  // The second editor still holds version 0 or 1 from before: both are refused and nothing changes.
  const stale = await put('owner', song.id, { version: 0, sections: [chorus('Texto pisado')] })
  expect(stale.status).toBe(409)
  expect(await json(stale)).toEqual({ error: 'Lyrics changed', version: 1 })
  const second = await put('owner', song.id, { version: 1, sections: [chorus('Solo el coro')] })
  expect(await json<Lyrics>(second)).toMatchObject({ version: 2, sections: [{ type: 'coro', text: 'Solo el coro' }] })
  expect((await put('library', song.id, { version: 1, sections: [verse()] })).status).toBe(409)
  expect((await read('member', song.id)).sections).toHaveLength(1)
  expect(await db.lyricsSection.count()).toBe(1)
})

test('two creations at once leave exactly one winner and the other gets the conflict', async () => {
  const song = await newSong()
  const results = await Promise.all([put('library', song.id, { version: 0, sections: [verse('Texto A')] }), put('owner', song.id, { version: 0, sections: [verse('Texto B')] })])
  expect(results.map(result => result.status).sort()).toEqual([200, 409])
  expect(await db.songLyrics.count()).toBe(1)
  expect((await read('member', song.id)).version).toBe(1)
})

test('invalid bodies are refused with 400 and change nothing; a missing song is 404 for an editor', async () => {
  const song = await newSong()
  await put('library', song.id, { version: 0, sections: [verse('Texto estable')] })
  for (const body of [
    { version: 1 }, { sections: [verse()] }, { version: 1, sections: [{ type: 'solo', text: 'x' }] }, { version: 1, sections: [{ type: 'verso', text: '  ' }] },
    { version: 1, sections: [verse()], extra: 1 }, { version: 1, sections: [{ ...verse(), chords: 'G C' }] }, { version: 1, sections: [{ ...chorus(), repeat: 99 }] },
    { version: 1, sections: Array.from({ length: 61 }, () => verse()) }, { version: 1, published: true, sections: [] }, { version: 1, published: 'yes', sections: [verse()] },
  ]) expect((await put('library', song.id, body)).status, JSON.stringify(body).slice(0, 60)).toBe(400)
  expect((await call('library', 'PUT', path(song.id))).status).toBe(400)
  expect((await read('member', song.id))).toMatchObject({ version: 1, sections: [{ text: 'Texto estable' }] })
  expect((await put('library', 'does-not-exist', { version: 0, sections: [verse()] })).status).toBe(404)
})

test('a section type that the library does not have is refused with 400 and changes nothing', async () => {
  const song = await newSong()
  await put('library', song.id, { version: 0, sections: [verse('Texto estable')] })
  expect((await put('library', song.id, { version: 1, sections: [verse(), { type: 'no-existe', text: 'x' }] })).status).toBe(400)
  expect(await read('member', song.id)).toMatchObject({ version: 1, sections: [{ type: 'verso', text: 'Texto estable' }] })
})

test('the section types of the library are read in their order by any member, never without a session', async () => {
  expect((await call(undefined, 'GET', '/api/section-types')).status).toBe(401)
  expect((await call('accounts', 'GET', '/api/section-types')).status).toBe(403)
  const response = await call('member', 'GET', '/api/section-types')
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('no-store')
  const types = await json<Array<{ id: string; name: string; keywords: string[]; system: string | null; position: number }>>(response)
  expect(types.map(type => type.name)).toEqual(['Intro', 'Verso', 'Precoro', 'Coro', 'Puente', 'Instrumental', 'Outro', 'Final'])
  expect(types.find(type => type.id === 'verso')).toEqual({ id: 'verso', name: 'Verso', keywords: ['estrofa', 'estr', 'e', 'verse'], system: 'VERSE', position: 1, uses: 0 })
  expect(types.filter(type => type.system).map(type => [type.id, type.system])).toEqual([['verso', 'VERSE'], ['coro', 'CHORUS']])
})

test('a section type in use cannot be deleted', async () => {
  const song = await newSong()
  await put('library', song.id, { version: 0, sections: [chorus()] })
  await expect(db.sectionType.delete({ where: { id: 'coro' } })).rejects.toThrow()
})

const types = '/api/section-types'
type Type = { id: string; name: string; keywords: string[]; system: string | null; position: number; uses: number }
const list = async () => json<Type[]>(await call('member', 'GET', types))

test('an editor of the library creates a type at the end of the catalog, with its keywords cleaned', async () => {
  const response = await call('library', 'POST', types, { name: '  Pre  final ', keywords: [' Despedida ', 'despedida', 'DESPEDÍDA', 'adiós'] })
  expect(response.status).toBe(201)
  expect(response.headers.get('cache-control')).toBe('no-store')
  const created = await json<Type>(response)
  expect(created).toEqual({ id: expect.any(String), name: 'Pre final', keywords: ['despedida', 'adiós'], system: null, position: 8, uses: 0 })
  expect((await list()).at(-1)).toEqual(created)
  expect(await db.sectionType.findUnique({ where: { id: created.id }, select: { nameKey: true } })).toEqual({ nameKey: 'pre final' })
  for (const body of [{ name: ' ' }, { name: 'x'.repeat(41) }, { name: 'Otro', keywords: ['x'.repeat(31)] }, { name: 'Otro', extra: true }, {}])
    expect((await call('library', 'POST', types, body)).status, JSON.stringify(body).slice(0, 40)).toBe(400)
})

test('a type is renamed and its keywords replaced, Verso included; a missing type is 404', async () => {
  const response = await call('owner', 'PATCH', `${types}/verso`, { name: 'Estrofa', keywords: ['verse', 'e'] })
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(await json(response)).toEqual({ id: 'verso', name: 'Estrofa', keywords: ['verse', 'e'], system: 'VERSE', position: 1, uses: 0 })
  expect(await json(await call('owner', 'PATCH', `${types}/puente`, { keywords: ['bridge', 'enlace'] }))).toMatchObject({ name: 'Puente', keywords: ['bridge', 'enlace'] })
  expect((await call('owner', 'PATCH', `${types}/no-existe`, { name: 'Nada' })).status).toBe(404)
  expect((await call('owner', 'PATCH', `${types}/puente`, { name: '' })).status).toBe(400)
})

test('a name or keyword another type already answers to is refused with 409 and changes nothing', async () => {
  const name = await call('library', 'POST', types, { name: 'CORO' })
  expect(name.status).toBe(409)
  expect(await json(name)).toEqual({ error: 'Name taken' })
  expect(await json(await call('library', 'PATCH', `${types}/puente`, { name: 'Estrofa' }))).toEqual({ error: 'Name taken' })
  const keyword = await call('library', 'PATCH', `${types}/puente`, { keywords: ['bridge', 'Chorus'] })
  expect(keyword.status).toBe(409)
  expect(await json(keyword)).toEqual({ error: 'Keyword taken', keyword: 'chorus' })
  expect(await json(await call('library', 'POST', types, { name: 'Nuevo', keywords: ['verso'] }))).toEqual({ error: 'Keyword taken', keyword: 'verso' })
  expect((await list()).map(type => type.name)).toEqual(['Intro', 'Verso', 'Precoro', 'Coro', 'Puente', 'Instrumental', 'Outro', 'Final'])
  expect((await list()).find(type => type.id === 'puente')?.keywords).toEqual(['bridge'])
})

test('only a type no section uses is deleted; one in use says how many, and Verso and Coro never go', async () => {
  const created = await json<Type>(await call('library', 'POST', types, { name: 'Interludio' }))
  const deleted = await call('library', 'DELETE', `${types}/${created.id}`)
  expect(deleted.status).toBe(204)
  expect(deleted.headers.get('cache-control')).toBe('no-store')
  expect((await list()).some(type => type.id === created.id)).toBe(false)
  expect((await call('library', 'DELETE', `${types}/${created.id}`)).status).toBe(404)
  const song = await newSong()
  await put('library', song.id, { version: 0, sections: [{ type: 'puente', text: 'Puente inventado' }, { type: 'puente', label: '2', text: 'Otro puente inventado' }] })
  expect((await list()).find(type => type.id === 'puente')?.uses).toBe(2)
  const used = await call('library', 'DELETE', `${types}/puente`)
  expect(used.status).toBe(409)
  expect(await json(used)).toEqual({ error: 'Type in use', sections: 2 })
  for (const id of ['verso', 'coro']) {
    const response = await call('library', 'DELETE', `${types}/${id}`)
    expect(response.status, id).toBe(409)
    expect(await json(response)).toEqual({ error: 'Protected type' })
  }
  expect(await db.sectionType.count()).toBe(8)
})

test('who only reads the library changes nothing in the catalog, and without a session nothing is answered', async () => {
  for (const subject of ['member', 'accounts']) {
    expect((await call(subject, 'POST', types, { name: 'Nuevo' })).status, subject).toBe(403)
    expect((await call(subject, 'PATCH', `${types}/puente`, { name: 'Otro' })).status, subject).toBe(403)
    expect((await call(subject, 'DELETE', `${types}/outro`)).status, subject).toBe(403)
    // The refusal comes before validation and before looking for the type.
    expect((await call(subject, 'PATCH', `${types}/no-existe`, { nonsense: true })).status, subject).toBe(403)
  }
  for (const [method, path] of [['POST', types], ['PATCH', `${types}/puente`], ['DELETE', `${types}/outro`]] as const)
    expect((await call(undefined, method, path, {})).status, method).toBe(401)
  expect((await list()).map(type => [type.id, type.name])).toEqual([...catalog].sort((a, b) => a.position - b.position).map(type => [type.id, type.name]))
})

test('the database itself refuses sections out of bounds and a second lyrics for the same song', async () => {
  const song = await newSong()
  const lyrics = await db.songLyrics.create({ data: { songId: song.id } })
  await expect(db.songLyrics.create({ data: { songId: song.id } })).rejects.toThrow()
  for (const data of [{ position: -1 }, { text: '' }, { repeat: 0 }, { repeat: 9 }, { label: '' }]) {
    await expect(db.lyricsSection.create({ data: { lyricsId: lyrics.id, position: 0, typeId: 'verso', text: 'ok', ...data } }), JSON.stringify(data)).rejects.toThrow()
  }
  await db.lyricsSection.create({ data: { lyricsId: lyrics.id, position: 0, typeId: 'verso', text: 'ok' } })
  await expect(db.lyricsSection.create({ data: { lyricsId: lyrics.id, position: 0, typeId: 'coro', text: 'again' } })).rejects.toThrow()
  // A song with lyrics cannot be deleted by accident.
  await expect(db.song.delete({ where: { id: song.id } })).rejects.toThrow()
})

test('a new lyrics with sections is published by default, an absent flag keeps it, and false takes it back', async () => {
  const song = await newSong()
  await put('library', song.id, { version: 0, sections: [verse()] })
  expect((await read('member', song.id)).published).toBe(true)
  expect((await json<Lyrics>(await put('library', song.id, { version: 1, sections: [verse()], published: true }))).published).toBe(true)
  expect((await json<Lyrics>(await put('library', song.id, { version: 2, sections: [verse('Texto corregido')] }))).published).toBe(true)
  expect((await json<Lyrics>(await put('library', song.id, { version: 3, sections: [verse('Texto corregido')], published: false }))).published).toBe(false)
  // A plain member cannot publish.
  expect((await put('member', song.id, { version: 4, sections: [verse()], published: true })).status).toBe(403)
  expect((await read('member', song.id)).published).toBe(false)
  // Saved without sections it is not published, and a new lyrics can be saved private from the start.
  const empty = await newSong('Sin secciones ficticia')
  expect((await json<Lyrics>(await put('library', empty.id, { version: 0, sections: [] }))).published).toBe(false)
  const secret = await newSong('Reservada ficticia')
  expect((await json<Lyrics>(await put('library', secret.id, { version: 0, sections: [verse()], published: false }))).published).toBe(false)
})

// The public view: a service with three songs (published, private, no lyrics) in a church, shared as a congregation link.
async function sharedService() {
  const service = await db.service.create({ data: { churchId: 'church-a', directorId: 'person-a', title: 'Servicio ficticio', status: 'PUBLISHED', date: new Date('2026-11-13T00:00:00Z'), time: '19:30' } })
  const [open, closed, bare] = [await newSong('Canción pública', 'Autora Uno'), await newSong('Canción privada', 'Autor Dos'), await newSong('Canción sin letra', 'Autor Tres')]
  await db.setlistEntry.createMany({ data: [open, closed, bare].map((song, position) => ({ serviceId: service.id, position, songId: song.id, key: 'G', link: 'https://youtu.be/abc' })) })
  await put('library', open.id, { version: 0, sections: [{ type: 'verso', label: '1', text: 'Verso público inventado' }, chorus('Coro público inventado', 2)], published: true })
  await put('library', closed.id, { version: 0, sections: [verse('Texto privado inventado')], published: false })
  return { open, closed, bare }
}
const link = async (version = 'CONGREGATION') => json(await call('editor', 'POST', '/api/share-links', { version, scope: { kind: 'range', from: '2026-11-01', to: '2026-11-30' } }))
const view = (made: { path: string }) => call(undefined, 'GET', `/api/public${made.path.replace('/m/', '/links/')}`)
type Entry = { kind: string; title: string; lyrics?: unknown }
const setlistOf = async (response: Response) => (await json(response)).services[0].setlist as Entry[]

test('the congregation view shows the lyrics of published songs only, in order, and nothing of the others', async () => {
  await sharedService()
  const made = await link()
  const response = await view(made)
  expect(response.status).toBe(200)
  const setlist = await setlistOf(response)
  expect(setlist).toEqual([
    { kind: 'SONG', title: 'Canción pública', author: 'Autora Uno', lyrics: [{ name: 'Verso 1', text: 'Verso público inventado', repeat: 1 }, { name: 'Coro', text: 'Coro público inventado', repeat: 2 }] },
    { kind: 'SONG', title: 'Canción privada', author: 'Autor Dos' },
    { kind: 'SONG', title: 'Canción sin letra', author: 'Autor Tres' },
  ])
  // An unpublished lyrics and a song without lyrics look alike, and no internal field travels.
  const body = JSON.stringify(await json(await view(made)))
  for (const leaked of ['Texto privado inventado', '"version":1', 'published', 'youtu.be', '"key"', '"id"', 'songId', 'chords']) expect(body).not.toContain(leaked)
})

test('the public view keeps its headers, and publishing or unpublishing is reflected at once', async () => {
  const { open, closed } = await sharedService()
  const made = await link()
  const response = await view(made)
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow, noarchive')
  expect(response.headers.get('referrer-policy')).toBe('no-referrer')
  await put('library', closed.id, { version: 1, sections: [verse('Texto privado inventado')], published: true })
  await put('library', open.id, { version: 1, sections: [verse('Texto editado inventado')], published: true })
  expect((await setlistOf(await view(made))).map(entry => entry.lyrics !== undefined)).toEqual([true, true, false])
  expect(JSON.stringify(await json(await view(made)))).toContain('Texto editado inventado')
  await put('library', open.id, { version: 2, sections: [verse('Texto editado inventado')], published: false })
  await put('library', closed.id, { version: 2, sections: [verse('Texto privado inventado')], published: false })
  expect((await setlistOf(await view(made))).some(entry => 'lyrics' in entry)).toBe(false)
})

test('the ministry versions with a setlist carry the published lyrics too, never chords', async () => {
  await sharedService()
  for (const version of ['PRAISE', 'FULL']) {
    const made = await link(version)
    const setlist = await setlistOf(await view(made))
    expect(setlist.map(entry => entry.lyrics), version).toEqual([
      [{ name: 'Verso 1', text: 'Verso público inventado', repeat: 1 }, { name: 'Coro', text: 'Coro público inventado', repeat: 2 }], undefined, undefined,
    ])
    const body = JSON.stringify(await json(await view(made)))
    for (const leaked of ['Texto privado inventado', 'published', '"id"', 'songId', 'chords', 'arrangement']) expect(body, version).not.toContain(leaked)
  }
})

test('a link that is revoked, unknown or malformed still answers the same 404, lyrics or not', async () => {
  await sharedService()
  const made = await link()
  const missing = await call(undefined, 'GET', `/api/public/links/${'a'.repeat(43)}`)
  const malformed = await call(undefined, 'GET', '/api/public/links/nope')
  await call('editor', 'POST', `/api/share-links/${made.id}/revoke`)
  const revoked = await view(made)
  for (const response of [missing, malformed, revoked]) {
    expect(response.status).toBe(404)
    expect(await json(response)).toEqual({ error: 'Not found' })
    expect(response.headers.get('cache-control')).toBe('no-store')
  }
})

test('the public songbook lists only published lyrics, without session and without anything internal', async () => {
  const [open, hidden] = await Promise.all([newSong('Bendito ficticio', 'Autora Uno'), newSong('Secreta ficticia', 'Autor Dos')])
  expect((await put('library', open.id, { version: 0, published: true, key: 'G', sections: [{ ...verse('Línea pública'), chordPro: '[G]Línea pública' }, chorus('Coro público', 2)] })).status).toBe(200)
  expect((await put('library', hidden.id, { version: 0, published: false, sections: [verse('Texto interno')] })).status).toBe(200)
  const response = await api.request('/api/public/songbook')
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(response.headers.get('x-robots-tag')).toContain('noindex')
  const body = await json<Array<{ title: string; author: string; sections: unknown[] }>>(response)
  expect(body).toEqual([{ title: 'Bendito ficticio', author: 'Autora Uno', sections: [
    { name: 'Verso', text: 'Línea pública', repeat: 1 }, { name: 'Coro', text: 'Coro público', repeat: 2 },
  ] }])
  expect(JSON.stringify(body)).not.toMatch(/chord|\[G\]|Texto interno|"id"|"key"/)
})

test('stores the order of the song over unique sections, with refs that survive later saves', async () => {
  const song = await newSong()
  const stored = async () => json<{ version: number; order: Array<{ section: number; times: number }>; sections: Array<{ ref: string; text: string }> }>(await call('member', 'GET', path(song.id)))
  expect((await put('library', song.id, { version: 0, published: true, sections: [verse(), chorus()], order: [{ section: 1, times: 2 }, { section: 0, times: 1 }, { section: 1, times: 1 }] })).status).toBe(200)
  const first = await stored()
  expect(first.order).toEqual([{ section: 1, times: 2 }, { section: 0, times: 1 }, { section: 1, times: 1 }])
  expect(new Set(first.sections.map(item => item.ref)).size).toBe(2)
  // Swapping the cards and sending their refs keeps the order pointing at the same words.
  const [a, b] = first.sections
  await put('library', song.id, { version: 1, sections: [{ ...chorus(), ref: b!.ref }, { ...verse(), ref: a!.ref }], order: [{ section: 0, times: 3 }] })
  const second = await stored()
  expect(second.order).toEqual([{ section: 0, times: 3 }])
  expect(second.sections.map(item => item.ref)).toEqual([b!.ref, a!.ref])
  // A client that does not know about orders: same number of sections keeps it, a different one drops it.
  await put('library', song.id, { version: 2, sections: [chorus(), verse()] })
  expect((await stored()).order).toEqual([{ section: 0, times: 3 }])
  await put('library', song.id, { version: 3, sections: [chorus()] })
  expect((await stored()).order).toEqual([{ section: 0, times: 1 }])
  expect((await put('library', song.id, { version: 4, sections: [verse()], order: [{ section: 1 }] })).status).toBe(400)
})

test('the public list shows every visible song, with or without lyrics, and only what exists', async () => {
  const [full, bare, hidden] = await Promise.all([newSong('Lista completa ficticia', 'Autora Tres'), newSong('Lista sin datos ficticia', ''), newSong('Lista oculta ficticia', 'Autor Cuatro')])
  expect((await put('library', full.id, { version: 0, published: false, key: 'D', sections: [verse('Texto interno')] })).status).toBe(200)
  expect((await call('editor', 'PATCH', `/api/songs/${full.id}`, { title: full.title, author: full.author, bpm: 72, key: 'D' })).status).toBe(200)
  expect((await call('editor', 'PATCH', `/api/songs/${hidden.id}`, { title: hidden.title, author: hidden.author, visibleToCongregation: false })).status).toBe(200)
  expect((await json<Array<{ title: string; visibleToCongregation: boolean }>>(await call('member', 'GET', '/api/songs'))).find(item => item.title === hidden.title)?.visibleToCongregation).toBe(false)
  const response = await api.request('/api/public/songs')
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(response.headers.get('x-robots-tag')).toContain('noindex')
  const body = await json<unknown[]>(response)
  expect(body).toEqual([{ id: full.id, title: 'Lista completa ficticia', author: 'Autora Tres', key: 'D', bpm: 72 }, { id: bare.id, title: 'Lista sin datos ficticia' }])
  expect(JSON.stringify(body)).not.toMatch(/Texto interno|Lista oculta|"sections"/)
  // A song only edited elsewhere keeps its switch: leaving the field out does not turn it back on.
  expect((await call('editor', 'PATCH', `/api/songs/${hidden.id}`, { title: hidden.title, author: hidden.author, bpm: 90 })).status).toBe(200)
  expect(await json<unknown[]>(await api.request('/api/public/songs'))).toHaveLength(2)
  expect((await call('editor', 'PATCH', `/api/songs/${hidden.id}`, { title: hidden.title, author: hidden.author, visibleToCongregation: true })).status).toBe(200)
  expect(await json<unknown[]>(await api.request('/api/public/songs'))).toHaveLength(3)
  expect((await call('member', 'PATCH', `/api/songs/${hidden.id}`, { title: hidden.title, author: hidden.author, visibleToCongregation: false })).status).toBe(403)
})

test('the public lyrics of one song are asked on demand and only when published, visible and without chords', async () => {
  const [open, draft, hidden] = await Promise.all([newSong('Letra abierta ficticia'), newSong('Letra borrador ficticia'), newSong('Letra oculta ficticia')])
  expect((await put('library', open.id, { version: 0, published: true, key: 'G', sections: [{ ...verse('Línea pública'), chordPro: '[G]Línea pública' }, chorus('Coro público', 2)] })).status).toBe(200)
  expect((await put('library', draft.id, { version: 0, published: false, sections: [verse('Texto de borrador')] })).status).toBe(200)
  expect((await put('library', hidden.id, { version: 0, published: true, sections: [verse('Texto de oculta')] })).status).toBe(200)
  expect((await call('editor', 'PATCH', `/api/songs/${hidden.id}`, { title: hidden.title, author: hidden.author, visibleToCongregation: false })).status).toBe(200)
  const list = await json<Array<{ id: string; hasLyrics?: boolean }>>(await api.request('/api/public/songs'))
  expect(list.map(item => [item.id, item.hasLyrics])).toEqual(expect.arrayContaining([[open.id, true], [draft.id, undefined]]))
  expect(list.some(item => item.id === hidden.id)).toBe(false)
  const response = await api.request(`/api/public/songs/${open.id}/lyrics`)
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(response.headers.get('x-robots-tag')).toContain('noindex')
  const body = await json<{ sections: unknown[] }>(response)
  expect(body).toEqual({ sections: [{ name: 'Verso', text: 'Línea pública', repeat: 1 }, { name: 'Coro', text: 'Coro público', repeat: 2 }] })
  expect(JSON.stringify(body)).not.toMatch(/chord|\[G\]|"id"|"key"/)
  for (const id of [draft.id, hidden.id, 'no-existe']) expect((await api.request(`/api/public/songs/${id}/lyrics`)).status).toBe(404)
})

test('the migration publishes existing real lyrics, never the title placeholder, an empty lyrics or one already published', async () => {
  const [real, placeholder, empty, already] = await Promise.all([newSong('Real ficticia'), newSong('Relleno ficticio'), newSong('Vacía ficticia'), newSong('Ya publicada ficticia')])
  await put('library', real.id, { version: 0, published: false, sections: [verse('Texto real inventado')] })
  await put('library', placeholder.id, { version: 0, published: false, sections: [verse(' relleno FICTICIO ')] })
  await put('library', empty.id, { version: 0, published: false, sections: [] })
  await put('library', already.id, { version: 0, published: true, sections: [verse('Texto ya publicado')] })
  const migration = readFileSync(new URL('../prisma/migrations/20261207130000_lyrics_published_by_default/migration.sql', import.meta.url), 'utf8')
  await db.$executeRawUnsafe(migration.slice(migration.indexOf('UPDATE')))
  const state = async (song: { id: string }) => db.songLyrics.findUnique({ where: { songId: song.id }, select: { published: true, version: true } })
  expect(await state(real)).toEqual({ published: true, version: 2 })
  expect(await state(placeholder)).toEqual({ published: false, version: 1 })
  expect(await state(empty)).toEqual({ published: false, version: 1 })
  expect(await state(already)).toEqual({ published: true, version: 1 })
})

test('the public songbook follows the order of the song', async () => {
  const song = await newSong('Canción ordenada')
  await put('library', song.id, { version: 0, published: true, sections: [verse('Estrofa inventada'), chorus('Coro inventado')], order: [{ section: 1, times: 1 }, { section: 0, times: 1 }, { section: 1, times: 2 }] })
  const songs = await json<Array<{ title: string; sections: Array<{ text: string; repeat: number }> }>>(await call(undefined, 'GET', '/api/public/songbook'))
  expect(songs.find(item => item.title === 'Canción ordenada')?.sections.map(item => `${item.text} x${item.repeat}`)).toEqual(['Coro inventado x1', 'Estrofa inventada x1', 'Coro inventado x2'])
})

test('duplicating as a new arrangement copies sections and order into an independent, unpublished song', async () => {
  const song = await newSong()
  await put('library', song.id, { version: 0, published: true, key: 'G', sections: [{ type: 'verso', chordPro: '[G]Línea inventada' }, chorus()], order: [{ section: 1, times: 2 }, { section: 0 }] })
  const duplicate = (subject: string | undefined, id: string, body: unknown) => call(subject, 'POST', `/api/songs/${id}/duplicate`, body)
  expect((await duplicate(undefined, song.id, { title: 'Arreglo' })).status).toBe(401)
  expect((await duplicate('member', song.id, { title: 'Arreglo' })).status).toBe(403)
  expect((await duplicate('editor', 'no-existe', { title: 'Arreglo' })).status).toBe(404)
  expect((await duplicate('editor', song.id, { title: '' })).status).toBe(400)
  const same = await duplicate('editor', song.id, { title: song.title, author: song.author })
  expect(same.status).toBe(409)
  expect(await db.song.count()).toBe(1)

  const created = await duplicate('editor', song.id, { title: 'Canción ficticia uno (acústica)', author: song.author })
  expect(created.status).toBe(201)
  const copy = await json<{ id: string }>(created)
  const [original, copied] = [await read('editor', song.id), await read('editor', copy.id)]
  expect(copied).toEqual({ ...original, title: 'Canción ficticia uno (acústica)', version: 1, published: false })
  await put('editor', copy.id, { version: 1, sections: [verse('Texto cambiado inventado')] })
  expect(await read('editor', song.id)).toEqual(original)
})

test('a song without lyrics can be duplicated too', async () => {
  const song = await newSong()
  const created = await call('editor', 'POST', `/api/songs/${song.id}/duplicate`, { title: 'Otro arreglo' })
  expect(created.status).toBe(201)
  expect((await read('editor', (await json<{ id: string }>(created)).id)).sections).toEqual([])
})

test('the whole library comes in one answer, with the same lyrics a single read gives', async () => {
  const withLyrics = await newSong('Canción ficticia uno', 'Autora Uno')
  const empty = await newSong('Alabanza inventada', 'Autor Dos')
  await put('library', withLyrics.id, { version: 0, key: 'G', sections: [{ ...verse(), chordPro: '[G]Primera línea inventada\nSegunda línea inventada' }, chorus()] })
  const response = await call('member', 'GET', '/api/songs/library')
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('no-store')
  const single = await read('member', withLyrics.id) as Lyrics & { order: unknown }
  expect(await json(response)).toEqual([
    { id: empty.id, title: 'Alabanza inventada', author: 'Autor Dos', lyrics: null },
    { id: withLyrics.id, title: 'Canción ficticia uno', author: 'Autora Uno', lyrics: { key: 'G', order: single.order, sections: single.sections } },
  ])
})

test('without session or library access the library is not given', async () => {
  await newSong()
  expect((await call(undefined, 'GET', '/api/songs/library')).status).toBe(401)
  expect((await call('accounts', 'GET', '/api/songs/library')).status).toBe(403)
})

test('an editor marks a song as new and clears the mark; the list and the lyrics show it and a member cannot change it', async () => {
  const song = await newSong('Canto nuevo ficticio', 'Autora Nueva')
  expect((await json<Array<{ title: string; isNew: boolean }>>(await call('member', 'GET', '/api/songs'))).find(item => item.title === song.title)?.isNew).toBe(false)
  expect((await call('editor', 'PATCH', `/api/songs/${song.id}`, { title: song.title, author: song.author, isNew: true })).status).toBe(200)
  expect((await json<Array<{ title: string; isNew: boolean }>>(await call('member', 'GET', '/api/songs'))).find(item => item.title === song.title)?.isNew).toBe(true)
  expect((await read('member', song.id) as { isNew: boolean }).isNew).toBe(true)
  expect((await call('member', 'PATCH', `/api/songs/${song.id}`, { title: song.title, author: song.author, isNew: false })).status).toBe(403)
  expect((await call('editor', 'PATCH', `/api/songs/${song.id}`, { title: song.title, author: song.author, isNew: false })).status).toBe(200)
  expect((await read('member', song.id) as { isNew: boolean }).isNew).toBe(false)
})
