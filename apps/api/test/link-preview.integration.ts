import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { createApp } from '../src/app.js'
import { connectDatabase } from '../src/database.ts'
import { createLimiter } from '../src/rate-limit.js'
import { seedFixtures } from './fixtures.ts'
import { sessionFixture } from './session-fixture.mjs'

const url = process.env.TEST_DATABASE_URL
if (!url || !/^postgresql:\/\/planlyrics_fixture@127\.0\.0\.1:\d+\/plan_lyrics_access_fixture$/.test(url)) throw new Error('Use pnpm test:db')
const db = connectDatabase(url)
const fixture = sessionFixture()
// Thursday 12 Nov 2026.
const api = createApp(fixture.config, db, () => new Date('2026-11-12T18:00:00Z'), { shareSecret: 'fixture-share-secret-fixture-share-secret', publicLimiter: createLimiter({ limit: 1000, windowMs: 60_000 }) })

beforeAll(() => seedFixtures(db))
const reset = async () => {
  await db.service.deleteMany()
  await db.song.deleteMany({ where: { authorKey: 'vista previa' } })
  await db.church.update({ where: { id: 'church-a' }, data: { usesPreaching: false } })
}
beforeEach(async () => { await reset() })
afterAll(async () => { await reset(); await db.$disconnect() })

