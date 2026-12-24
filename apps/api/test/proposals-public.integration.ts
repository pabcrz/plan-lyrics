import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { createApp } from '../src/app.js'
import { connectDatabase } from '../src/database.ts'
import { nameKey } from '../src/people-rules.js'
import { createLimiter } from '../src/rate-limit.js'
import { hashToken, newNonce, tokenFor } from '../src/share-token.js'
import { seedFixtures } from './fixtures.ts'
import { sessionFixture } from './session-fixture.mjs'

const url = process.env.TEST_DATABASE_URL
if (!url || !/^postgresql:\/\/planlyrics_fixture@127\.0\.0\.1:\d+\/plan_lyrics_access_fixture$/.test(url)) throw new Error('Use pnpm test:db')
const db = connectDatabase(url)
const fixture = sessionFixture()
// Thursday 12 Nov 2026, 12:00 in Mexico City.
const clock = new Date('2026-11-12T18:00:00Z')
const secret = 'fixture-share-secret-fixture-share-secret'
const api = createApp(fixture.config, db, () => clock, { shareSecret: secret, publicLimiter: createLimiter({ limit: 10_000, windowMs: 60_000 }) })

beforeAll(() => seedFixtures(db))
const reset = async () => {
  await db.service.deleteMany()
  await db.song.deleteMany()
  await db.church.update({ where: { id: 'church-a' }, data: { songRepeatUnit: 'WEEKS', songRepeatAmount: 2, newSongLeadWeeks: 2 } })
}
beforeEach(reset)
afterAll(async () => {
  await reset()
  await db.church.update({ where: { id: 'church-a' }, data: { songRepeatUnit: null, songRepeatAmount: null } })
  await db.$disconnect()
})

const at = (date: string) => new Date(`${date}T00:00:00Z`)
const service = (date: string, over: Record<string, unknown> = {}) =>
  db.service.create({ data: { churchId: 'church-a', directorId: 'person-a', title: 'Servicio ficticio', date: at(date), time: '19:30', ...over } })
