import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { createApp } from '../src/app.js'
import { connectDatabase } from '../src/database.ts'
import { seedFixtures } from './fixtures.ts'
import { sessionFixture } from './session-fixture.mjs'

const url = process.env.TEST_DATABASE_URL
if (!url || !/^postgresql:\/\/planlyrics_fixture@127\.0\.0\.1:\d+\/plan_lyrics_access_fixture$/.test(url)) throw new Error('Use pnpm test:db')
const db = connectDatabase(url)
const fixture = sessionFixture()
const api = createApp(fixture.config, db, () => new Date('2026-11-12T18:00:00Z'))
// `combined` is a plain member of church A; `editor` edits it. Both get a person here.
const ana = 'p-roster-member'
const eva = 'p-roster-editor'
const link = (personId: string) => ({ churchId_personId: { churchId: 'church-a', personId } })
const flags = (personId: string, data: { canPlay?: boolean; canDirect?: boolean; canPreach?: boolean }) =>
  db.churchPerson.update({ where: link(personId), data: { canPlay: false, canDirect: false, canPreach: false, ...data } })

beforeAll(async () => {
  await seedFixtures(db)
  for (const [id, name, userId] of [[ana, 'Ana', 'combined'], [eva, 'Eva', 'editor']] as const) {
    await db.person.upsert({ where: { id }, update: {}, create: { id, name, userId, churches: { create: { churchId: 'church-a' } } } })
  }
})
beforeEach(async () => {
  await db.service.deleteMany()
  await db.church.update({ where: { id: 'church-a' }, data: { usesPreaching: true } })
  await flags(ana, {})
  await flags(eva, { canDirect: true, canPreach: true })
})
afterAll(async () => {
  await db.service.deleteMany()
  await db.church.update({ where: { id: 'church-a' }, data: { usesPreaching: false } })
  await db.person.deleteMany({ where: { id: { in: [ana, eva] } } })
  await db.$disconnect()
})

