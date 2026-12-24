import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { createApp } from '../src/app.js'
import { connectDatabase } from '../src/database.ts'
import { nameKey } from '../src/people-rules.js'
import { seedFixtures } from './fixtures.ts'
import { sessionFixture } from './session-fixture.mjs'

const url = process.env.TEST_DATABASE_URL
if (!url || !/^postgresql:\/\/planlyrics_fixture@127\.0\.0\.1:\d+\/plan_lyrics_access_fixture$/.test(url)) throw new Error('Use pnpm test:db')
const db = connectDatabase(url)
const fixture = sessionFixture()
const api = createApp(fixture.config, db)
// The plain member is the director of these services: a member only reaches the ones they take part in.
const linkMember = (userId: string | null) => db.person.update({ where: { id: 'person-a' }, data: { userId } })
beforeAll(async () => { await seedFixtures(db); await linkMember('member') })
// Only fictitious songs: titles and authors are invented for these tests.
beforeEach(async () => {
  await db.setlistEntry.deleteMany()
  await db.service.deleteMany()
  await db.songLyrics.deleteMany()
  await db.song.deleteMany()
})
// Later files delete songs without knowing about lyrics: none are left behind.
afterAll(async () => { await db.songLyrics.deleteMany(); await linkMember(null); await db.$disconnect() })