const service = (date: string, title = `Domingo ${Number(date.slice(8))}`) => db.service.create({ data: { churchId: 'church-a', directorId: 'person-a', title, status: 'PUBLISHED', date: new Date(`${date}T00:00:00Z`), time: '10:00' } })
async function link(endpoint: string, body: unknown) {
  const response = await api.request(endpoint, { method: 'POST', headers: { Authorization: `Bearer ${fixture.token('fixture-editor')}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return ((await response.json()) as { path: string }).path
}
const preview = async (path: string) => {
  const response = await api.request(path, { headers: { host: 'app.example' } })
  const html = await response.text()
  const meta = (name: string) => html.match(new RegExp(`<meta property="og:${name}" content="([^"]*)"`))?.[1]
  return { response, title: meta('title'), description: meta('description'), image: meta('image') }
}
const addSongs = async (serviceId: string, titles: string[]) => {
  for (const [position, title] of titles.entries()) {
    const song = await db.song.create({ data: { title, author: 'Vista previa', titleKey: title.toLowerCase(), authorKey: 'vista previa' } })
    await db.setlistEntry.create({ data: { serviceId, position, songId: song.id } })
  }
}
const directorName = async () => (await db.person.findUniqueOrThrow({ where: { id: 'person-a' } })).name

test('a proposal link previews the date of the service and who directs it', async () => {
  const target = await service('2026-11-22')
  await db.service.update({ where: { id: target.id }, data: { status: 'DRAFT' } })
  const shown = await preview(await link('/api/proposal-links', { serviceId: target.id }))
  expect(shown.response.status).toBe(200)
  expect(shown.response.headers.get('Content-Type')).toContain('text/html')
  expect(shown.response.headers.get('Cache-Control')).toBe('no-store')
  expect(shown.title).toBe('Propuesta de cantos · domingo 22 de noviembre')
  expect(shown.description).toBe(`Dirige ${await directorName()} · Fixture Church A`)
  expect(shown.image).toBe('https://app.example/icons/icon-512.png')
})

test('a setlist link previews its date and director, and hides the name when the link hides people', async () => {
  const target = await service('2026-11-22')
  const scope = { kind: 'service', serviceId: target.id }
  const named = await preview(await link('/api/share-links', { version: 'PRAISE', scope, blocks: { people: true } }))
  expect(named.title).toBe('Alabanza · domingo 22 de noviembre')
  expect(named.description).toBe(`Dirige ${await directorName()} · Fixture Church A`)
  const anonymous = await preview(await link('/api/share-links', { version: 'PRAISE', scope, blocks: { people: false } }))
  expect(anonymous.description).toBe('Fixture Church A')
})

const november = { kind: 'range', from: '2026-11-01', to: '2026-11-30' }

test('a setlist link of one service previews its first songs', async () => {
  const target = await service('2026-11-22')
  await addSongs(target.id, ['Canto uno', 'Canto dos', 'Canto tres', 'Canto cuatro'])
  const shown = await preview(await link('/api/share-links', { version: 'PRAISE', scope: { kind: 'service', serviceId: target.id }, blocks: { people: false } }))
  expect(shown.description).toBe('Canto uno, Canto dos, Canto tres y 1 más · Fixture Church A')
})

test('a praise link of a month says who directs each date, or how many songs when it hides people', async () => {
  await service('2026-11-15')
  await addSongs((await service('2026-11-22')).id, ['Canto uno'])
  const named = await preview(await link('/api/share-links', { version: 'PRAISE', scope: november, blocks: { people: true } }))
  expect(named.title).toBe('Alabanza · noviembre')
  expect(named.description).toBe(`dom 15: dirige ${await directorName()} · dom 22: dirige ${await directorName()} · Fixture Church A`)
  const anonymous = await preview(await link('/api/share-links', { version: 'PRAISE', scope: november, blocks: { people: false } }))
  expect(anonymous.description).toBe('dom 15: por confirmar · dom 22: 1 canto · Fixture Church A')
})

test('a preaching link previews the topics of the month, or of its one service', async () => {
  await db.church.update({ where: { id: 'church-a' }, data: { usesPreaching: true } })
  const first = await service('2026-11-15')
  const second = await service('2026-11-22')
  await db.servicePreaching.create({ data: { serviceId: first.id, churchId: 'church-a', topic: 'Gálatas 1', preacherId: 'person-a' } })
  await db.servicePreaching.create({ data: { serviceId: second.id, churchId: 'church-a', topic: 'Dios con nosotros', passages: ['Mateo 1:23'] } })
  const month = await preview(await link('/api/share-links', { version: 'PREACHING', scope: november, blocks: { people: true } }))
  expect(month.title).toBe('Predicación · noviembre')
  expect(month.description).toBe(`dom 15: Gálatas 1, ${await directorName()} · dom 22: Dios con nosotros (Mateo 1:23) · Fixture Church A`)
  const single = await preview(await link('/api/share-links', { version: 'PREACHING', scope: { kind: 'service', serviceId: first.id }, blocks: { people: true } }))
  expect(single.title).toBe('Predicación · domingo 15 de noviembre')
  expect(single.description).toBe(`Gálatas 1 · Predica ${await directorName()} · Fixture Church A`)
})

test('a special service is previewed by its name, and the ministry roster names who directs and who preaches', async () => {
  await db.church.update({ where: { id: 'church-a' }, data: { usesPreaching: true } })
  const special = await service('2026-11-22', 'Aniversario')
  await service('2026-11-29')
  await db.servicePreaching.create({ data: { serviceId: special.id, churchId: 'church-a', topic: 'La fe', preacherId: 'person-a' } })
  const praise = await preview(await link('/api/share-links', { version: 'CONGREGATION', scope: { kind: 'service', serviceId: special.id } }))
  expect(praise.title).toBe('Alabanza · Aniversario')
  expect(praise.description).toBe('domingo 22 de noviembre · Fixture Church A')
  // A name that already says «Alabanza» is not said twice, as in the page.
  await db.service.update({ where: { id: special.id }, data: { title: 'Alabanza de fin de año' } })
  expect((await preview(await link('/api/share-links', { version: 'CONGREGATION', scope: { kind: 'service', serviceId: special.id } }))).title).toBe('Alabanza de fin de año')
  await db.service.update({ where: { id: special.id }, data: { title: 'Aniversario' } })
  const roster = await preview(await link('/api/share-links', { version: 'MINISTRY', scope: november }))
  expect(roster.title).toBe('Ministerio · noviembre')
  expect(roster.description).toBe(`dom 22: Aniversario, La fe, dirige ${await directorName()}, predica ${await directorName()} · dom 29: dirige ${await directorName()} · Fixture Church A`)
})

test('a long range names the months and only its first dates', async () => {
  for (const date of ['2026-11-15', '2026-11-22', '2026-11-29', '2026-12-06', '2026-12-13', '2026-12-20']) await service(date)
  const shown = await preview(await link('/api/share-links', { version: 'PRAISE', scope: { kind: 'range', from: '2026-11-01', to: '2026-12-31' }, blocks: { people: false } }))
  expect(shown.title).toBe('Alabanza · noviembre a diciembre')
  expect(shown.description).toBe('dom 15: por confirmar · dom 22: por confirmar · dom 29: por confirmar · dom 6: por confirmar · y 2 más · Fixture Church A')
})

test('a range already under way names the dates ahead, today included; one that is over keeps its dates', async () => {
  for (const date of ['2026-10-25', '2026-11-01', '2026-11-03', '2026-11-08', '2026-11-10', '2026-11-12', '2026-11-15']) await service(date)
  const shown = await preview(await link('/api/share-links', { version: 'PRAISE', scope: november, blocks: { people: false } }))
  expect(shown.title).toBe('Alabanza · noviembre')
  expect(shown.description).toBe('jue 12: por confirmar · dom 15: por confirmar · Fixture Church A')
  const over = await preview(await link('/api/share-links', { version: 'PRAISE', scope: { kind: 'range', from: '2026-10-25', to: '2026-11-08' }, blocks: { people: false } }))
  expect(over.description).toBe('dom 25: por confirmar · dom 1: por confirmar · mar 3: por confirmar · dom 8: por confirmar · Fixture Church A')
})

test('the song list and the songbook preview how many songs they hold and the newest ones', async () => {
  await addSongs((await service('2026-11-22')).id, ['Canto recién llegado'])
  const list = await preview('/cantos')
  expect(list.title).toBe('Lista de cantos')
  expect(list.description).toMatch(/^\d+ cantos?, con su tono y letra\. Lo más nuevo: Canto recién llegado/)
  const songbook = await preview('/cancionero')
  expect(songbook.title).toBe('Cancionero')
  // The songbook only counts published lyrics: a song without them is not named.
  expect(songbook.description).not.toContain('Canto recién llegado')
})

test('a link that does not work says nothing about any church or person', async () => {
  for (const path of ['/p/AAAAAAAAAAAA', '/m/AAAAAAAAAAAA', '/p/x', '/m/x']) {
    const shown = await preview(path)
    expect(shown.response.status, path).toBe(404)
    expect(shown.title, path).toBe('Plan &#38; Lyrics')
    expect(shown.description, path).toBe('Este enlace no está disponible.')
  }
})