const call = async (subject: string, method: string, path: string, body?: unknown) => {
  const response = await api.request(path, {
    method,
    headers: { Authorization: `Bearer ${fixture.token(`fixture-${subject}`)}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: response.status, body: await response.json() as any } // eslint-disable-line @typescript-eslint/no-explicit-any
}
const create = async (date: string, over: Record<string, unknown> = {}) =>
  (await call('editor', 'POST', '/api/services', { title: 'Servicio', date, status: 'PUBLISHED', directorId: 'person-a', ...over })).body.id as string
const refused = [400, { error: 'Directs and preaches' }]
const answer = (result: { status: number; body: unknown }) => [result.status, result.body]

const listed = async () => (await call('combined', 'GET', '/api/services?month=2026-11')).body as any[] // eslint-disable-line @typescript-eslint/no-explicit-any

test('from the moment a service is scheduled, it is on the calendar with its director; the setlist waits for publishing', async () => {
  const draft = await create('2026-11-13', { status: 'DRAFT', preacher: { personId: eva, topic: 'La fe' } })
  const published = await create('2026-11-20')
  await db.service.create({ data: { churchId: 'church-b', title: 'Ajeno', date: new Date('2026-11-15T00:00:00Z'), slot: 'MORNING', status: 'PUBLISHED' } })
  await db.assignment.create({ data: { churchId: 'church-a', serviceId: draft, roleName: 'Voces', personId: ana, source: 'MANUAL' } })
  await db.setlistEntry.create({ data: { serviceId: draft, position: 0, moment: 'Ofrenda' } })
  // Without the worship group only what they take part in is listed, and nothing of preaching that is not theirs.
  expect(await listed()).toMatchObject([{ id: draft, status: 'DRAFT', director: { name: 'Director person-a' }, songCount: 0, preaching: null,
    access: { praise: true, preaching: false } }])
  // The team is read inside the service, not sent with the list.
  expect((await listed())[0]).not.toHaveProperty('team')
  expect((await call('combined', 'GET', `/api/services/${published}/setlist`)).status).toBe(404)
  await flags(ana, { canPlay: true })
  expect((await listed()).map(item => item.id)).toEqual([draft, published])
  // Opening it shows the service and its team, never the unpublished setlist.
  expect((await call('combined', 'GET', `/api/services/${draft}/setlist`)).body.entries).toEqual([])
  expect((await call('editor', 'GET', `/api/services/${draft}/setlist`)).body.entries).toHaveLength(1)
  expect((await call('combined', 'GET', `/api/services/${published}/assignments`)).status).toBe(200)
  expect((await call('combined', 'GET', `/api/services/${draft}/preaching`)).body).toMatchObject({ preacher: null, topic: '' })
  await db.service.update({ where: { id: draft }, data: { status: 'PUBLISHED' } })
  expect((await call('combined', 'GET', `/api/services/${draft}/setlist`)).body.entries).toHaveLength(1)
})

test('whoever preaches sees their own date while it is still a draft', async () => {
  await flags(ana, { canPreach: true })
  const id = await create('2026-11-20', { status: 'DRAFT', preacher: { personId: ana, topic: 'La fe' } })
  expect(await listed()).toMatchObject([{ id, preaching: { topic: 'La fe', preacher: { name: 'Ana' } }, yours: { preaches: true } }])
  expect((await call('combined', 'GET', '/api/preaching?month=2026-11')).body).toHaveLength(1)
  expect((await call('combined', 'GET', `/api/services/${id}/preaching`)).body).toMatchObject({ topic: 'La fe' })
})

test('the preaching plan opens to whoever preaches or edits, and the church says so', async () => {
  expect((await call('combined', 'GET', '/api/preaching?month=2026-11')).status).toBe(403)
  expect((await call('combined', 'GET', '/api/active-church')).body).toMatchObject({ seesPreaching: false })
  await flags(ana, { canPreach: true })
  expect((await call('combined', 'GET', '/api/preaching?month=2026-11')).status).toBe(200)
  expect((await call('combined', 'GET', '/api/active-church')).body).toMatchObject({ seesPreaching: true })
  expect((await call('editor', 'GET', '/api/active-church')).body).toMatchObject({ seesPreaching: true })
})

test('an editor with a person also learns when it is their turn', async () => {
  await create('2026-11-13', { directorId: eva })
  expect((await call('editor', 'GET', '/api/services?month=2026-11')).body[0].yours).toEqual({ directs: true, preaches: false })
})

test('nobody directs and preaches the same service, however it is written', async () => {
  expect(answer(await call('editor', 'POST', '/api/services', { title: 'S', date: '2026-11-13', status: 'PUBLISHED', directorId: eva, preacher: { personId: eva } }))).toEqual(refused)
  expect(answer(await call('editor', 'POST', '/api/service-batches', { month: '2026-11', directorIds: [eva], entries: [{ date: '2026-11-13', title: 'V', time: '19:30', directorId: eva, preacherId: eva }] }))).toEqual(refused)
  const first = await create('2026-11-13', { directorId: eva })
  const second = await create('2026-11-20', { preacher: { personId: eva } })
  const section = { preacherId: eva, topic: 'La fe', passages: [], notes: '' }
  expect(answer(await call('editor', 'PUT', `/api/services/${first}/preaching`, section))).toEqual(refused)
  expect(answer(await call('editor', 'PATCH', `/api/services/${second}`, { directorId: eva }))).toEqual(refused)
  // The preacher stays stored while preaching is off, so the rule still holds.
  await db.church.update({ where: { id: 'church-a' }, data: { usesPreaching: false } })
  expect(answer(await call('editor', 'PATCH', `/api/services/${second}`, { directorId: eva }))).toEqual(refused)
  await db.church.update({ where: { id: 'church-a' }, data: { usesPreaching: true } })
  await call('editor', 'PUT', `/api/services/${first}/preaching`, { ...section, preacherId: 'person-a' })
  expect(answer(await call('editor', 'POST', '/api/preaching/swap', { first, second }))).toEqual(refused)
})

test('who directs reads only the name of who preaches that date, to know whom to hand over to', async () => {
  await flags(ana, { canDirect: true })
  const mine = await create('2026-11-13', { status: 'DRAFT', directorId: ana, preacher: { personId: eva, topic: 'La fe' } })
  await create('2026-11-20', { preacher: { personId: eva, topic: 'La gracia' } })
  const [own, other] = await listed()
  expect(own.preaching).toEqual({ topic: '', preacher: { id: eva, name: 'Eva' } })
  expect(other.preaching).toBeNull()
  // Nothing else of the section travels, on any route.
  expect((await call('combined', 'GET', `/api/services/${mine}/preaching`)).body).toMatchObject({ preacher: null, topic: '' })
})
