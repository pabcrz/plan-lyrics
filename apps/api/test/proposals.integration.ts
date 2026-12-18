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
const direct = (path: string, songIds: string[]) => api.request(`/api/public${path.replace('/p/', '/proposals/')}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ songIds }) })
// The editor confirms the version of the proposal they reviewed: the moment the director sent it.
const accept = async (id: string, songIds: string[], subject = 'editor', sentAt?: string) => {
  const row = await db.proposalLink.findUnique({ where: { id }, select: { proposedAt: true } })
  return call(subject, 'POST', `/api/proposal-links/${id}/accept`, { songIds, sentAt: sentAt ?? (row?.proposedAt ?? clock).toISOString() })
}
const setlistOf = async (serviceId: string) => (await db.setlistEntry.findMany({ where: { serviceId }, orderBy: { position: 'asc' }, select: { songId: true, position: true } }))

// A service on Sunday 22 Nov with a link, and three songs. The director only sees the church's repertoire: `three` is not in it.
async function scene() {
  const target = await service('2026-11-22')
  const [one, two, three] = [await song('Canto uno', true), await song('Canto dos', true), await song('Canto tres')]
  const created = await json<{ id: string; path: string }>(await createLink(target.id))
  return { target, one, two, three, link: created }
}

test('an editor creates a link for a service and the director opens it; members, other churches and bad services cannot', async () => {
  const target = await service('2026-11-22')
  expect((await createLink(target.id, 'member')).status).toBe(403)
  expect((await createLink(target.id, 'b-editor')).status).toBe(404)
  expect((await createLink('no-such-service')).status).toBe(404)
  expect((await createLink((await service('2026-11-29', { status: 'CANCELLED' })).id)).status).toBe(404)
  expect((await createLink((await service('2026-11-05')).id)).status).toBe(400)
  expect((await call('editor', 'POST', '/api/proposal-links', { serviceId: target.id, churchId: 'church-b' })).status).toBe(400)
  expect((await call('editor', 'POST', '/api/proposal-links', { serviceId: target.id }, noSecret)).status).toBe(503)
  expect((await call(undefined, 'POST', '/api/proposal-links', { serviceId: target.id })).status).toBe(401)
  const created = await createLink(target.id)
  expect(created.status).toBe(201)
  expect(created.headers.get('Cache-Control')).toBe('no-store')
  const body = await json(created)
  expect(body).toEqual({ id: expect.any(String), serviceId: target.id, date: '2026-11-22', status: 'ACTIVE', path: expect.stringMatching(/^\/p\/[A-Za-z0-9_-]{12}$/), proposal: null })
  expect((await api.request(`/api/public${body.path.replace('/p/', '/proposals/')}`)).status).toBe(200)
  expect((await db.proposalLink.findFirstOrThrow()).activeUntil).toEqual(at('2026-11-22'))
})

test('the editor sees what the director sent, in order, and how many of those songs no longer exist', async () => {
  const { target, one, two, link } = await scene()
  expect((await json(await call('editor', 'GET', `/api/proposal-links?serviceId=${target.id}`)))[0]).toMatchObject({ id: link.id, status: 'ACTIVE', path: link.path, proposal: null })
  expect((await direct(link.path, [two.id, one.id])).status).toBe(200)
  const listed = await json(await call('editor', 'GET', `/api/proposal-links?serviceId=${target.id}`))
  expect(listed[0].proposal).toEqual({ state: 'SENT', sentAt: clock.toISOString(), missing: 0, songs: [two, one].map(item => ({ id: item.id, title: item.title, author: 'Autora Uno' })) })
  await db.song.delete({ where: { id: one.id } })
  expect((await json(await call('editor', 'GET', `/api/proposal-links?serviceId=${target.id}`)))[0].proposal).toMatchObject({ missing: 1, songs: [{ id: two.id }] })
  expect((await call('member', 'GET', `/api/proposal-links?serviceId=${target.id}`)).status).toBe(403)
  expect((await call('b-editor', 'GET', `/api/proposal-links?serviceId=${target.id}`)).status).toBe(200)
  expect(await json(await call('b-editor', 'GET', `/api/proposal-links?serviceId=${target.id}`))).toEqual([])
})

test('accepting links every accepted song to the church, and only that church', async () => {
  const { one, two, three, link } = await scene()
  await direct(link.path, [one.id, two.id])
  expect((await accept(link.id, [three.id, one.id])).status).toBe(200)
  expect((await db.churchSong.findMany({ where: { churchId: 'church-a' }, select: { songId: true } })).map(row => row.songId).sort()).toEqual([one.id, two.id, three.id].sort())
  expect(await db.churchSong.count({ where: { churchId: 'church-b' } })).toBe(0)
})

test('accepting copies the final list to the end of the setlist in order and moves the version', async () => {
  const { target, one, two, three, link } = await scene()
  const existing = await song('Canto existente')
  await db.setlistEntry.create({ data: { serviceId: target.id, position: 0, songId: existing.id } })
  await direct(link.path, [one.id, two.id])
  const accepted = await accept(link.id, [three.id, one.id])
  expect(accepted.status).toBe(200)
  const setlist = await json(accepted)
  expect(setlist.entries.map((entry: { song: { id: string } }) => entry.song.id)).toEqual([existing.id, three.id, one.id])
  expect(setlist.version).toBe(1)
  expect(await setlistOf(target.id)).toEqual([existing.id, three.id, one.id].map((songId, position) => ({ songId, position })))
  expect(await db.proposalLink.findFirstOrThrow()).toMatchObject({ acceptedAt: clock, revokedAt: clock })
  expect((await json(await call('editor', 'GET', `/api/proposal-links?serviceId=${target.id}`)))[0]).toMatchObject({ status: 'REVOKED', path: null })
  expect((await json(await call('editor', 'GET', `/api/proposal-links?serviceId=${target.id}`)))[0].proposal).toMatchObject({ state: 'ACCEPTED' })
})

test('songs already in the setlist are not added twice and an empty list only closes the proposal', async () => {
  const { target, one, link } = await scene()
  await db.setlistEntry.create({ data: { serviceId: target.id, position: 0, songId: one.id } })
  await direct(link.path, [one.id])
  expect((await json(await accept(link.id, [one.id]))).entries).toHaveLength(1)
  expect(await db.setlistEntry.count({ where: { serviceId: target.id } })).toBe(1)
  const other = await json<{ id: string; path: string }>(await createLink(target.id))
  await direct(other.path, [one.id])
  expect((await accept(other.id, [])).status).toBe(200)
})

test('two editors accepting at the same time leave one set of entries and one 409', async () => {
  const { target, one, two, link } = await scene()
  await direct(link.path, [one.id, two.id])
  const answers = await Promise.all([accept(link.id, [one.id, two.id]), accept(link.id, [one.id, two.id])])
  expect(answers.map(answer => answer.status).sort()).toEqual([200, 409])
  expect(await json(answers.find(answer => answer.status === 409)!)).toEqual({ error: 'Proposal closed' })
  expect(await setlistOf(target.id)).toHaveLength(2)
  expect((await db.service.findUniqueOrThrow({ where: { id: target.id } })).setlistVersion).toBe(1)
})

test('if another service uses a song between the send and the accept, the accept is refused with the blocked songs and nothing changes', async () => {
  const { target, one, two, link } = await scene()
  await direct(link.path, [one.id, two.id])
  const near = await service('2026-11-15')
  await db.setlistEntry.create({ data: { serviceId: near.id, position: 0, songId: two.id } })
  const refused = await accept(link.id, [one.id, two.id])
  expect(refused.status).toBe(409)
  expect(await json(refused)).toEqual({ error: 'Song rules', blocked: [{ songId: two.id, date: '2026-11-15' }] })
  expect(await setlistOf(target.id)).toEqual([])
  expect(await db.proposalLink.findFirstOrThrow()).toMatchObject({ acceptedAt: null })
  // The editor drops the blocked song and accepts again.
  expect((await accept(link.id, [one.id])).status).toBe(200)
})

test('a song that left the library cannot be accepted, and an accept with no proposal sent is refused', async () => {
  const { target, one, two, link } = await scene()
  expect((await accept(link.id, [one.id])).status).toBe(409)
  await direct(link.path, [one.id, two.id])
  const gone = one.id
  await db.song.delete({ where: { id: gone } })
  expect((await accept(link.id, [gone, two.id])).status).toBe(400)
  expect(await setlistOf(target.id)).toEqual([])
  expect((await accept(link.id, [two.id, two.id])).status).toBe(400)
  expect((await accept('no-such-link', [two.id])).status).toBe(404)
})

test('accepting respects the setlist limit and who may edit', async () => {
  const { target, one, link } = await scene()
  await direct(link.path, [one.id])
  expect((await accept(link.id, [one.id], 'member')).status).toBe(403)
  expect((await accept(link.id, [one.id], 'b-editor')).status).toBe(404)
  await db.setlistEntry.createMany({ data: Array.from({ length: 100 }, (_, position) => ({ serviceId: target.id, position, moment: `Momento ${position}` })) })
  const full = await accept(link.id, [one.id])
  expect([full.status, await json(full)]).toEqual([409, { error: 'Setlist full' }])
  expect(await db.proposalLink.findFirstOrThrow()).toMatchObject({ acceptedAt: null })
})

test('revoking stops the director from sending but an editor can still accept what was already sent', async () => {
  const { target, one, two, link } = await scene()
  await direct(link.path, [one.id])
  const revoked = await call('editor', 'POST', `/api/proposal-links/${link.id}/revoke`)
  expect(await json(revoked)).toMatchObject({ id: link.id, status: 'REVOKED', path: null })
  expect((await direct(link.path, [two.id])).status).toBe(404)
  expect((await call('editor', 'POST', `/api/proposal-links/${link.id}/revoke`)).status).toBe(409)
  expect((await call('member', 'POST', `/api/proposal-links/${link.id}/revoke`)).status).toBe(403)
  expect((await call('b-editor', 'POST', `/api/proposal-links/${link.id}/revoke`)).status).toBe(404)
  expect((await accept(link.id, [one.id])).status).toBe(200)
  expect(await setlistOf(target.id)).toHaveLength(1)
})

test('a draft never reaches the real setlist or the setlist the congregation sees until it is accepted', async () => {
  const { target, one, link } = await scene()
  await direct(link.path, [one.id])
  expect(await json(await call('editor', 'GET', `/api/services/${target.id}/setlist`))).toMatchObject({ entries: [] })
  expect(await db.setlistEntry.count()).toBe(0)
})

test('an accept of a proposal the director has replaced since is refused and changes nothing', async () => {
  const { target, one, two, link } = await scene()
  await direct(link.path, [one.id])
  const reviewed = (await db.proposalLink.findFirstOrThrow()).proposedAt!.toISOString()
  await db.proposalLink.updateMany({ data: { songIds: [two.id], proposedAt: new Date('2026-11-12T19:00:00Z') } })
  const refused = await accept(link.id, [one.id], 'editor', reviewed)
  expect([refused.status, await json(refused)]).toEqual([409, { error: 'Proposal changed' }])
  expect(await setlistOf(target.id)).toEqual([])
  expect((await db.proposalLink.findFirstOrThrow()).acceptedAt).toBeNull()
  expect((await call('editor', 'POST', `/api/proposal-links/${link.id}/accept`, { songIds: [one.id] })).status).toBe(400)
})

test('after the service moves later the link stays active for editors and can still be revoked', async () => {
  const { target, link } = await scene()
  await db.service.update({ where: { id: target.id }, data: { date: at('2026-12-06') } })
  expect((await json(await call('editor', 'GET', `/api/proposal-links?serviceId=${target.id}`)))[0]).toMatchObject({ status: 'ACTIVE', date: '2026-12-06', path: link.path })
  expect(await json(await call('editor', 'POST', `/api/proposal-links/${link.id}/revoke`))).toMatchObject({ status: 'REVOKED' })
})