const song = (title: string, over: Record<string, unknown> = {}) => db.song.create({ data: { title, author: 'Autora Uno', titleKey: nameKey(title), authorKey: nameKey('Autora Uno'), churches: { create: { churchId: 'church-a' } }, ...over } })
// A link the way the editor's route will create it: the database keeps the nonce and the hash, the director gets the token.
async function link(serviceId: string, over: Record<string, unknown> = {}) {
  const nonce = newNonce()
  const token = tokenFor(secret, nonce)
  const row = await db.proposalLink.create({ data: { churchId: 'church-a', serviceId, nonce, tokenHash: hashToken(token), activeUntil: at('2026-11-22'), ...over } })
  return { token, row }
}
const get = (token: string) => api.request(`/api/public/proposals/${token}`)
const send = (token: string, body: unknown) => api.request(`/api/public/proposals/${token}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const json = async <T = any>(response: Response) => (await response.json()) as T // eslint-disable-line @typescript-eslint/no-explicit-any

// Sunday 22 Nov is the service; Sunday 15 Nov already used `used`.
async function scene() {
  const target = await service('2026-11-22')
  const earlier = await service('2026-11-15')
  // The church's repertoire is what the director sees; `outside` is in the shared library but not in this church's repertoire.
  const [free, used, fresh, hidden, outside] = [await song('Canto libre'), await song('Canto usado'), await song('Canto estrenado', { churches: { create: { churchId: 'church-a', isNew: true } } }), await song('Canto oculto', { churches: { create: { churchId: 'church-a', hidden: true } } }), await song('Canto ajeno', { churches: undefined })]
  await db.setlistEntry.create({ data: { serviceId: earlier.id, position: 0, songId: used.id } })
  // «New» is a mark of the church, not of the song.
  return { target, free, used, fresh, hidden, outside, ...(await link(target.id)) }
}

test('the director sees the service and every visible song with its state for that date', async () => {
  const { token, free, used, fresh, hidden, outside } = await scene()
  const response = await get(token)
  expect(response.status).toBe(200)
  const view = await json(response)
  expect(view).toEqual({
    church: 'Fixture Church A', service: { title: 'Servicio ficticio', date: '2026-11-22', slot: 'SINGLE' }, state: 'OPEN', sent: [],
    songs: [
      { id: fresh.id, title: 'Canto estrenado', author: 'Autora Uno', status: 'TOO_SOON', availableFrom: '2026-11-26' },
      { id: free.id, title: 'Canto libre', author: 'Autora Uno', status: 'AVAILABLE' },
      { id: used.id, title: 'Canto usado', author: 'Autora Uno', status: 'BLOCKED', lastUsed: '2026-11-15', freeFrom: '2026-11-29' },
    ],
  })
  expect(JSON.stringify(view)).not.toContain(hidden.id)
  expect(JSON.stringify(view)).not.toContain(outside.id)
  expect(JSON.stringify(view)).not.toContain('church-a')
})

test('a new song is available when the service leaves enough weeks of notice, and the rule can be turned off', async () => {
  const { token, fresh } = await scene()
  await db.church.update({ where: { id: 'church-a' }, data: { newSongLeadWeeks: 1 } })
  expect((await json(await get(token))).songs.find((item: { id: string }) => item.id === fresh.id)).toMatchObject({ status: 'AVAILABLE' })
  await db.church.update({ where: { id: 'church-a' }, data: { newSongLeadWeeks: 0 } })
  expect((await json(await get(token))).songs.find((item: { id: string }) => item.id === fresh.id)).toMatchObject({ status: 'AVAILABLE' })
})

test('sending saves the proposal in order, and each send replaces the one before', async () => {
  const { token, free, fresh } = await scene()
  await db.church.update({ where: { id: 'church-a' }, data: { newSongLeadWeeks: 0 } })
  const first = await send(token, { songIds: [fresh.id, free.id] })
  expect(first.status).toBe(200)
  expect(await json(first)).toMatchObject({ state: 'SENT', sent: [fresh.id, free.id] })
  expect(await json(await get(token))).toMatchObject({ state: 'SENT', sent: [fresh.id, free.id] })
  expect(await json(await send(token, { songIds: [free.id] }))).toMatchObject({ state: 'SENT', sent: [free.id] })
  const row = await db.proposalLink.findFirstOrThrow()
  expect(row).toMatchObject({ songIds: [free.id], submissions: 2, acceptedAt: null })
  expect(row.proposedAt).toEqual(clock)
  expect(await db.setlistEntry.count({ where: { serviceId: row.serviceId } })).toBe(0)
})

test('a proposal with a blocked, too-soon, hidden or unknown song is refused whole and saves nothing', async () => {
  const { token, free, used, fresh, hidden, outside } = await scene()
  const refused = await send(token, { songIds: [free.id, used.id, fresh.id] })
  expect(refused.status).toBe(409)
  expect(await json(refused)).toEqual({ error: 'Song rules', blocked: [{ songId: used.id, reason: 'REPEAT', date: '2026-11-15' }, { songId: fresh.id, reason: 'TOO_SOON', date: '2026-11-26' }] })
  for (const bad of [hidden.id, outside.id, 'no-such-song']) expect((await send(token, { songIds: [free.id, bad] })).status).toBe(409)
  expect(await db.proposalLink.findFirstOrThrow()).toMatchObject({ songIds: [], submissions: 0, proposedAt: null })
})

test('a malformed body is a 400 and a repeated song is rejected', async () => {
  const { token, free } = await scene()
  expect((await send(token, { songIds: [] })).status).toBe(400)
  expect((await send(token, { songIds: [free.id, free.id] })).status).toBe(400)
  expect((await send(token, { songIds: [free.id], churchId: 'church-b' })).status).toBe(400)
  expect((await send(token, 'nope')).status).toBe(400)
})

test('an unknown, revoked, expired or cancelled-service token answers the same 404', async () => {
  const { target, token } = await scene()
  const revoked = await link(target.id, { revokedAt: clock })
  const expired = await link((await service('2026-11-11')).id)
  const cancelled = await service('2026-11-29', { status: 'CANCELLED' })
  const gone = await link(cancelled.id)
  const answers = await Promise.all([get('abcdefghijkl'), get('not-a-token'), get(revoked.token), get(expired.token), get(gone.token)])
  for (const answer of answers) expect([answer.status, await answer.clone().text()]).toEqual([404, JSON.stringify({ error: 'Not found' })])
  expect((await send(revoked.token, { songIds: ['x'] })).status).toBe(404)
  expect((await get(token)).status).toBe(200)
  // The day of the service is still valid.
  expect((await get((await link((await service('2026-11-12')).id)).token)).status).toBe(200)
})

test('an accepted proposal is read-only', async () => {
  const { token, free } = await scene()
  await db.proposalLink.updateMany({ data: { songIds: [free.id], proposedAt: clock, acceptedAt: clock } })
  expect(await json(await get(token))).toMatchObject({ state: 'ACCEPTED', sent: [free.id] })
  const refused = await send(token, { songIds: [free.id] })
  expect([refused.status, await json(refused)]).toEqual([409, { error: 'Proposal closed' }])
})

test('a link takes at most 20 sends', async () => {
  const { token, free } = await scene()
  for (let sent = 0; sent < 20; sent++) expect((await send(token, { songIds: [free.id] })).status).toBe(200)
  expect((await send(token, { songIds: [free.id] })).status).toBe(429)
  expect((await db.proposalLink.findFirstOrThrow()).submissions).toBe(20)
})

test('every answer is private and the draft never reaches the other public routes', async () => {
  const { token, free } = await scene()
  await send(token, { songIds: [free.id] })
  for (const answer of [await get(token), await get('abcdefghijkl'), await send(token, { songIds: [] })]) {
    expect(answer.headers.get('Cache-Control')).toBe('no-store')
    expect(answer.headers.get('X-Robots-Tag')).toBe('noindex, nofollow, noarchive')
    expect(answer.headers.get('Referrer-Policy')).toBe('no-referrer')
  }
  for (const path of [`/api/public/links/${token}`, '/api/public/songs', '/api/public/songbook']) {
    const body = await (await api.request(path)).text()
    expect(body).not.toContain('proposal')
    expect(body).not.toContain(token)
  }
})

test('a body over the size limit is refused before it is read, whatever the token', async () => {
  const { token } = await scene()
  const huge = JSON.stringify({ songIds: ['x'.repeat(20_000)] })
  for (const path of [token, 'abcdefghijkl']) {
    const refused = await api.request(`/api/public/proposals/${path}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: huge })
    expect(refused.status).toBe(413)
    expect(refused.headers.get('Cache-Control')).toBe('no-store')
  }
})

test('the link follows the service when its date changes: it lasts until the new day', async () => {
  const { target, token } = await scene()
  await db.service.update({ where: { id: target.id }, data: { date: at('2026-12-06') } })
  expect((await get(token)).status).toBe(200)
  expect((await json(await get(token))).service.date).toBe('2026-12-06')
  await db.service.update({ where: { id: target.id }, data: { date: at('2026-11-11') } })
  expect((await get(token)).status).toBe(404)
})
