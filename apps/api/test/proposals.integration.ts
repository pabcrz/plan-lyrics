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
const secret = 'fixture-share-secret-fixture-share-secret'
const limiter = createLimiter({ limit: 10_000, windowMs: 60_000 })
const api = createApp(fixture.config, db, () => clock, { shareSecret: secret, publicLimiter: limiter })
const noSecret = createApp(fixture.config, db, () => clock, { publicLimiter: limiter })

beforeAll(() => seedFixtures(db))
const reset = async () => {
  await db.service.deleteMany()
  await db.song.deleteMany()
  await db.church.update({ where: { id: 'church-a' }, data: { songRepeatUnit: 'WEEKS', songRepeatAmount: 2, newSongLeadWeeks: 0 } })
}
beforeEach(reset)
afterAll(async () => {
  await reset()
  await db.church.update({ where: { id: 'church-a' }, data: { songRepeatUnit: null, songRepeatAmount: null, newSongLeadWeeks: 2 } })
  await db.$disconnect()
})

function call(subject: string | undefined, method: string, path: string, body?: unknown, app = api) {
  return app.request(path, {
    method,
    headers: { ...(subject ? { Authorization: `Bearer ${fixture.token(`fixture-${subject}`)}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}
const json = async <T = any>(response: Response) => (await response.json()) as T // eslint-disable-line @typescript-eslint/no-explicit-any
const at = (date: string) => new Date(`${date}T00:00:00Z`)
const service = (date: string, over: Record<string, unknown> = {}) =>
  db.service.create({ data: { churchId: 'church-a', directorId: 'person-a', title: 'Servicio ficticio', date: at(date), time: '19:30', ...over } })
const song = (title: string, repertoire = false) => db.song.create({ data: { title, author: 'Autora Uno', titleKey: nameKey(title), authorKey: nameKey('Autora Uno'), ...(repertoire && { churches: { create: { churchId: 'church-a' } } }) } })
const createLink = (serviceId: string, subject = 'editor') => call(subject, 'POST', '/api/proposal-links', { serviceId })
const direct = (path: string, version: number, ...songs: Array<{ id: string }>) => api.request(`/api/public${path.replace('/p/', '/proposals/')}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version, songs: songs.map(({ id }) => ({ songId: id })) }) })
const seen = (serviceId: string, subject = 'editor', sentAt = clock.toISOString()) => call(subject, 'POST', '/api/proposal-links/seen', { serviceId, sentAt })
const listed = async (serviceId: string) => (await json(await call('editor', 'GET', `/api/proposal-links?serviceId=${serviceId}`)))[0]
const waiting = async (subject: string) => (await json(await call(subject, 'GET', '/api/services?month=2026-11'))).map((item: { proposalWaiting?: boolean }) => item.proposalWaiting)

// A service on Sunday 22 Nov with a link, and two songs.
async function scene() {
  const target = await service('2026-11-22')
  const [one, two] = [await song('Canto uno', true), await song('Canto dos', true)]
  const created = await json<{ id: string; path: string }>(await createLink(target.id))
  return { target, one, two, link: created }
}

test('an editor creates a link for a service and the director opens it; members, other churches and bad services cannot', async () => {
  const target = await service('2026-11-22')
  expect((await createLink(target.id, 'member')).status).toBe(403)
  expect((await createLink(target.id, 'b-editor')).status).toBe(404)
  expect((await createLink('no-such-service')).status).toBe(404)
  expect((await createLink((await service('2026-11-29', { status: 'CANCELLED' })).id)).status).toBe(404)
  expect((await createLink((await service('2026-11-05')).id)).status).toBe(400)
  const published = await createLink((await service('2026-11-27', { status: 'PUBLISHED' })).id)
  expect([published.status, await json(published)]).toEqual([409, { error: 'Service published' }])
  expect((await call('editor', 'POST', '/api/proposal-links', { serviceId: target.id, churchId: 'church-b' })).status).toBe(400)
  expect((await call('editor', 'POST', '/api/proposal-links', { serviceId: target.id }, noSecret)).status).toBe(503)
  expect((await call(undefined, 'POST', '/api/proposal-links', { serviceId: target.id })).status).toBe(401)
  const created = await createLink(target.id)
  expect(created.status).toBe(201)
  expect(created.headers.get('Cache-Control')).toBe('no-store')
  const body = await json(created)
  expect(body).toEqual({ id: expect.any(String), serviceId: target.id, date: '2026-11-22', status: 'ACTIVE', path: expect.stringMatching(/^\/p\/[A-Za-z0-9_-]{12}$/), sentAt: null, unseen: false })
  expect((await api.request(`/api/public${body.path.replace('/p/', '/proposals/')}`)).status).toBe(200)
  expect((await db.proposalLink.findFirstOrThrow()).activeUntil).toEqual(at('2026-11-22'))
})

test('what the director sends is in the setlist of the editor, announced until it is seen and again after another send', async () => {
  const { target, one, two, link } = await scene()
  expect(await waiting('editor')).toEqual([undefined])
  expect((await direct(link.path, 0, two, one)).status).toBe(200)
  const setlist = await json(await call('editor', 'GET', `/api/services/${target.id}/setlist`))
  expect(setlist).toMatchObject({ version: 1, service: { status: 'DRAFT' }, entries: [{ song: { id: two.id } }, { song: { id: one.id } }] })
  expect(await listed(target.id)).toMatchObject({ id: link.id, status: 'ACTIVE', path: link.path, sentAt: clock.toISOString(), unseen: true })
  expect(await waiting('editor')).toEqual([true])
  expect((await json(await call('editor', 'GET', '/api/me/agenda')))[0]).toMatchObject({ proposalWaiting: true })
  // Members neither see the notice nor the draft setlist.
  expect((await waiting('member')).filter(Boolean)).toEqual([])
  expect((await seen(target.id, 'member')).status).toBe(403)
  expect((await seen(target.id, 'b-editor')).status).toBe(204)
  expect(await waiting('editor')).toEqual([true])
  // Seeing an earlier list does not hide the one that arrived since.
  expect((await seen(target.id, 'editor', '2026-11-12T17:00:00.000Z')).status).toBe(204)
  expect(await waiting('editor')).toEqual([true])
  expect((await seen(target.id)).status).toBe(204)
  expect([await waiting('editor'), (await listed(target.id)).unseen]).toEqual([[undefined], false])
  await db.proposalLink.updateMany({ data: { seenAt: new Date('2026-11-12T17:00:00Z') } })
  expect((await direct(link.path, 1, one)).status).toBe(200)
  expect(await waiting('editor')).toEqual([true])
})

test('a written song shows as pending everywhere an editor meets it, until they save its details', async () => {
  const { target, link } = await scene()
  await api.request(`/api/public${link.path.replace('/p/', '/proposals/')}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version: 0, songs: [{ title: 'Canto conocido' }] }) })
  const { id } = await db.song.findFirstOrThrow({ where: { pending: true } })
  const marks = async () => [
    (await json(await call('editor', 'GET', `/api/services/${target.id}/setlist`))).entries[0].song.pending,
    (await json(await call('editor', 'GET', '/api/songs?q=conocido')))[0].pending,
    (await json(await call('editor', 'GET', `/api/songs/${id}/lyrics`))).pending,
  ]
  expect(await marks()).toEqual([true, true, true])
  expect(await json(await call('b-editor', 'GET', '/api/songs?q=conocido'))).toEqual([])
  expect((await call('editor', 'PATCH', `/api/songs/${id}`, { title: 'Canto conocido', author: '' })).status).toBe(200)
  expect(await marks()).toEqual([undefined, undefined, undefined])
})

test('revoking stops the director from sending and keeps what was already sent', async () => {
  const { target, one, two, link } = await scene()
  await direct(link.path, 0, one)
  expect(await json(await call('editor', 'POST', `/api/proposal-links/${link.id}/revoke`))).toMatchObject({ id: link.id, status: 'REVOKED', path: null })
  expect((await direct(link.path, 1, two)).status).toBe(404)
  expect((await call('editor', 'POST', `/api/proposal-links/${link.id}/revoke`)).status).toBe(409)
  expect((await call('member', 'POST', `/api/proposal-links/${link.id}/revoke`)).status).toBe(403)
  expect((await call('b-editor', 'POST', `/api/proposal-links/${link.id}/revoke`)).status).toBe(404)
  expect((await db.setlistEntry.findMany({ where: { serviceId: target.id } })).map(entry => entry.songId)).toEqual([one.id])
})

test('after the service moves later the link stays active for editors and can still be revoked', async () => {
  const { target, link } = await scene()
  await db.service.update({ where: { id: target.id }, data: { date: at('2026-12-06') } })
  expect((await json(await call('editor', 'GET', `/api/proposal-links?serviceId=${target.id}`)))[0]).toMatchObject({ status: 'ACTIVE', date: '2026-12-06', path: link.path })
  expect(await json(await call('editor', 'POST', `/api/proposal-links/${link.id}/revoke`))).toMatchObject({ status: 'REVOKED' })
})
