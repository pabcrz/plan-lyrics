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
  await db.songLyrics.deleteMany()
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
const items = (...songs: Array<{ id: string } | string>) => songs.map(item => typeof item === 'string' ? { title: item } : { songId: item.id })
const get = (token: string) => api.request(`/api/public/proposals/${token}`)
const send = (token: string, body: unknown) => api.request(`/api/public/proposals/${token}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const json = async <T = any>(response: Response) => (await response.json()) as T // eslint-disable-line @typescript-eslint/no-explicit-any

// Sunday 22 Nov is the service; Sunday 15 Nov already used `used`.
async function scene() {
  const target = await service('2026-11-22')
  const earlier = await service('2026-11-15')
  // `outside` is in General but not in this church's repertoire: it is offered too, marked as such.
  const [free, used, fresh, hidden, outside] = [await song('Canto libre'), await song('Canto usado'), await song('Canto estrenado', { churches: { create: { churchId: 'church-a', isNew: true } } }), await song('Canto oculto', { churches: { create: { churchId: 'church-a', hidden: true } } }), await song('Canto ajeno', { churches: undefined })]
  await db.setlistEntry.create({ data: { serviceId: earlier.id, position: 0, songId: used.id } })
  // «New» is a mark of the church, not of the song.
  return { target, free, used, fresh, hidden, outside, ...(await link(target.id)) }
}

const setlistOf = async (serviceId: string) => (await db.setlistEntry.findMany({ where: { serviceId }, orderBy: { position: 'asc' }, select: { id: true, position: true, moment: true, momentId: true, key: true, song: { select: { title: true, pending: true } } } }))
const titles = async (serviceId: string) => (await setlistOf(serviceId)).map(entry => entry.song?.title ?? entry.moment)

test('the director sees the setlist of the draft and every visible song, of the church or of General, with its state for that date', async () => {
  const { target, token, free, used, fresh, hidden, outside } = await scene()
  await db.setlistEntry.createMany({ data: [{ serviceId: target.id, position: 0, moment: 'Ofrenda' }, { serviceId: target.id, position: 1, songId: hidden.id }] })
  const response = await get(token)
  expect(response.status).toBe(200)
  const view = await json(response)
  expect(view).toEqual({
    church: 'Fixture Church A', service: { title: 'Servicio ficticio', date: '2026-11-22', slot: 'SINGLE' }, state: 'OPEN', version: 0,
    list: [{ id: hidden.id, title: 'Canto oculto', author: 'Autora Uno' }],
    songs: [
      { id: outside.id, title: 'Canto ajeno', author: 'Autora Uno', inChurch: false, status: 'AVAILABLE' },
      { id: fresh.id, title: 'Canto estrenado', author: 'Autora Uno', inChurch: true, status: 'TOO_SOON', availableFrom: '2026-11-26' },
      { id: free.id, title: 'Canto libre', author: 'Autora Uno', inChurch: true, status: 'AVAILABLE' },
      { id: used.id, title: 'Canto usado', author: 'Autora Uno', inChurch: true, status: 'BLOCKED', lastUsed: '2026-11-15', freeFrom: '2026-11-29' },
    ],
  })
  expect(JSON.stringify(view)).not.toContain('church-a')
})

test('a new song is available when the service leaves enough weeks of notice, and the rule can be turned off', async () => {
  const { token, fresh } = await scene()
  await db.church.update({ where: { id: 'church-a' }, data: { newSongLeadWeeks: 1 } })
  expect((await json(await get(token))).songs.find((item: { id: string }) => item.id === fresh.id)).toMatchObject({ status: 'AVAILABLE' })
  await db.church.update({ where: { id: 'church-a' }, data: { newSongLeadWeeks: 0 } })
  expect((await json(await get(token))).songs.find((item: { id: string }) => item.id === fresh.id)).toMatchObject({ status: 'AVAILABLE' })
})

test('a send goes straight to the draft, and the next one edits that same setlist keeping keys and moments', async () => {
  const { target, token, free, outside } = await scene()
  const first = await send(token, { version: 0, songs: items(outside, free) })
  expect(first.status).toBe(200)
  expect(await json(first)).toMatchObject({ state: 'SENT', version: 1, list: [{ id: outside.id }, { id: free.id }] })
  expect(await titles(target.id)).toEqual(['Canto ajeno', 'Canto libre'])
  // A song of General that is used joins the repertoire of the church.
  expect(await db.churchSong.count({ where: { churchId: 'church-a', songId: outside.id } })).toBe(1)
  // The editor sets a key and puts a moment with a song.
  await db.setlistEntry.updateMany({ where: { serviceId: target.id, songId: free.id }, data: { key: 'G' } })
  const offering = await db.setlistEntry.create({ data: { serviceId: target.id, position: 2, moment: 'Ofrenda' } })
  const inside = await song('Canto de ofrenda')
  await db.setlistEntry.create({ data: { serviceId: target.id, position: 3, songId: inside.id, momentId: offering.id } })
  await db.service.update({ where: { id: target.id }, data: { setlistVersion: 5 } })
  const again = await get(token)
  expect((await json(again)).list.map((item: { title: string }) => item.title)).toEqual(['Canto ajeno', 'Canto libre', 'Canto de ofrenda'])
  expect((await send(token, { version: 5, songs: items(free, inside) })).status).toBe(200)
  const after = await setlistOf(target.id)
  expect(after.map(entry => [entry.position, entry.song?.title ?? entry.moment, entry.key, entry.momentId])).toEqual([[0, 'Canto libre', 'G', null], [1, 'Ofrenda', null, null], [2, 'Canto de ofrenda', null, offering.id]])
  expect(await db.proposalLink.findFirstOrThrow()).toMatchObject({ submissions: 2, proposedAt: clock })
})

test('a send over a setlist that changed since it was read is refused, and of two at once only one enters', async () => {
  const { target, token, free, outside } = await scene()
  await db.service.update({ where: { id: target.id }, data: { setlistVersion: 3 } })
  const stale = await send(token, { version: 2, songs: items(free) })
  expect([stale.status, await json(stale)]).toEqual([409, { error: 'Setlist changed' }])
  expect(await titles(target.id)).toEqual([])
  const both = await Promise.all([send(token, { version: 3, songs: items(free) }), send(token, { version: 3, songs: items(outside, 'Canto escrito') })])
  expect(both.map(answer => answer.status).sort()).toEqual([200, 409])
  expect([['Canto libre'], ['Canto ajeno', 'Canto escrito']]).toContainEqual(await titles(target.id))
  expect((await db.proposalLink.findFirstOrThrow()).submissions).toBe(1)
})

test('a title that is not in the library becomes a pending song of that church only, reused while it exists and gone when nobody needs it', async () => {
  const { target, token, free } = await scene()
  const view = await json(await send(token, { version: 0, songs: items(free, '  Canto   conocido ') }))
  expect(view.list[1]).toEqual({ id: expect.any(String), title: 'Canto conocido', author: '', pending: true })
  const written = await db.song.findUniqueOrThrow({ where: { id: view.list[1].id }, include: { churches: true } })
  expect(written).toMatchObject({ churchId: 'church-a', pending: true, churches: [{ churchId: 'church-a' }] })
  // Typing it again is the same song.
  expect((await send(token, { version: 1, songs: items('canto conocido', free) })).status).toBe(200)
  expect(await db.song.count({ where: { pending: true } })).toBe(1)
  expect(await titles(target.id)).toEqual(['Canto conocido', 'Canto libre'])
  // It never shows in the public lists.
  for (const path of ['/api/public/songs', '/api/public/songbook']) expect(await (await api.request(path)).text()).not.toContain('Canto conocido')
  expect((await send(token, { version: 2, songs: items(free) })).status).toBe(200)
  expect(await db.song.count({ where: { pending: true } })).toBe(0)
})

test('an unregistered song sung nearby answers to the repetition rule, and one somebody worked on is never deleted', async () => {
  const { target, token, free } = await scene()
  await send(token, { version: 0, songs: items(free, 'Canto conocido') })
  const written = await db.song.findFirstOrThrow({ where: { pending: true } })
  const next = await service('2026-11-29')
  const other = await link(next.id)
  const refused = await send(other.token, { version: 0, songs: items('Canto conocido') })
  expect([refused.status, await json(refused)]).toEqual([409, { error: 'Song rules', blocked: [{ songId: written.id, title: 'Canto conocido', reason: 'REPEAT', date: '2026-11-22' }] }])
  await db.songLyrics.create({ data: { songId: written.id } })
  expect((await send(token, { version: 1, songs: items(free) })).status).toBe(200)
  expect(await titles(target.id)).toEqual(['Canto libre'])
  expect(await db.song.count({ where: { id: written.id } })).toBe(1)
})

test('a blocked, too-soon, hidden or unknown song refuses the whole send and saves nothing, but what an editor already put stays', async () => {
  const { target, token, free, used, fresh, hidden } = await scene()
  const refused = await send(token, { version: 0, songs: items(free, used, fresh, 'Canto escrito') })
  expect(refused.status).toBe(409)
  expect(await json(refused)).toEqual({ error: 'Song rules', blocked: [{ songId: used.id, reason: 'REPEAT', date: '2026-11-15' }, { songId: fresh.id, reason: 'TOO_SOON', date: '2026-11-26' }] })
  for (const bad of [hidden, { id: 'no-such-song' }]) expect((await send(token, { version: 0, songs: items(free, bad) })).status).toBe(409)
  expect(await db.proposalLink.findFirstOrThrow()).toMatchObject({ submissions: 0, proposedAt: null })
  expect([await titles(target.id), await db.song.count({ where: { pending: true } })]).toEqual([[], 0])
  await db.setlistEntry.create({ data: { serviceId: target.id, position: 0, songId: hidden.id } })
  expect((await send(token, { version: 0, songs: items(hidden, free) })).status).toBe(200)
  expect(await titles(target.id)).toEqual(['Canto oculto', 'Canto libre'])
})

test('writing the title of a song the library already has is that song, with its rules', async () => {
  const { target, token, free, used, fresh, hidden, outside } = await scene()
  const refused = await send(token, { version: 0, songs: items('canto USADO', 'Canto estrenado', 'Canto oculto') })
  expect([refused.status, await json(refused)]).toEqual([409, { error: 'Song rules', blocked: [
    { songId: used.id, title: 'canto USADO', reason: 'REPEAT', date: '2026-11-15' },
    { songId: fresh.id, title: 'Canto estrenado', reason: 'TOO_SOON', date: '2026-11-26' },
    { songId: hidden.id, title: 'Canto oculto', reason: 'UNKNOWN' },
  ] }])
  expect(await json(await send(token, { version: 0, songs: items('canto libre', 'Canto ajeno') }))).toMatchObject({ list: [{ id: free.id }, { id: outside.id }] })
  expect([await titles(target.id), await db.song.count({ where: { pending: true } })]).toEqual([['Canto libre', 'Canto ajeno'], 0])
})

test('writing the title of a hidden song the church owns but took out of its repertoire says which one it is', async () => {
  const { token } = await scene()
  const own = await db.song.create({ data: { churchId: 'church-a', title: 'Canto guardado', author: '', titleKey: 'canto guardado', authorKey: '', visibleToCongregation: false } })
  const refused = await send(token, { version: 0, songs: items('Canto guardado') })
  expect([refused.status, await json(refused)]).toEqual([409, { error: 'Song rules', blocked: [{ songId: own.id, title: 'Canto guardado', reason: 'UNKNOWN' }] }])
})

test('what General leaves out of its public list is offered only to the church that shows it', async () => {
  const { token } = await scene()
  await song('General sin mostrar', { visibleToCongregation: false, churches: undefined })
  const shown = await song('General que la iglesia muestra', { visibleToCongregation: false })
  const offered = (await json(await get(token))).songs.map((item: { id: string; title: string }) => [item.id, item.title])
  expect(offered).toContainEqual([shown.id, 'General que la iglesia muestra'])
  expect(offered.map((item: string[]) => item[1])).not.toContain('General sin mostrar')
  expect(offered.map((item: string[]) => item[1])).not.toContain('Canto oculto')
})

test('a written song keeps answering to the repetition rule after an editor registers it', async () => {
  const { token } = await scene()
  await send(token, { version: 0, songs: items('Canto conocido') })
  await db.song.updateMany({ where: { pending: true }, data: { pending: false } })
  const other = await link((await service('2026-11-29')).id)
  expect((await send(other.token, { version: 0, songs: items('Canto conocido') })).status).toBe(409)
})

test('the same title written from two services at once creates one song', async () => {
  const { token } = await scene()
  const other = await link((await service('2026-12-27')).id)
  const both = await Promise.all([token, other.token].map(each => send(each, { version: 0, songs: items('Canto conocido') })))
  expect(await db.song.count({ where: { pending: true } })).toBe(1)
  for (const [index, answer] of both.entries()) if (answer.status !== 200) {
    expect(await json(answer)).toEqual({ error: 'Setlist changed' })
    expect((await send([token, other.token][index]!, { version: 0, songs: items('Canto conocido') })).status).toBe(200)
  }
  expect(await db.song.count({ where: { pending: true } })).toBe(1)
})

test('removing a written song keeps it when someone saved their key or note', async () => {
  const { token, free } = await scene()
  const view = await json(await send(token, { version: 0, songs: items(free, 'Canto conocido') }))
  await db.songPreference.create({ data: { userId: 'member', songId: view.list[1].id, key: 'D' } })
  expect((await send(token, { version: 1, songs: items(free) })).status).toBe(200)
  expect(await db.songPreference.count()).toBe(1)
})

test('a full setlist refuses the send and leaves no written song behind', async () => {
  const { target, token } = await scene()
  await db.setlistEntry.createMany({ data: Array.from({ length: 100 }, (_, position) => ({ serviceId: target.id, position, moment: `Momento ${position}` })) })
  const full = await send(token, { version: 0, songs: items('Canto escrito') })
  expect([full.status, await json(full)]).toEqual([409, { error: 'Setlist full' }])
  expect(await db.song.count({ where: { pending: true } })).toBe(0)
  expect((await db.proposalLink.findFirstOrThrow()).submissions).toBe(0)
})

test('a malformed body is a 400 and a repeated song is rejected', async () => {
  const { token, free } = await scene()
  for (const bad of [{ version: 0, songs: [] }, { version: 0, songs: items(free, free) }, { version: 0, songs: items(free), churchId: 'church-b' }, { songIds: [free.id] }, 'nope']) expect((await send(token, bad)).status).toBe(400)
})

test('an unknown, revoked, expired or cancelled-service token answers the same 404', async () => {
  const { target, token } = await scene()
  const revoked = await link(target.id, { revokedAt: clock })
  const expired = await link((await service('2026-11-11')).id)
  const cancelled = await service('2026-11-29', { status: 'CANCELLED' })
  const gone = await link(cancelled.id)
  const answers = await Promise.all([get('abcdefghijkl'), get('not-a-token'), get(revoked.token), get(expired.token), get(gone.token)])
  for (const answer of answers) expect([answer.status, await answer.clone().text()]).toEqual([404, JSON.stringify({ error: 'Not found' })])
  expect((await send(revoked.token, { version: 0, songs: [{ songId: 'x' }] })).status).toBe(404)
  expect((await get(token)).status).toBe(200)
  // The day of the service is still valid.
  expect((await get((await link((await service('2026-11-12')).id)).token)).status).toBe(200)
})

test('once the service is published the link only shows its setlist', async () => {
  const { target, token, free, outside } = await scene()
  await send(token, { version: 0, songs: items(free) })
  await db.service.update({ where: { id: target.id }, data: { status: 'PUBLISHED' } })
  expect(await json(await get(token))).toMatchObject({ state: 'CLOSED', list: [{ id: free.id }], songs: [] })
  const refused = await send(token, { version: 1, songs: items(outside) })
  expect([refused.status, await json(refused)]).toEqual([409, { error: 'Proposal closed' }])
  expect(await titles(target.id)).toEqual(['Canto libre'])
})

test('a link takes at most 20 sends', async () => {
  const { token, free } = await scene()
  for (let sent = 0; sent < 20; sent++) expect((await send(token, { version: sent, songs: items(free) })).status).toBe(200)
  expect((await send(token, { version: 20, songs: items(free) })).status).toBe(429)
  expect((await db.proposalLink.findFirstOrThrow()).submissions).toBe(20)
})

test('every answer is private and the draft never reaches the other public routes', async () => {
  const { token, free } = await scene()
  await send(token, { version: 0, songs: items(free) })
  for (const answer of [await get(token), await get('abcdefghijkl'), await send(token, { version: 0, songs: [] })]) {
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
  const huge = JSON.stringify({ version: 0, songs: [{ title: 'x'.repeat(20_000) }] })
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