function call(subject: string | undefined, method: string, path: string, body?: unknown) {
  return api.request(path, {
    method,
    headers: { ...(subject ? { Authorization: `Bearer ${fixture.token(`fixture-${subject}`)}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}
const newService = (churchId = 'church-a', directorId = 'person-a', date = '2026-11-15') =>
  db.service.create({ data: { churchId, directorId, status: 'PUBLISHED', title: 'Servicio de ejemplo', date: new Date(`${date}T00:00:00Z`) } })
const newSong = (title: string, author: string) => db.song.create({ data: { title, author, titleKey: nameKey(title), authorKey: nameKey(author) } })
const base = (serviceId: string) => `/api/services/${serviceId}/setlist`
type Entry = { id: string; kind: string; song: { id: string; title: string; author: string; bpm: number | null } | null; moment: string | null; momentId: string | null; key: string | null; link: string | null }
type Setlist = { version: number; canEdit: boolean; canCreateSongs: boolean; entries: Entry[]; service: { id: string; title: string; date: string } }
const read = async (subject: string, serviceId: string) => (await (await call(subject, 'GET', base(serviceId))).json()) as Setlist
const labels = (setlist: Setlist) => setlist.entries.map(entry => entry.song?.title ?? entry.moment)

test('every member reads the library; search ignores case and accents and needs every word', async () => {
  await newSong('Canción de ejemplo', 'Autora Uno')
  await newSong('Canción de ejemplo', 'Autor Dos')
  await newSong('Himno ficticio', 'Autor Dos')
  const search = async (q: string) => (await (await call('member', 'GET', `/api/songs?q=${encodeURIComponent(q)}`)).json()) as Array<{ title: string; author: string }>
  expect(await search('')).toHaveLength(3)
  expect((await search('CANCION')).map(song => song.author)).toEqual(['Autor Dos', 'Autora Uno'])
  expect(await search('cancion dos')).toEqual([expect.objectContaining({ title: 'Canción de ejemplo', author: 'Autor Dos' })])
  expect(await search('100%')).toEqual([])
  expect((await call('member', 'GET', `/api/songs?q=${'x'.repeat(121)}`)).status).toBe(400)
  expect((await call(undefined, 'GET', '/api/songs')).status).toBe(401)
})

test('the owner, library editors and church administrators and editors create songs; a plain member never does', async () => {
  const song = { title: 'Canción de ejemplo', author: 'Autora Uno' }
  for (const subject of ['member']) expect((await call(subject, 'POST', '/api/songs', song)).status).toBe(403)
  expect(await db.song.count()).toBe(0)
  for (const [subject, canCreate, canChoose] of [['member', false, false], ['editor', true, false], ['admin', true, false], ['combined', true, false]] as const) expect(await (await call(subject, 'GET', '/api/songs/access')).json()).toEqual({ canCreate, canChoose })
  const created = await call('combined', 'POST', '/api/songs', { title: '  Canción  de ejemplo ', author: 'Autora Uno' })
  expect(created.status).toBe(201)
  expect(await created.json()).toEqual({ id: expect.any(String), title: 'Canción de ejemplo', author: 'Autora Uno', bpm: null })
  // A library editor without a church has no active church, so the screen cannot reach the library either.
  expect((await call('library', 'POST', '/api/songs', { title: 'Otra', author: 'Autor' })).status).toBe(404)
})

test('the author is optional: a song without one is stored with an empty author and identified by its title alone', async () => {
  const created = await call('combined', 'POST', '/api/songs', { title: 'Sin autor' })
  expect(created.status).toBe(201)
  expect(await created.json()).toEqual({ id: expect.any(String), title: 'Sin autor', author: '', bpm: null })
  expect((await call('combined', 'POST', '/api/songs', { title: 'sin  AUTOR', author: '   ' })).status).toBe(409)
  expect((await call('combined', 'POST', '/api/songs', { title: 'Sin autor', author: 'Alguien' })).status).toBe(201)
  expect(await db.song.count()).toBe(2)
})

test('identity is title + author: the same title with another author is a different song', async () => {
  const create = (title: string, author: string) => call('combined', 'POST', '/api/songs', { title, author })
  expect((await create('Canción de ejemplo', 'Autora Uno')).status).toBe(201)
  expect((await create('Canción de ejemplo', 'Autor Dos')).status).toBe(201)
  const repeated = await create('CANCIÓN DE EJEMPLO', ' autora  UNO ')
  expect(repeated.status).toBe(409)
  expect(await repeated.json()).toMatchObject({ error: 'Song exists', existing: { title: 'Canción de ejemplo', author: 'Autora Uno' } })
  expect(await db.song.count()).toBe(2)
  for (const bad of [{ author: 'Sin título' }, { title: '  ', author: 'Autor' }, { title: 'Título', author: 'Autor', lyrics: 'la la' }, { title: 'Título', author: 'Autor', churchId: 'church-b' }]) {
    expect((await call('combined', 'POST', '/api/songs', bad)).status).toBe(400)
  }
  expect(await db.song.count()).toBe(2)
})

test('a song keeps several reference links; the setlist and the lyrics bring them, and leaving them out changes nothing', async () => {
  const song = await newSong('Canción con enlaces', 'Autora')
  const body = { title: 'Canción con enlaces', author: 'Autora' }
  const links = ['https://youtu.be/ejemplo', 'https://open.spotify.com/track/ejemplo']
  expect((await call('combined', 'PATCH', `/api/songs/${song.id}`, { ...body, links })).status).toBe(200)
  await call('combined', 'PATCH', `/api/songs/${song.id}`, body)
  expect(await (await call('combined', 'GET', `/api/songs/${song.id}/lyrics`)).json()).toMatchObject({ links })
  expect((await call('combined', 'PATCH', `/api/songs/${song.id}`, { ...body, links: ['https://evil.example/x'] })).status).toBe(400)
  await call('combined', 'PATCH', `/api/songs/${song.id}`, { ...body, links: [] })
  expect(await (await call('combined', 'GET', `/api/songs/${song.id}/lyrics`)).json()).toMatchObject({ links: [] })
})

test('editing a song sets its tempo and the base key of its lyrics; the lyrics version moves so an open editor learns of it', async () => {
  const song = await newSong('Canción con tempo', 'Autora')
  const edited = await call('combined', 'PATCH', `/api/songs/${song.id}`, { title: 'Canción con tempo', author: 'Autora', bpm: 72, key: 'Em' })
  expect(edited.status).toBe(200)
  expect(await edited.json()).toEqual({ id: song.id, title: 'Canción con tempo', author: 'Autora', bpm: 72, sameAs: null })
  const lyrics = await (await call('combined', 'GET', `/api/songs/${song.id}/lyrics`)).json()
  expect(lyrics).toMatchObject({ title: 'Canción con tempo', author: 'Autora', bpm: 72, key: 'Em', version: 1, sections: [] })
  await call('combined', 'PATCH', `/api/songs/${song.id}`, { title: 'Canción con tempo', author: 'Autora', key: null })
  expect(await (await call('combined', 'GET', `/api/songs/${song.id}/lyrics`)).json()).toMatchObject({ bpm: 72, key: null, version: 2 })
  // Sin `bpm` ni `key` en el cuerpo, ninguno cambia.
  await call('combined', 'PATCH', `/api/songs/${song.id}`, { title: 'Canción con tempo', author: 'Autora' })
  expect(await (await call('combined', 'GET', `/api/songs/${song.id}/lyrics`)).json()).toMatchObject({ bpm: 72, key: null, version: 2 })
  for (const bad of [{ bpm: 0 }, { bpm: 301 }, { key: 'H' }]) {
    expect((await call('combined', 'PATCH', `/api/songs/${song.id}`, { title: 'Canción con tempo', ...bad })).status).toBe(400)
  }
})

test('whoever may edit the library renames or deletes a song, a plain member cannot; one in a setlist is never deleted', async () => {
  const [one, two] = [await newSong('Canción uno', 'Autora Uno'), await newSong('Canción dos', 'Autor Dos')]
  const service = await newService()
  expect((await call('member', 'PATCH', `/api/songs/${one.id}`, { title: 'Nuevo', author: 'Autor' })).status).toBe(403)
  expect((await call('member', 'DELETE', `/api/songs/${one.id}`)).status).toBe(403)
  const renamed = await call('combined', 'PATCH', `/api/songs/${one.id}`, { title: ' Canción  UNO ', author: 'Autora Uno Bis' })
  expect(renamed.status).toBe(200)
  expect(await renamed.json()).toEqual({ id: one.id, title: 'Canción UNO', author: 'Autora Uno Bis', bpm: null, sameAs: null })
  expect((await call('combined', 'PATCH', `/api/songs/${one.id}`, { title: 'Canción uno', author: 'Autora Uno Bis' })).status).toBe(200)
  // Editing saves even when the result has the same title and author as another song: it keeps its own id and says which one.
  const clash = await call('combined', 'PATCH', `/api/songs/${one.id}`, { title: 'canción DOS', author: 'autor dos', bpm: 90, links: [] })
  expect(clash.status).toBe(200)
  expect(await clash.json()).toMatchObject({ id: one.id, title: 'canción DOS', author: 'autor dos', bpm: 90, sameAs: { id: two.id } })
  expect((await call('combined', 'PATCH', `/api/songs/${one.id}`, { title: 'Canción uno', author: 'Autora Uno Bis' })).status).toBe(200)
  // Creating still refuses an exact repeat, for either of the two.
  expect((await call('combined', 'POST', '/api/songs', { title: 'canción DOS', author: 'autor dos' })).status).toBe(409)
  expect((await call('combined', 'PATCH', `/api/songs/${one.id}`, { author: 'Sin título' })).status).toBe(400)
  expect((await call('combined', 'PATCH', '/api/songs/no-existe', { title: 'Tema', author: 'Autor' })).status).toBe(404)
  await call('editor', 'POST', `/api/services/${service.id}/setlist/entries`, { songId: one.id })
  const used = await call('combined', 'DELETE', `/api/songs/${one.id}`)
  expect(used.status).toBe(409)
  expect(await used.json()).toEqual({ error: 'Song in use' })
  expect((await call('combined', 'DELETE', `/api/songs/${two.id}`)).status).toBe(204)
  expect((await call('combined', 'DELETE', `/api/songs/${two.id}`)).status).toBe(404)
  expect(await db.song.count()).toBe(1)
})

test('a song with lyrics is deleted together with its lyrics; one in a setlist keeps them', async () => {
  const [kept, gone] = [await newSong('Con letra en uso', 'Autora'), await newSong('Con letra sin uso', 'Autor')]
  for (const song of [kept, gone]) {
    await db.songLyrics.create({ data: { songId: song.id, sections: { create: [{ position: 0, typeId: 'verso', text: 'Texto inventado' }] } } })
  }
  await call('editor', 'POST', `/api/services/${(await newService()).id}/setlist/entries`, { songId: kept.id })
  expect((await call('combined', 'DELETE', `/api/songs/${kept.id}`)).status).toBe(409)
  expect(await db.songLyrics.count({ where: { songId: kept.id } })).toBe(1)
  expect((await call('combined', 'DELETE', `/api/songs/${gone.id}`)).status).toBe(204)
  expect(await db.song.findUnique({ where: { id: gone.id } })).toBeNull()
  expect(await db.songLyrics.count({ where: { songId: gone.id } })).toBe(0)
  expect(await db.lyricsSection.count()).toBe(1)
})

test('each song travels with its library key, for services that set none', async () => {
  const service = await newService()
  const song = await newSong('Canción con tono', 'Autora')
  await db.songLyrics.create({ data: { songId: song.id, key: 'D' } })
  const added = await call('editor', 'POST', `${base(service.id)}/entries`, { songId: song.id })
  expect((await added.json()).entries[0]).toMatchObject({ key: null, song: { key: 'D' } })
})

test('an editor prepares the setlist; the order is saved on the server and a member only reads', async () => {
  const service = await newService()
  const [one, two] = [await newSong('Canción uno', 'Autora Uno'), await newSong('Canción dos', 'Autor Dos')]
  const empty = await read('member', service.id)
  expect(empty).toMatchObject({ entries: [], version: 0, canEdit: false, canCreateSongs: false, service: { id: service.id, title: 'Servicio de ejemplo', date: '2026-11-15' } })
  const added = await call('editor', 'POST', `${base(service.id)}/entries`, { songId: one.id, key: 'Bbm', link: 'https://youtu.be/ejemplo' })
  expect(added.status).toBe(201)
  expect((await added.json()).entries[0]).toMatchObject({ kind: 'SONG', song: { title: 'Canción uno' }, key: 'Bbm', link: 'https://youtu.be/ejemplo' })
  await call('admin', 'POST', `${base(service.id)}/entries`, { moment: ' Ofrenda ' })
  await call('editor', 'POST', `${base(service.id)}/entries`, { songId: two.id })
  const asMember = await read('member', service.id)
  expect(labels(asMember)).toEqual(['Canción uno', 'Ofrenda', 'Canción dos'])
  expect(asMember).toMatchObject({ version: 3, canEdit: false })
  // Cada canción trae su BPM de la biblioteca (null si no lo tiene).
  await db.song.update({ where: { id: one.id }, data: { bpm: 72 } })
  expect((await read('member', service.id)).entries.map(entry => entry.song?.bpm ?? null)).toEqual([72, null, null])
  expect((await read('editor', service.id)).canEdit).toBe(true)
  // The same order comes back for another reader: it lives in the database, not in the client.
  expect(await db.setlistEntry.findMany({ where: { serviceId: service.id }, orderBy: { position: 'asc' }, select: { position: true } })).toEqual([{ position: 0 }, { position: 1 }, { position: 2 }])
})

test('a member cannot change the setlist, even a library editor who only is a member', async () => {
  const service = await newService()
  const song = await newSong('Canción uno', 'Autora Uno')
  const entry = await db.setlistEntry.create({ data: { serviceId: service.id, position: 0, moment: 'Oración' } })
  for (const subject of ['member', 'combined']) {
    expect((await call(subject, 'POST', `${base(service.id)}/entries`, { songId: song.id })).status).toBe(403)
    expect((await call(subject, 'PATCH', `${base(service.id)}/entries/${entry.id}`, { moment: 'Otro' })).status).toBe(403)
    expect((await call(subject, 'DELETE', `${base(service.id)}/entries/${entry.id}`)).status).toBe(403)
    expect((await call(subject, 'PUT', `${base(service.id)}/order`, { version: 0, entryIds: [entry.id] })).status).toBe(403)
  }
  expect((await call(undefined, 'GET', base(service.id))).status).toBe(401)
  expect(await db.setlistEntry.count()).toBe(1)
})

test('the church comes from the session: another church cannot read or touch the setlist, nor name a church', async () => {
  const service = await newService()
  const song = await newSong('Canción uno', 'Autora Uno')
  const entry = await db.setlistEntry.create({ data: { serviceId: service.id, position: 0, moment: 'Oración' } })
  expect((await call('b-editor', 'GET', base(service.id))).status).toBe(404)
  expect((await call('b-editor', 'POST', `${base(service.id)}/entries`, { songId: song.id })).status).toBe(404)
  expect((await call('b-editor', 'PATCH', `${base(service.id)}/entries/${entry.id}`, { moment: 'Hackeado' })).status).toBe(404)
  expect((await call('b-editor', 'DELETE', `${base(service.id)}/entries/${entry.id}`)).status).toBe(404)
  expect((await call('b-editor', 'PUT', `${base(service.id)}/order`, { version: 0, entryIds: [entry.id] })).status).toBe(404)
  expect((await call('editor', 'POST', `${base(service.id)}/entries`, { songId: song.id, churchId: 'church-b' })).status).toBe(400)
  expect((await call('editor', 'GET', base('does-not-exist'))).status).toBe(404)
  // An entry of another church's service is not reachable through one's own service id either.
  const other = await newService('church-b', 'person-b')
  expect((await call('editor', 'DELETE', `${base(service.id)}/entries/${(await db.setlistEntry.create({ data: { serviceId: other.id, position: 0, moment: 'Ajena' } })).id}`)).status).toBe(404)
  expect(await db.setlistEntry.count()).toBe(2)
  expect(await db.setlistEntry.findUniqueOrThrow({ where: { id: entry.id } })).toMatchObject({ moment: 'Oración' })
})

test('a song appears once, a moment may repeat, and unknown songs or oversized setlists are rejected', async () => {
  const service = await newService()
  const song = await newSong('Canción uno', 'Autora Uno')
  const add = (body: unknown) => call('editor', 'POST', `${base(service.id)}/entries`, body)
  expect((await add({ songId: song.id })).status).toBe(201)
  const again = await add({ songId: song.id })
  expect(again.status).toBe(409)
  expect(await again.json()).toEqual({ error: 'Song already in setlist' })
  expect((await add({ moment: 'Oración' })).status).toBe(201)
  expect((await add({ moment: 'Oración' })).status).toBe(201)
  expect((await add({ songId: 'no-existe' })).status).toBe(400)
  expect((await add({ songId: song.id, moment: 'Oración' })).status).toBe(400)
  expect(await db.setlistEntry.count()).toBe(3)
  await db.setlistEntry.createMany({ data: Array.from({ length: 97 }, (_, index) => ({ serviceId: service.id, position: 3 + index, moment: `Momento ${index}` })) })
  const full = await add({ moment: 'Uno más' })
  expect(full.status).toBe(409)
  expect(await full.json()).toEqual({ error: 'Setlist full' })
})

test('adding at a position, removing and editing keep the order gapless', async () => {
  const service = await newService()
  const songs = [await newSong('Canción uno', 'A'), await newSong('Canción dos', 'B'), await newSong('Canción tres', 'C')]
  for (const song of songs.slice(0, 2)) await call('editor', 'POST', `${base(service.id)}/entries`, { songId: song.id })
  const inserted = await (await call('editor', 'POST', `${base(service.id)}/entries`, { songId: songs[2].id, position: 0 })).json() as Setlist
  expect(labels(inserted)).toEqual(['Canción tres', 'Canción uno', 'Canción dos'])
  const [first, second] = inserted.entries
  const edited = await (await call('editor', 'PATCH', `${base(service.id)}/entries/${second.id}`, { key: 'F#m', link: 'https://open.spotify.com/track/ejemplo' })).json() as Setlist
  expect(edited.entries[1]).toMatchObject({ key: 'F#m', link: 'https://open.spotify.com/track/ejemplo' })
  expect((await (await call('editor', 'PATCH', `${base(service.id)}/entries/${second.id}`, { link: '' })).json() as Setlist).entries[1].link).toBeNull()
  const removed = await (await call('editor', 'DELETE', `${base(service.id)}/entries/${first.id}`)).json() as Setlist
  expect(labels(removed)).toEqual(['Canción uno', 'Canción dos'])
  expect(removed.version).toBe(inserted.version + 1)
  expect((await db.setlistEntry.findMany({ where: { serviceId: service.id }, orderBy: { position: 'asc' }, select: { position: true } })).map(row => row.position)).toEqual([0, 1])
  expect((await call('editor', 'DELETE', `${base(service.id)}/entries/${first.id}`)).status).toBe(404)
  // Editing the entry does not touch the shared library.
  expect(await db.song.findUniqueOrThrow({ where: { id: songs[0].id } })).toMatchObject({ title: 'Canción uno', author: 'A' })
})

test('keys and links are validated on the server; a moment has neither', async () => {
  const service = await newService()
  const song = await newSong('Canción uno', 'Autora Uno')
  const added = await (await call('editor', 'POST', `${base(service.id)}/entries`, { songId: song.id })).json() as Setlist
  await call('editor', 'POST', `${base(service.id)}/entries`, { moment: 'Oración' })
  const [songEntry, moment] = (await read('editor', service.id)).entries
  expect(added.entries).toHaveLength(1)
  const patch = (id: string, body: unknown) => call('editor', 'PATCH', `${base(service.id)}/entries/${id}`, body)
  for (const bad of [{ key: 'H' }, { key: 'g' }, { link: 'https://evil.example/youtube.com' }, { link: 'javascript:alert(1)' }, {}, { moment: 'Renombrar canción' }]) {
    expect((await patch(songEntry.id, bad)).status).toBe(400)
  }
  for (const bad of [{ key: 'G' }, { link: 'https://youtu.be/x' }]) expect((await patch(moment.id, bad)).status).toBe(400)
  expect((await patch(moment.id, { moment: ' Ofrenda ' })).status).toBe(200)
  expect((await read('editor', service.id)).entries[1].moment).toBe('Ofrenda')
  expect((await call('editor', 'POST', `${base(service.id)}/entries`, { songId: 'x', key: 'G' })).status).toBe(400)
})

test('a reorder is atomic and needs the current version and exactly the same entries', async () => {
  const service = await newService()
  for (const name of ['Uno', 'Dos', 'Tres']) await call('editor', 'POST', `${base(service.id)}/entries`, { moment: name })
  const before = await read('editor', service.id)
  const [a, b, c] = before.entries.map(entry => entry.id)
  const reorder = (body: unknown) => call('editor', 'PUT', `${base(service.id)}/order`, body)
  const moved = await reorder({ version: before.version, entryIds: [c, a, b] })
  expect(moved.status).toBe(200)
  const after = await moved.json() as Setlist
  expect(labels(after)).toEqual(['Tres', 'Uno', 'Dos'])
  expect(after.version).toBe(before.version + 1)
  // The stale version is rejected and the setlist is not touched.
  const old = await reorder({ version: before.version, entryIds: [b, c, a] })
  expect(old.status).toBe(409)
  expect(await old.json()).toEqual({ error: 'Setlist changed', version: after.version })
  // A missing, extra or foreign entry is rejected too, even with the right version.
  for (const ids of [[a, b], [a, b, c, 'extra'], [a, b, 'ajena'], [a, a, b]]) expect((await reorder({ version: after.version, entryIds: ids })).status).toBeOneOf([400, 409])
  expect(labels(await read('member', service.id))).toEqual(['Tres', 'Uno', 'Dos'])
  // The same order is a no-op: no new version.
  const same = await (await reorder({ version: after.version, entryIds: after.entries.map(entry => entry.id) })).json() as Setlist
  expect(same.version).toBe(after.version)
  expect((await reorder({ entryIds: [a, b, c] })).status).toBe(400)
})

test('concurrent changes: one of two reorders with the same version wins; concurrent adds both land in order', async () => {
  const service = await newService()
  for (const name of ['Uno', 'Dos', 'Tres']) await call('editor', 'POST', `${base(service.id)}/entries`, { moment: name })
  const { version, entries } = await read('editor', service.id)
  const [a, b, c] = entries.map(entry => entry.id)
  const results = await Promise.all([
    call('editor', 'PUT', `${base(service.id)}/order`, { version, entryIds: [c, b, a] }),
    call('admin', 'PUT', `${base(service.id)}/order`, { version, entryIds: [b, a, c] }),
  ])
  expect(results.map(result => result.status).sort()).toEqual([200, 409])
  const winner = labels(await read('member', service.id))
  expect([['Tres', 'Dos', 'Uno'], ['Dos', 'Uno', 'Tres']]).toContainEqual(winner)
  const adds = await Promise.all(Array.from({ length: 6 }, (_, index) => call(index % 2 ? 'editor' : 'admin', 'POST', `${base(service.id)}/entries`, { moment: `Nuevo ${index}` })))
  expect(adds.map(result => result.status)).toEqual([201, 201, 201, 201, 201, 201])
  const rows = await db.setlistEntry.findMany({ where: { serviceId: service.id }, orderBy: { position: 'asc' }, select: { position: true } })
  expect(rows.map(row => row.position)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8])
})

test('the database refuses an entry that is both a song and a moment, or a moment with a key', async () => {
  const service = await newService()
  const song = await newSong('Canción uno', 'Autora Uno')
  await expect(db.setlistEntry.create({ data: { serviceId: service.id, position: 0, songId: song.id, moment: 'Oración' } })).rejects.toThrow()
  await expect(db.setlistEntry.create({ data: { serviceId: service.id, position: 0, moment: 'Oración', key: 'G' } })).rejects.toThrow()
  await expect(db.setlistEntry.create({ data: { serviceId: service.id, position: 0 } })).rejects.toThrow()
  // A song that a setlist uses cannot be deleted from the library.
  await db.setlistEntry.create({ data: { serviceId: service.id, position: 0, songId: song.id } })
  await expect(db.song.delete({ where: { id: song.id } })).rejects.toThrow()
})

// Wednesday 25 Nov 2026, 20:00 in Mexico City: a service of this same day already counts as used, whatever its hour.
const datedApp = createApp(fixture.config, db, () => new Date('2026-11-26T02:00:00Z'))
const asMember = (path: string, subject = 'member', method = 'GET', body?: unknown) => datedApp.request(path, {
  method, headers: { Authorization: `Bearer ${fixture.token(`fixture-${subject}`)}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body),
})
const song = (title: string) => db.song.create({ data: { title, author: 'Autora Uno', titleKey: nameKey(title), authorKey: nameKey(title) } })
const service = (id: string, churchId: string, directorId: string, date: string, status: 'PUBLISHED' | 'CANCELLED' | 'DRAFT' = 'PUBLISHED') =>
  db.service.create({ data: { id, churchId, title: id, date: new Date(`${date}T00:00:00Z`), slot: 'SINGLE', status, directorId } })
const add = (serviceId: string, songId: string, position = 0) => db.setlistEntry.create({ data: { serviceId, songId, position } })

test('the library says when and how often this church sang each song, by service date, ignoring cancelled services and other churches', async () => {
  const [a, b, c] = await Promise.all([song('Cántico uno ficticio'), song('Cántico dos ficticio'), song('Cántico tres ficticio')])
  await service('uso-viejo', 'church-a', 'person-a', '2026-11-08')
  await service('uso-hoy', 'church-a', 'person-a', '2026-11-25')
  await service('uso-futuro', 'church-a', 'person-a', '2026-12-06')
  await service('uso-cancelado', 'church-a', 'person-a', '2026-11-22', 'CANCELLED')
  await service('uso-otra-iglesia', 'church-b', 'person-b', '2026-11-22')
  await add('uso-viejo', a.id)
  await add('uso-hoy', a.id)
  await add('uso-futuro', a.id)
  await add('uso-cancelado', b.id)
  await add('uso-otra-iglesia', b.id)
  await add('uso-futuro', c.id, 1)
  const rows = (await (await asMember('/api/songs?q=cantico')).json()) as Array<{ title: string; lastUsed: string | null; uses: number }>
  expect(Object.fromEntries(rows.map(row => [row.title, [row.lastUsed, row.uses]]))).toEqual({ 'Cántico uno ficticio': ['2026-11-25', 2], 'Cántico dos ficticio': [null, 0], 'Cántico tres ficticio': [null, 0] })
  // Ordered by use, either way; ties by title.
  const order = async (dir: string) => ((await (await asMember(`/api/songs?q=cantico&sort=uses&dir=${dir}`)).json()) as Array<{ title: string }>).map(row => row.title)
  expect(await order('desc')).toEqual(['Cántico uno ficticio', 'Cántico dos ficticio', 'Cántico tres ficticio'])
  expect(await order('asc')).toEqual(['Cántico dos ficticio', 'Cántico tres ficticio', 'Cántico uno ficticio'])
  expect(((await (await asMember('/api/songs?q=cantico&dir=desc')).json()) as Array<{ title: string }>).map(row => row.title)).toEqual(['Cántico uno ficticio', 'Cántico tres ficticio', 'Cántico dos ficticio'])
})

test('the library carries the base key of each song, null when its lyrics have none', async () => {
  const [keyed, plain] = await Promise.all([song('Tonada con tono ficticia'), song('Tonada sin tono ficticia')])
  await db.songLyrics.create({ data: { songId: keyed.id, key: 'Bbm' } })
  const rows = (await (await asMember('/api/songs?q=tonada')).json()) as Array<{ id: string; key: string | null }>
  expect(Object.fromEntries(rows.map(row => [row.id, row.key]))).toEqual({ [keyed.id]: 'Bbm', [plain.id]: null })
})

test('with the strict rule on, the picker marks what the service cannot take and the API refuses it', async () => {
  const [a, b] = await Promise.all([song('Cántico uno ficticio'), song('Cántico dos ficticio')])
  // Fridays 6, 13 and 20 Nov and Sundays 8 and 15 Nov, one service each; the song A was sung on Friday 6.
  const dates = [['f6', '2026-11-06'], ['s8', '2026-11-08'], ['f13', '2026-11-13'], ['s15', '2026-11-15'], ['f20', '2026-11-20']] as const
  for (const [id, date] of dates) await service(id, 'church-a', 'person-a', date)
  await add('f6', a.id)
  const blockedFor = async (serviceId: string) => ((await (await asMember(`/api/songs?q=cantico&serviceId=${serviceId}`, 'editor')).json()) as Array<{ title: string; blockedBy?: string | null }>)
    .filter(row => row.blockedBy).map(row => `${row.title}:${row.blockedBy}`)
  // Rule off: nothing is blocked and the API accepts it.
  expect(await blockedFor('s8')).toEqual([])
  expect((await asMember('/api/services/s8/setlist/entries', 'editor', 'POST', { songId: a.id })).status).toBe(201)
  await db.setlistEntry.deleteMany({ where: { serviceId: 's8' } })

  await db.church.update({ where: { id: 'church-a' }, data: { songRepeatUnit: 'SERVICES', songRepeatAmount: 2 } })
  expect(await blockedFor('s8')).toEqual(['Cántico uno ficticio:2026-11-06'])
  expect(await blockedFor('f13')).toEqual(['Cántico uno ficticio:2026-11-06'])
  expect(await blockedFor('s15')).toEqual([])
  const refused = await asMember('/api/services/f13/setlist/entries', 'editor', 'POST', { songId: a.id })
  expect(refused.status).toBe(409)
  expect(await refused.json()).toEqual({ error: 'Song repeat rule' })
  expect((await asMember('/api/services/f13/setlist/entries', 'editor', 'POST', { songId: b.id })).status).toBe(201)
  expect((await asMember('/api/services/s15/setlist/entries', 'editor', 'POST', { songId: a.id })).status).toBe(201)

  // By weeks (a calendar rule, whatever the number of services): 2 weeks after Friday 6 Nov is Friday 20.
  await db.setlistEntry.deleteMany({ where: { serviceId: { in: ['s15', 'f13'] } } })
  await db.church.update({ where: { id: 'church-a' }, data: { songRepeatUnit: 'WEEKS', songRepeatAmount: 2 } })
  expect(await blockedFor('s15')).toEqual(['Cántico uno ficticio:2026-11-06'])
  expect(await blockedFor('f20')).toEqual([])
  await db.church.update({ where: { id: 'church-a' }, data: { songRepeatUnit: null, songRepeatAmount: null } })
})

test('an administrator turns the rule on and off from the church settings', async () => {
  const current = (await (await asMember('/api/active-church', 'admin')).json()) as { name: string; sundayDouble: boolean; usesPreaching: boolean; days: unknown[]; songRepeat: unknown }
  expect(current.songRepeat).toBeNull()
  const body = { name: current.name, sundayDouble: current.sundayDouble, usesPreaching: current.usesPreaching, days: current.days }
  const saved = await asMember('/api/active-church', 'admin', 'PUT', { ...body, songRepeat: { unit: 'WEEKS', amount: 3 } })
  expect(saved.status).toBe(200)
  expect((await saved.json() as { songRepeat: unknown }).songRepeat).toEqual({ unit: 'WEEKS', amount: 3 })
  expect((await asMember('/api/active-church', 'admin', 'PUT', { ...body, songRepeat: { unit: 'DAYS', amount: 3 } })).status).toBe(400)
  expect((await asMember('/api/active-church', 'admin', 'PUT', { ...body, songRepeat: { unit: 'WEEKS', amount: 0 } })).status).toBe(400)
  // Left out, it stays; null turns it off.
  expect((await (await asMember('/api/active-church', 'admin', 'PUT', body)).json() as { songRepeat: unknown }).songRepeat).toEqual({ unit: 'WEEKS', amount: 3 })
  expect((await (await asMember('/api/active-church', 'admin', 'PUT', { ...body, songRepeat: null })).json() as { songRepeat: unknown }).songRepeat).toBeNull()
})

async function songWithLyrics() {
  const song = await newSong('Canto con secciones inventado', 'Autora Uno')
  const saved = await call('combined', 'PUT', `/api/songs/${song.id}/lyrics`, { version: 0, published: true, sections: [{ type: 'verso', text: 'Estrofa inventada' }, { type: 'coro', text: 'Coro inventado' }] })
  const refs = ((await saved.json()) as { sections: Array<{ ref: string }> }).sections.map(section => section.ref)
  return { song, verse: refs[0]!, chorus: refs[1]! }
}
type Ordered = { entries: Array<{ id: string; order: Array<{ ref: string; times: number }> | null }> }

test('a service keeps its own order of a song without touching the library, and goes back to the original with null', async () => {
  const { song, verse, chorus } = await songWithLyrics()
  const service = await newService()
  const added = (await (await call('editor', 'POST', `${base(service.id)}/entries`, { songId: song.id })).json()) as Ordered
  const entry = added.entries[0]!
  expect(entry.order).toBeNull()
  const patch = (subject: string, body: unknown) => call(subject, 'PATCH', `${base(service.id)}/entries/${entry.id}`, body)
  const order = [{ ref: chorus, times: 2 }, { ref: verse, times: 1 }]
  expect(((await (await patch('editor', { order })).json()) as Ordered).entries[0]!.order).toEqual(order)
  expect(((await (await call('member', 'GET', base(service.id))).json()) as Ordered).entries[0]!.order).toEqual(order)
  const library = (await (await call('editor', 'GET', `/api/songs/${song.id}/lyrics`)).json()) as { order: unknown; version: number }
  expect(library).toMatchObject({ version: 1, order: [{ section: 0, times: 1 }, { section: 1, times: 1 }] })
  // Another change of the entry keeps the order.
  expect(((await (await patch('editor', { key: 'G' })).json()) as Ordered).entries[0]!.order).toEqual(order)
  expect(((await (await patch('editor', { order: null })).json()) as Ordered).entries[0]!.order).toBeNull()
})

test('only whoever edits the setlist sets an order; what the lyrics no longer have is dropped; a moment has none', async () => {
  const { song, chorus } = await songWithLyrics()
  const service = await newService()
  await call('editor', 'POST', `${base(service.id)}/entries`, { songId: song.id })
  const list = (await (await call('editor', 'POST', `${base(service.id)}/entries`, { moment: 'Ofrenda' })).json()) as Ordered
  const [entry, moment] = list.entries
  const patch = (subject: string, id: string, order: unknown) => call(subject, 'PATCH', `${base(service.id)}/entries/${id}`, { order })
  expect((await patch('member', entry!.id, [{ ref: chorus, times: 1 }])).status).toBe(403)
  for (const bad of [[], [{ ref: chorus, times: 9 }], [{ ref: chorus }, { ref: 'con espacio', times: 1 }], Array.from({ length: 121 }, () => ({ ref: chorus, times: 1 }))]) expect((await patch('editor', entry!.id, bad)).status).toBe(400)
  expect((await patch('editor', moment!.id, [{ ref: chorus, times: 1 }])).status).toBe(400)
  const mixed = await patch('editor', entry!.id, [{ ref: 'borrada', times: 1 }, { ref: chorus, times: 3 }])
  expect(((await mixed.json()) as Ordered).entries[0]!.order).toEqual([{ ref: chorus, times: 3 }])
  expect(((await (await patch('editor', entry!.id, [{ ref: 'borrada', times: 1 }])).json()) as Ordered).entries[0]!.order).toBeNull()
})

test('adding an entry can restore its own order (undo of a removal)', async () => {
  const { song, chorus } = await songWithLyrics()
  const service = await newService()
  const added = await call('editor', 'POST', `${base(service.id)}/entries`, { songId: song.id, order: [{ ref: chorus, times: 2 }] })
  expect(((await added.json()) as Ordered).entries[0]!.order).toEqual([{ ref: chorus, times: 2 }])
})

// Moments group songs: a moment's songs sit right after it, contiguous; the order stays flat and gapless.
async function momentSetlist() {
  const service = await newService()
  const [one, two, three] = [await newSong('Canto inventado uno', 'A'), await newSong('Canto inventado dos', 'B'), await newSong('Canto inventado tres', 'C')]
  const post = async (body: unknown) => (await (await call('editor', 'POST', `${base(service.id)}/entries`, body)).json()) as Setlist
  await post({ songId: one.id })
  const withMoment = await post({ moment: 'Ofrenda' })
  const moment = withMoment.entries[1]!.id
  await post({ songId: two.id })
  return { service, moment, songs: [one, two, three] }
}
const stored = (serviceId: string) => db.setlistEntry.findMany({ where: { serviceId }, orderBy: { position: 'asc' }, select: { position: true, momentId: true, moment: true, song: { select: { title: true } } } })
  .then(rows => rows.map(row => [row.position, row.song?.title ?? row.moment, row.momentId]))

test('every entry carries its moment: null when loose or when it is a moment', async () => {
  const { service } = await momentSetlist()
  expect((await read('member', service.id)).entries.map(entry => entry.momentId)).toEqual([null, null, null])
})

test('a song added to a moment goes to the end of its block, ignoring the position', async () => {
  const { service, moment, songs } = await momentSetlist()
  const first = await call('editor', 'POST', `${base(service.id)}/entries`, { songId: songs[2].id, momentId: moment, position: 0 })
  expect(first.status).toBe(201)
  const body = await first.json() as Setlist
  expect(labels(body)).toEqual(['Canto inventado uno', 'Ofrenda', 'Canto inventado tres', 'Canto inventado dos'])
  expect(body.entries[2]).toMatchObject({ kind: 'SONG', momentId: moment })
  const extra = await newSong('Canto inventado cuatro', 'D')
  await call('editor', 'POST', `${base(service.id)}/entries`, { songId: extra.id, momentId: moment })
  expect(await stored(service.id)).toEqual([
    [0, 'Canto inventado uno', null], [1, 'Ofrenda', null], [2, 'Canto inventado tres', moment], [3, 'Canto inventado cuatro', moment], [4, 'Canto inventado dos', null],
  ])
  expect((await read('editor', service.id)).version).toBe(5)
})

test('adding into an unknown moment, a song as moment, another service moment, or a moment into a moment is refused', async () => {
  const { service, moment, songs } = await momentSetlist()
  const other = await newService('church-a', 'person-a', '2026-11-22')
  const foreign = (await db.setlistEntry.create({ data: { serviceId: other.id, position: 0, moment: 'Ajena' } })).id
  const songEntry = (await read('editor', service.id)).entries[0]!.id
  for (const body of [{ songId: songs[2].id, momentId: 'no-existe' }, { songId: songs[2].id, momentId: songEntry }, { songId: songs[2].id, momentId: foreign }, { moment: 'Bautizos', momentId: moment }]) {
    const refused = await call('editor', 'POST', `${base(service.id)}/entries`, body)
    expect(refused.status, JSON.stringify(body)).toBe(400)
    expect(await refused.json()).toEqual({ error: 'Invalid request' })
  }
  expect(await db.setlistEntry.count({ where: { serviceId: service.id } })).toBe(3)
  expect((await read('editor', service.id)).version).toBe(3)
})

test('a loose entry added at a position inside a block lands right after the block', async () => {
  const { service, moment, songs } = await momentSetlist()
  await call('editor', 'POST', `${base(service.id)}/entries`, { songId: songs[2].id, momentId: moment })
  const added = await call('editor', 'POST', `${base(service.id)}/entries`, { moment: 'Bautizos', position: 2 })
  expect(added.status).toBe(201)
  expect(await stored(service.id)).toEqual([
    [0, 'Canto inventado uno', null], [1, 'Ofrenda', null], [2, 'Canto inventado tres', moment], [3, 'Bautizos', null], [4, 'Canto inventado dos', null],
  ])
})

test('editing a song moves it into a moment (end of the block) and out of it (right after the block), with a new version', async () => {
  const { service, moment, songs } = await momentSetlist()
  await call('editor', 'POST', `${base(service.id)}/entries`, { songId: songs[2].id, momentId: moment })
  const [loose] = (await read('editor', service.id)).entries
  const before = (await read('editor', service.id)).version
  const patch = (id: string, body: unknown) => call('editor', 'PATCH', `${base(service.id)}/entries/${id}`, body)
  const entered = await patch(loose!.id, { momentId: moment })
  expect(entered.status).toBe(200)
  const enteredBody = await entered.json() as Setlist
  expect(labels(enteredBody)).toEqual(['Ofrenda', 'Canto inventado tres', 'Canto inventado uno', 'Canto inventado dos'])
  expect(enteredBody.version).toBe(before + 1)
  expect(await stored(service.id)).toEqual([[0, 'Ofrenda', null], [1, 'Canto inventado tres', moment], [2, 'Canto inventado uno', moment], [3, 'Canto inventado dos', null]])
  const child = enteredBody.entries[1]!.id
  const left = await patch(child, { momentId: null })
  expect(left.status).toBe(200)
  expect((await left.json() as Setlist).version).toBe(before + 2)
  expect(await stored(service.id)).toEqual([[0, 'Ofrenda', null], [1, 'Canto inventado uno', moment], [2, 'Canto inventado tres', null], [3, 'Canto inventado dos', null]])
})

test('editing a song from one moment straight into another puts it at the end of the new block', async () => {
  const { service, moment, songs } = await momentSetlist()
  await call('editor', 'POST', `${base(service.id)}/entries`, { songId: songs[2].id, momentId: moment })
  const second = ((await (await call('editor', 'POST', `${base(service.id)}/entries`, { moment: 'Bautizos' })).json()) as Setlist).entries.at(-1)!.id
  const child = (await read('editor', service.id)).entries[2]!.id
  const before = (await read('editor', service.id)).version
  const moved = await call('editor', 'PATCH', `${base(service.id)}/entries/${child}`, { momentId: second })
  expect(moved.status).toBe(200)
  expect((await moved.json() as Setlist).version).toBe(before + 1)
  expect(await stored(service.id)).toEqual([
    [0, 'Canto inventado uno', null], [1, 'Ofrenda', null], [2, 'Canto inventado dos', null], [3, 'Bautizos', null], [4, 'Canto inventado tres', second],
  ])
})

test('editing into an unknown moment, or a moment into a moment, is refused and changes nothing', async () => {
  const { service, moment } = await momentSetlist()
  const [song] = (await read('editor', service.id)).entries
  const patch = (id: string, body: unknown) => call('editor', 'PATCH', `${base(service.id)}/entries/${id}`, body)
  for (const [id, body] of [[song!.id, { momentId: 'no-existe' }], [song!.id, { momentId: song!.id }], [moment, { momentId: moment }], [moment, { moment: 'Otro', momentId: null }]] as const) {
    const refused = await patch(id, body)
    expect(refused.status, JSON.stringify(body)).toBe(400)
    expect(await refused.json()).toEqual({ error: 'Invalid request' })
  }
  expect(await stored(service.id)).toEqual([[0, 'Canto inventado uno', null], [1, 'Ofrenda', null], [2, 'Canto inventado dos', null]])
  expect((await read('editor', service.id)).version).toBe(3)
})

test('deleting a moment leaves its songs loose in the same place', async () => {
  const { service, moment, songs } = await momentSetlist()
  await call('editor', 'POST', `${base(service.id)}/entries`, { songId: songs[2].id, momentId: moment })
  const removed = await call('editor', 'DELETE', `${base(service.id)}/entries/${moment}`)
  expect(removed.status).toBe(200)
  expect(labels(await removed.json() as Setlist)).toEqual(['Canto inventado uno', 'Canto inventado tres', 'Canto inventado dos'])
  expect(await stored(service.id)).toEqual([[0, 'Canto inventado uno', null], [1, 'Canto inventado tres', null], [2, 'Canto inventado dos', null]])
})

test('a reorder moves a moment with its songs, but never takes a song out of its block or puts a loose one inside', async () => {
  const { service, moment, songs } = await momentSetlist()
  await call('editor', 'POST', `${base(service.id)}/entries`, { songId: songs[2].id, momentId: moment })
  const before = await read('editor', service.id)
  const [one, , three, two] = before.entries.map(entry => entry.id)
  const reorder = (entryIds: string[]) => call('editor', 'PUT', `${base(service.id)}/order`, { version: before.version, entryIds })
  for (const ids of [[one!, moment, two!, three!], [three!, one!, moment, two!], [moment, one!, three!, two!]]) {
    const refused = await reorder(ids)
    expect(refused.status, ids.join()).toBe(400)
    expect(await refused.json()).toEqual({ error: 'Invalid request' })
  }
  expect(await stored(service.id)).toEqual([[0, 'Canto inventado uno', null], [1, 'Ofrenda', null], [2, 'Canto inventado tres', moment], [3, 'Canto inventado dos', null]])
  const moved = await reorder([moment, three!, two!, one!])
  expect(moved.status).toBe(200)
  expect((await moved.json() as Setlist).version).toBe(before.version + 1)
  expect(await stored(service.id)).toEqual([[0, 'Ofrenda', null], [1, 'Canto inventado tres', moment], [2, 'Canto inventado dos', null], [3, 'Canto inventado uno', null]])
})

test('the database refuses a moment inside a moment', async () => {
  const { service, moment } = await momentSetlist()
  await expect(db.setlistEntry.create({ data: { serviceId: service.id, position: 3, moment: 'Dentro', momentId: moment } })).rejects.toThrow()
})
