import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { createApp } from '../src/app.js'
import { connectDatabase } from '../src/database.ts'
import { nameKey } from '../src/people-rules.js'
import { seedFixtures } from './fixtures.ts'
import { sessionFixture } from './session-fixture.mjs'

// The public song page of a church (`/cantos/<address>`) and what each church hides. Only fictitious songs and texts.
const url = process.env.TEST_DATABASE_URL
if (!url || !/^postgresql:\/\/planlyrics_fixture@127\.0\.0\.1:\d+\/plan_lyrics_access_fixture$/.test(url)) throw new Error('Use pnpm test:db')
const db = connectDatabase(url)
const fixture = sessionFixture()
const api = createApp(fixture.config, db, () => new Date('2026-11-12T18:00:00Z'))
const reset = async () => {
  await db.churchSong.deleteMany()
  await db.songLyrics.deleteMany()
  await db.song.deleteMany({ where: { baseSongId: { not: null } } })
  await db.song.deleteMany()
  await db.church.updateMany({ data: { songPage: null } })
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
const publicly = (path: string) => api.request(`/api/public/churches/${path}`)
const titles = async (address: string) => (await json<{ songs: Array<{ title: string }> }>(await publicly(`${address}/songs`))).songs.map(song => song.title)

/** A song with published lyrics, in the repertoire of the churches given. */
async function song(title: string, { owner = null as string | null, churches = [] as string[], published = true, ...rest }: { owner?: string | null; churches?: string[]; published?: boolean; pending?: boolean; visibleToCongregation?: boolean; replacesSongId?: string; baseSongId?: string } = {}) {
  const verse = await db.sectionType.findFirstOrThrow({ where: { system: 'VERSE' } })
  return (await db.song.create({ data: {
    title, author: 'Autora Uno', titleKey: nameKey(title), authorKey: nameKey('Autora Uno'), churchId: owner, bpm: 72, links: ['https://youtu.be/ejemplo'], ...rest,
    churches: { create: churches.map(churchId => ({ churchId })) },
    lyrics: { create: { published, key: 'G', version: 1, sections: { create: [{ position: 0, typeId: verse.id, text: `Texto de ${title}`, chordPro: `[G]Texto de ${title}` }] } } },
  }, select: { id: true } })).id
}
const pages = () => Promise.all([db.church.update({ where: { id: 'church-a' }, data: { songPage: 'iglesia-a' } }), db.church.update({ where: { id: 'church-b' }, data: { songPage: 'iglesia-b' } })])

test('the page of a church shows its repertoire: what it took from General plus its own, never the rest', async () => {
  await pages()
  const general = await song('Canto elegido', { churches: ['church-a'] })
  await song('Canto sin elegir')
  await song('Canto propio de A', { owner: 'church-a', churches: ['church-a'] })
  await song('Canto propio de B', { owner: 'church-b', churches: ['church-b', 'church-a'] }) // a stray link, as a bug would leave it
  const response = await publicly('iglesia-a/songs')
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(response.headers.get('x-robots-tag')).toContain('noindex')
  const body = await json(response)
  expect(body.church).toBe('Fixture Church A')
  expect(body.songs.map((item: { title: string }) => item.title)).toEqual(['Canto elegido', 'Canto propio de A'])
  expect(body.songs[0]).toEqual({ id: general, title: 'Canto elegido', author: 'Autora Uno', key: 'G', bpm: 72, hasLyrics: true })
  expect(JSON.stringify(body)).not.toMatch(/church-a|youtu|Texto de/)
  expect(await titles('iglesia-b')).toEqual(['Canto propio de B'])
})

test('a church that edited a General song shows its version, not both', async () => {
  await pages()
  const original = await song('Canto base', { churches: ['church-a', 'church-b'] })
  await song('Canto base (versión)', { owner: 'church-a', churches: ['church-a'], replacesSongId: original, baseSongId: original })
  expect(await titles('iglesia-a')).toEqual(['Canto base (versión)'])
  expect(await titles('iglesia-b')).toEqual(['Canto base'])
})

test('a song a director typed stays off the public page until an editor confirms it', async () => {
  await pages()
  await song('Canto elegido', { churches: ['church-a'] })
  const typed = await song('Título escrito', { owner: 'church-a', churches: ['church-a'], pending: true })
  const preview = async () => (await api.request('/cantos/iglesia-a')).text()
  expect(await titles('iglesia-a')).toEqual(['Canto elegido'])
  expect((await publicly(`iglesia-a/songs/${typed}/lyrics`)).status).toBe(404)
  expect(await preview()).not.toContain('Título escrito')
  // Whoever chooses the songs is told which ones still wait.
  const waiting = async () => (await json<{ songs: Array<{ id: string; pending?: boolean }> }>(await call('editor', 'GET', '/api/song-page'))).songs.filter(item => item.pending).map(item => item.id)
  expect(await waiting()).toEqual([typed])
  expect((await call('editor', 'PATCH', `/api/songs/${typed}`, { title: 'Título escrito', author: '' })).status).toBe(200)
  expect(await waiting()).toEqual([])
  expect(await titles('iglesia-a')).toEqual(['Canto elegido', 'Título escrito'])
  expect(await preview()).toContain('Título escrito')
})

test('the lyrics open only through a page that shows the song, published and without chords', async () => {
  await pages()
  const own = await song('Canto propio', { owner: 'church-a', churches: ['church-a'] })
  const draft = await song('Canto borrador', { churches: ['church-a'], published: false })
  const outside = await song('Canto sin elegir')
  const hidden = await song('Canto oculto', { churches: ['church-a'] })
  await db.churchSong.update({ where: { churchId_songId: { churchId: 'church-a', songId: hidden } }, data: { hidden: true } })
  const response = await publicly(`iglesia-a/songs/${own}/lyrics`)
  expect(response.status).toBe(200)
  expect(await json(response)).toEqual({ sections: [{ name: 'Verso', text: 'Texto de Canto propio', repeat: 1 }] })
  for (const path of [`iglesia-b/songs/${own}/lyrics`, ...[draft, outside, hidden, 'no-existe'].map(id => `iglesia-a/songs/${id}/lyrics`)]) expect((await publicly(path)).status, path).toBe(404)
  expect((await api.request(`/api/public/songs/${own}/lyrics`)).status).toBe(404)
})

test('without an address there is no page, and an unknown or malformed one answers the same', async () => {
  const own = await song('Canto propio', { owner: 'church-a', churches: ['church-a'] })
  const answers = await Promise.all(['iglesia-a/songs', 'null/songs', 'Iglesia%20A/songs', 'church-a/songs', `iglesia-a/songs/${own}/lyrics`].map(async path => { const response = await publicly(path); return [response.status, await response.text()] }))
  expect(answers).toEqual(answers.map(() => [404, JSON.stringify({ error: 'Not found' })]))
  const preview = await api.request('/cantos/iglesia-a')
  expect(preview.status).toBe(404)
  expect(await preview.text()).not.toMatch(/Fixture Church|Canto propio/)
})

test('hiding is of each church: it changes neither the others nor the general page', async () => {
  await pages()
  const id = await song('Canto compartido', { churches: ['church-a', 'church-b'] })
  const saved = await call('editor', 'PUT', `/api/songs/${id}/church`, { visible: false })
  expect(saved.status).toBe(200)
  expect(await json(saved)).toEqual({ inChurch: true, isNew: false, visible: false })
  expect(await json(await call('editor', 'GET', `/api/songs/${id}/church`))).toEqual({ inChurch: true, isNew: false, visible: false, canEdit: true })
  expect(await titles('iglesia-a')).toEqual([])
  expect(await titles('iglesia-b')).toEqual(['Canto compartido'])
  expect(await json(await api.request('/api/public/songs'))).toHaveLength(1)
  // Each mark leaves the other as it was.
  await call('editor', 'PUT', `/api/songs/${id}/church`, { isNew: true })
  expect(await json(await call('editor', 'GET', `/api/songs/${id}/church`))).toMatchObject({ isNew: true, visible: false })
  await call('editor', 'PUT', `/api/songs/${id}/church`, { visible: true })
  expect(await json(await call('editor', 'GET', `/api/songs/${id}/church`))).toMatchObject({ isNew: true, visible: true })
  expect((await call('member', 'PUT', `/api/songs/${id}/church`, { visible: false })).status).toBe(403)
  expect((await call('editor', 'PUT', `/api/songs/${id}/church`, {})).status).toBe(400)
})

test('the visibility of the general page belongs to whoever edits General; from a church it only changes that church', async () => {
  await pages()
  const id = await song('Canto compartido', { churches: ['church-a', 'church-b'] })
  const patch = (subject: string, visibleToCongregation: boolean) => call(subject, 'PATCH', `/api/songs/${id}`, { title: 'Canto compartido', author: 'Autora Uno', visibleToCongregation })
  // What a tab open on the previous version still sends.
  expect((await patch('editor', false)).status).toBe(200)
  expect(await db.song.findUniqueOrThrow({ where: { id }, select: { visibleToCongregation: true } })).toEqual({ visibleToCongregation: true })
  expect([await titles('iglesia-a'), await titles('iglesia-b')]).toEqual([[], ['Canto compartido']])
  await patch('editor', true)
  expect((await patch('combined', false)).status).toBe(200)
  expect(await json(await api.request('/api/public/songs'))).toEqual([])
  expect([await titles('iglesia-a'), await titles('iglesia-b')]).toEqual([['Canto compartido'], ['Canto compartido']])
})

test('a hidden song stays hidden in the version the church makes of it, and when it enters General', async () => {
  await pages()
  const id = await song('Canto base', { churches: ['church-a'] })
  await call('editor', 'PUT', `/api/songs/${id}/church`, { visible: false })
  const version = await json(await call('editor', 'PATCH', `/api/songs/${id}`, { title: 'Canto cambiado', author: 'Autora Uno' }))
  expect(version.id).not.toBe(id)
  expect(await titles('iglesia-a')).toEqual([])
  const own = await song('Canto propio', { owner: 'church-a', churches: ['church-a'] })
  await call('editor', 'PUT', `/api/songs/${own}/church`, { visible: false })
  expect((await call('owner', 'POST', `/api/songs/${own}/general`)).status).toBe(200)
  expect(await db.song.findUniqueOrThrow({ where: { id: own }, select: { churchId: true, visibleToCongregation: true } })).toEqual({ churchId: null, visibleToCongregation: false })
})

test('the marks saved just before an edit go with the version it creates, in that church only', async () => {
  const id = await song('Canto base', { churches: ['church-a', 'church-b'] })
  // The order the edit screen uses: the marks on the General song, then the change that makes the version.
  await call('editor', 'PUT', `/api/songs/${id}/church`, { isNew: true, visible: false })
  const version = await json(await call('editor', 'PATCH', `/api/songs/${id}`, { title: 'Canto cambiado', author: 'Autora Uno' }))
  expect(version.id).not.toBe(id)
  expect(await db.churchSong.findMany({ orderBy: { churchId: 'asc' }, select: { churchId: true, songId: true, isNew: true, hidden: true } })).toEqual([
    { churchId: 'church-a', songId: version.id, isNew: true, hidden: true },
    { churchId: 'church-b', songId: id, isNew: false, hidden: false },
  ])
})

test('a song created hidden starts hidden in its church', async () => {
  await pages()
  expect((await call('editor', 'POST', '/api/songs', { title: 'Canto reservado', author: '', visibleToCongregation: false })).status).toBe(201)
  expect((await call('editor', 'POST', '/api/songs', { title: 'Canto nuevo', author: '' })).status).toBe(201)
  expect(await titles('iglesia-a')).toEqual(['Canto nuevo'])
})

test('the administrator picks, changes and turns off the address; an editor sees it and a member does not', async () => {
  const id = await song('Canto elegido', { churches: ['church-a'] })
  const put = (subject: string, address: unknown, church?: string) => call(subject, 'PUT', '/api/song-page', { address }, church)
  expect(await json(await call('editor', 'GET', '/api/song-page'))).toEqual({ address: null, songs: [{ id, title: 'Canto elegido', author: 'Autora Uno', visible: true }] })
  expect((await call('member', 'GET', '/api/song-page')).status).toBe(403)
  for (const subject of ['member', 'editor', 'combined']) expect((await put(subject, 'iglesia-a')).status, subject).toBe(403)
  for (const bad of ['ab', 'Iglesia', 'con espacio', 'ñandú', '-a-b', 'a--b', 'x'.repeat(61), '', 5]) expect((await put('admin', bad)).status, String(bad)).toBe(400)
  const saved = await put('admin', 'iglesia-a')
  expect([saved.status, await json(saved)]).toEqual([200, { address: 'iglesia-a' }])
  expect(await titles('iglesia-a')).toEqual(['Canto elegido'])
  expect((await put('admin', 'iglesia-a')).status).toBe(200)
  // The owner in support mode sets the one of another church, never a taken one.
  const taken = await put('owner', 'iglesia-a', 'church-b')
  expect([taken.status, await json(taken)]).toEqual([409, { error: 'Address taken' }])
  await put('admin', 'otra-direccion')
  expect((await publicly('iglesia-a/songs')).status).toBe(404)
  expect((await put('admin', null)).status).toBe(200)
  expect((await publicly('otra-direccion/songs')).status).toBe(404)
})

test('in a chat the address is previewed with the name of the church and what the page shows', async () => {
  await pages()
  await song('Canto elegido', { churches: ['church-a'] })
  await song('Canto ajeno', { owner: 'church-b', churches: ['church-b'] })
  const html = await (await api.request('/cantos/iglesia-a')).text()
  expect(html).toContain('Cantos · Fixture Church A')
  expect(html).toContain('1 canto, con su tono y letra. Lo más nuevo: Canto elegido.')
})

test('the migration keeps hidden in every church what was hidden for everyone', async () => {
  const [open, hidden] = [await song('Canto abierto', { churches: ['church-a'] }), await song('Canto oculto', { churches: ['church-a', 'church-b'], visibleToCongregation: false })]
  const sql = readFileSync(new URL('../prisma/migrations/20261223140000_church_song_page/migration.sql', import.meta.url), 'utf8')
  await db.$executeRawUnsafe(sql.slice(sql.indexOf('UPDATE')))
  const rows = await db.churchSong.findMany({ select: { songId: true, hidden: true } })
  expect(rows.filter(row => row.hidden).map(row => row.songId)).toEqual([hidden, hidden])
  expect(rows.find(row => row.songId === open)?.hidden).toBe(false)
})
