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
const reset = () => db.service.deleteMany()
beforeEach(async () => { await reset() })
afterAll(async () => { await reset(); await db.$disconnect() })

const service = (date: string) => db.service.create({ data: { churchId: 'church-a', directorId: 'person-a', title: 'Servicio ficticio', status: 'PUBLISHED', date: new Date(`${date}T00:00:00Z`), time: '10:00' } })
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
const directorName = async () => (await db.person.findUniqueOrThrow({ where: { id: 'person-a' } })).name

test('a proposal link previews the date of the service and who directs it', async () => {
  const target = await service('2026-11-22')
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
  expect(named.title).toBe('Setlist · domingo 22 de noviembre')
  expect(named.description).toBe(`Dirige ${await directorName()} · Fixture Church A`)
  const anonymous = await preview(await link('/api/share-links', { version: 'PRAISE', scope, blocks: { people: false } }))
  expect(anonymous.description).toBe('Fixture Church A')
})

test('a link with several services previews the range', async () => {
  await service('2026-11-15')
  await service('2026-11-22')
  const shown = await preview(await link('/api/share-links', { version: 'PRAISE', scope: { kind: 'range', from: '2026-11-01', to: '2026-11-30' } }))
  expect(shown.title).toBe('Setlist · domingo 15 de noviembre al domingo 22 de noviembre')
  expect(shown.description).toBe('Fixture Church A')
})

test('the song list and the songbook preview what they are', async () => {
  expect(await preview('/cantos')).toMatchObject({ title: 'Lista de cantos', description: 'Los cantos que cantamos, con su tono y letra.' })
  expect(await preview('/cancionero')).toMatchObject({ title: 'Cancionero', description: 'Las letras de los cantos.' })
})

test('a link that does not work says nothing about any church or person', async () => {
  for (const path of ['/p/AAAAAAAAAAAA', '/m/AAAAAAAAAAAA', '/p/x', '/m/x']) {
    const shown = await preview(path)
    expect(shown.response.status, path).toBe(404)
    expect(shown.title, path).toBe('Plan &#38; Lyrics')
    expect(shown.description, path).toBe('Este enlace no está disponible.')
  }
})
