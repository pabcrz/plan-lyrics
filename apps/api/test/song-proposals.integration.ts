import { afterAll, beforeAll, beforeEach, expect, test, onTestFinished } from 'vitest'
import { createApp } from '../src/app.js'
import { connectDatabase } from '../src/database.ts'
import { nameKey } from '../src/people-rules.js'
import type { PushSender } from '../src/push.js'
import { seedFixtures } from './fixtures.ts'
import { sessionFixture } from './session-fixture.mjs'

// What a church proposes to General and what the platform owner decides. Only fictitious songs and texts.
const url = process.env.TEST_DATABASE_URL
if (!url || !/^postgresql:\/\/planlyrics_fixture@127\.0\.0\.1:\d+\/plan_lyrics_access_fixture$/.test(url)) throw new Error('Use pnpm test:db')
const db = connectDatabase(url)
const fixture = sessionFixture()
const sent: Array<{ endpoint: string; body: string; url: string }> = []
const push: PushSender = { publicKey: 'fixture-public-key', send: async (to, payload) => { sent.push({ endpoint: to.endpoint, ...JSON.parse(payload) }); return 'ok' } }
const api = createApp(fixture.config, db, () => new Date('2026-11-12T18:00:00Z'), { push })
const reset = async () => {
  sent.length = 0
  await db.pushSubscription.deleteMany()
  await db.setlistEntry.deleteMany()
  await db.service.deleteMany()
  await db.songPreference.deleteMany()
  await db.churchSong.deleteMany()
  await db.songLyrics.deleteMany()
  await db.song.deleteMany({ where: { replacesSongId: { not: null } } })
  await db.song.deleteMany({ where: { baseSongId: { not: null } } })
  await db.song.deleteMany()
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
const read = async (subject: string, id: string) => json(await call(subject, 'GET', `/api/songs/${id}/lyrics`))
const verse = async () => (await db.sectionType.findFirstOrThrow({ where: { system: 'VERSE' } })).id
const meta = { title: 'Canto base', author: 'Autora Uno' }
type Part = { ref?: string; type: string; chordPro: string }
const write = async (subject: string, id: string, change: (sections: Part[]) => Part[], key?: string) => {
  const now = await read(subject, id)
  const sections = change(now.sections.map(({ ref, type, text, chordPro }: { ref: string; type: string; text: string; chordPro: string | null }) => ({ ref, type, chordPro: chordPro ?? text })))
  const response = await call(subject, 'PUT', `/api/songs/${id}/lyrics`, { version: now.version, ...(key ? { key } : {}), sections })
  expect(response.status).toBe(200)
  return json(response)
}
async function general() {
  const type = await verse()
  const { id } = await db.song.create({ data: { ...meta, bpm: 70, titleKey: nameKey(meta.title), authorKey: nameKey(meta.author) } })
  await write('owner', id, () => [{ type, chordPro: '[G]Camino bajo el cielo' }, { type, chordPro: '[C]Segunda parte inventada' }], 'G')
  return id
}
/** The version of church A: another text in the first section, and a new one at the end. */
const versionOf = async (id: string, subject = 'editor') => {
  const type = await verse()
  return (await write(subject, id, ([first, second]) => [{ ...first!, chordPro: '[A]Camino sobre el mar' }, second!, { type, chordPro: '[D]Cierre nuevo' }], 'A')).songId as string
}
const own = async (title = 'Canto propio') => (await json(await call('editor', 'POST', '/api/songs', { title, author: 'Autora Dos' }))).id as string
const send = (id: string, subject = 'editor', church?: string) => call(subject, 'POST', `/api/songs/${id}/proposal`, undefined, church)
const list = async () => json(await call('owner', 'GET', '/api/platform/song-proposals'))
const open = async (id: string) => json(await call('owner', 'GET', `/api/platform/song-proposals/${id}`))
const decide = (id: string, body: object, subject = 'owner') => call(subject, 'POST', `/api/platform/song-proposals/${id}/decision`, body)
/** Sends the song and opens it as the reviewer does. */
const proposed = async (songId: string) => {
  expect((await send(songId)).status).toBe(201)
  const { id } = await db.songProposal.findFirstOrThrow({ where: { songId, status: 'PENDING' } })
  return { id, ...(await open(id)) }
}
const service = (churchId: string, date: string, songIds: string[]) => db.service.create({ data: { churchId, title: 'Servicio ficticio', date: new Date(`${date}T00:00:00Z`), slot: 'SINGLE', setlist: { create: songIds.map((songId, position) => ({ position, songId })) } } })

test('a church sends a song once, and only the platform owner is told and sees it', async () => {
  const keys = { p256dh: 'p', auth: 'a' }
  await db.pushSubscription.createMany({ data: ['owner', 'admin'].map(userId => ({ endpoint: `https://fcm.googleapis.com/${userId}`, userId, ...keys })) })
  const id = await own()
  expect((await read('editor', id)).propose).toBe('ready')
  expect((await send(id)).status).toBe(201)
  expect((await send(id, 'admin')).status).toBe(200)
  expect(await db.songProposal.count()).toBe(1)
  expect(sent).toEqual([{ endpoint: 'https://fcm.googleapis.com/owner', body: 'Fixture Church A propone un canto para General: Canto propio', url: '/propuestas-de-cantos' }])
  expect((await read('editor', id)).propose).toBe('sent')
  expect(await list()).toEqual([{ id: expect.any(String), kind: 'new', title: 'Canto propio', author: 'Autora Dos', church: 'Fixture Church A', sentAt: expect.any(String) }])
  const [{ id: proposal }] = await list()
  for (const subject of ['editor', 'admin', 'library']) {
    expect((await call(subject, 'GET', '/api/platform/song-proposals')).status).toBe(404)
    expect((await call(subject, 'GET', `/api/platform/song-proposals/${proposal}`)).status).toBe(404)
    expect((await decide(proposal, { decision: 'reject' }, subject)).status).toBe(404)
  }
})

test('only who edits the church sends its songs, and never one of General or of another church', async () => {
  const id = await own()
  expect((await send(id, 'member')).status).toBe(403)
  expect((await send(id, 'b-editor')).status).toBe(404)
  expect((await send(await general())).status).toBe(404)
  expect(await db.songProposal.count()).toBe(0)
  expect(await read('member', id)).not.toHaveProperty('propose')
})

test('an arrangement of a church song waits for its original', async () => {
  const id = await own()
  const copy = (await json(await call('editor', 'POST', `/api/songs/${id}/duplicate`, { title: 'Arreglo propio' }))).id
  expect((await read('editor', copy)).propose).toBe('original')
  const refused = await send(copy)
  expect([refused.status, (await json(refused)).error]).toEqual([409, 'Original in church'])
})

test('a new song accepted is the same song in General, and the church keeps it', async () => {
  const id = await own()
  const { id: proposal, seen, original } = await proposed(id)
  expect(original).toBeNull()
  expect((await decide(proposal, { decision: 'add', seen })).status).toBe(200)
  expect(await db.song.findUniqueOrThrow({ where: { id }, select: { churchId: true } })).toEqual({ churchId: null })
  expect(await db.churchSong.count({ where: { churchId: 'church-a', songId: id } })).toBe(1)
  expect(await db.songProposal.findUniqueOrThrow({ where: { id: proposal } })).toMatchObject({ status: 'ACCEPTED_ADDITIONAL', resolvedById: 'owner', resolvedAt: expect.any(Date) })
  expect(await list()).toEqual([])
  expect((await decide(proposal, { decision: 'reject' })).status).toBe(409)
  expect((await decide(proposal, { decision: 'replace', seen })).status).toBe(409)
})

test('the reviewer sees the version beside the original, with what differs marked', async () => {
  const id = await general()
  const found = await proposed(await versionOf(id))
  expect(found).toMatchObject({ kind: 'version', church: 'Fixture Church A', originalChanged: false })
  expect(found.song).toMatchObject({ title: 'Canto base', key: 'A' })
  expect(found.song.sections.map((section: { differs?: string }) => section.differs)).toEqual(['text', undefined, 'new'])
  expect(found.original).toMatchObject({ key: 'G', bpm: 70 })
  expect(found.original.sections).toHaveLength(2)
  await call('owner', 'PATCH', `/api/songs/${id}`, { ...meta, key: 'C' })
  expect((await open(found.id)).originalChanged).toBe(true)
})

test('accepted as replacement: General takes the content and the church goes back to it with everything it had', async () => {
  const id = await general()
  const past = await service('church-a', '2026-11-08', [id])
  const other = await service('church-b', '2026-11-08', [id])
  await db.songPreference.createMany({ data: [{ songId: id, userId: 'member', key: 'D' }, { songId: id, userId: 'multi', key: 'E' }] })
  const version = await versionOf(id)
  const versionRefs = (await read('editor', version)).sections.map((section: { ref: string }) => section.ref)
  await call('editor', 'PATCH', `/api/songs/${version}`, { ...meta, title: 'Canto base corregido', bpm: 82 })
  await call('editor', 'PUT', `/api/songs/${version}/church`, { isNew: true, visible: false })
  expect((await call('member', 'PUT', `/api/me/song-preferences/${version}`, { key: 'B', note: 'capo 2' })).status).toBe(200)
  // Someone in both churches changed the key of the General song after the copy: the newest one stays.
  await db.songPreference.update({ where: { userId_songId: { userId: 'multi', songId: id } }, data: { key: 'F' } })
  // An order of this service that names the section only the version has.
  await db.setlistEntry.updateMany({ where: { serviceId: past.id }, data: { arrangement: [{ ref: versionRefs[2], times: 2 }] } })
  const told = JSON.stringify([[version, null, null, null, null, null]])
  await db.service.update({ where: { id: past.id }, data: { notified: { setlist: told, songs: true, team: {} } } })
  const before = await db.service.findUniqueOrThrow({ where: { id: past.id } })

  const { id: proposal, seen } = await proposed(version)
  await db.pushSubscription.create({ data: { endpoint: 'https://fcm.googleapis.com/admin', userId: 'admin', p256dh: 'p', auth: 'a' } })
  sent.length = 0
  expect((await decide(proposal, { decision: 'replace', seen })).status).toBe(200)
  // The version is gone: the notice opens the General song the church is now on.
  expect(sent.map(({ body, url }) => ({ body, url }))).toEqual([{ body: 'General aceptó «Canto base corregido»', url: `/canciones/${id}/letra?iglesia=church-a` }])

  expect(await db.song.findUnique({ where: { id: version } })).toBeNull()
  const now = await read('editor', id)
  expect(now).toMatchObject({ title: 'Canto base corregido', bpm: 82, key: 'A', makesCopy: true })
  expect(now.sections.map((section: { ref: string; chordPro: string }) => [section.ref, section.chordPro])).toEqual([[versionRefs[0], '[A]Camino sobre el mar'], [versionRefs[1], '[C]Segunda parte inventada'], [versionRefs[2], '[D]Cierre nuevo']])
  expect(now.sections.some((section: { ownText?: boolean }) => section.ownText)).toBe(false)
  expect((await read('b-editor', id)).title).toBe('Canto base corregido')
  const after = await db.service.findUniqueOrThrow({ where: { id: past.id }, include: { setlist: true } })
  expect(after.setlist).toMatchObject([{ songId: id, arrangement: [{ ref: versionRefs[2], times: 2 }] }])
  expect(after.setlistVersion).toBe(before.setlistVersion + 1)
  // The team is not told that the list changed: it is the same song.
  expect((after.notified as { setlist: string }).setlist).toBe(told.replace(version, id))
  expect((await db.service.findUniqueOrThrow({ where: { id: other.id } })).setlistVersion).toBe(other.setlistVersion)
  expect(await db.churchSong.findMany({ where: { churchId: 'church-a' }, select: { songId: true, isNew: true, hidden: true } })).toEqual([{ songId: id, isNew: true, hidden: true }])
  expect((await db.songPreference.findMany({ orderBy: { userId: 'asc' }, select: { userId: true, songId: true, key: true, note: true } }))).toEqual([
    { userId: 'member', songId: id, key: 'B', note: 'capo 2' }, { userId: 'multi', songId: id, key: 'F', note: null }])
  // The history stays, on the General song.
  expect(await db.songProposal.findUniqueOrThrow({ where: { id: proposal } })).toMatchObject({ songId: id, status: 'ACCEPTED_REPLACE', resolvedById: 'owner' })
})

test('a replacement does not touch the version of another church, and what the version left blank stays', async () => {
  const id = await general()
  const theirs = (await write('b-editor', id, ([first, second]) => [{ ...first!, chordPro: '[E]Camino bajo el cielo' }, second!])).songId
  const version = await versionOf(id)
  await call('editor', 'PATCH', `/api/songs/${version}`, { ...meta, author: '', bpm: null })
  const { id: proposal, seen } = await proposed(version)
  expect((await decide(proposal, { decision: 'replace', seen })).status).toBe(200)
  expect(await read('owner', id)).toMatchObject({ author: 'Autora Uno', bpm: 70 })
  const kept = await read('b-editor', theirs)
  expect(kept.sections.map((section: { chordPro: string; ownText?: boolean }) => [section.chordPro, section.ownText])).toEqual([['[E]Camino bajo el cielo', true], ['[C]Segunda parte inventada', undefined]])
  // The section still shared goes on receiving corrections; the other one does not.
  await write('owner', id, ([first, second, last]) => [{ ...first!, chordPro: 'Otro texto' }, { ...second!, chordPro: '[C]Segunda parte corregida' }, last!])
  expect((await read('b-editor', theirs)).sections.map((section: { text: string }) => section.text)).toEqual(['Camino bajo el cielo', 'Segunda parte corregida'])
})

test('a version that only changed the data leaves the lyrics General wrote later', async () => {
  const { id } = await db.song.create({ data: { ...meta, titleKey: nameKey(meta.title), authorKey: nameKey(meta.author) } })
  const version = (await json(await call('editor', 'PATCH', `/api/songs/${id}`, { ...meta, bpm: 90 }))).id
  const type = await verse()
  await write('owner', id, () => [{ type, chordPro: '[G]Letra posterior' }])
  const { id: proposal, seen } = await proposed(version)
  expect((await decide(proposal, { decision: 'replace', seen })).status).toBe(200)
  expect(await read('owner', id)).toMatchObject({ bpm: 90, sections: [{ text: 'Letra posterior' }] })
})

test('a replacement is refused while a service holds both songs, and nothing changes', async () => {
  const id = await general()
  const version = await versionOf(id)
  await service('church-a', '2026-11-08', [id, version])
  const { id: proposal, seen } = await proposed(version)
  const refused = await decide(proposal, { decision: 'replace', seen })
  expect([refused.status, (await json(refused)).error]).toEqual([409, 'Both in service'])
  expect(await db.song.count({ where: { id: version } })).toBe(1)
  expect((await read('owner', id)).key).toBe('G')
})

test('accepted as one more version: it needs a name of its own and the original stays as it is', async () => {
  const id = await general()
  const version = await versionOf(id)
  const { id: proposal, seen } = await proposed(version)
  const refused = await decide(proposal, { decision: 'add', seen })
  expect([refused.status, (await json(refused)).error]).toEqual([409, 'Song exists'])
  expect((await decide(proposal, { decision: 'add', seen, title: 'Canto base (acústico)' })).status).toBe(200)
  expect(await db.song.findUniqueOrThrow({ where: { id: version } })).toMatchObject({ churchId: null, baseSongId: id, replacesSongId: null, title: 'Canto base (acústico)', titleKey: nameKey('Canto base (acústico)') })
  expect((await read('owner', id)).key).toBe('G')
  // The church sees both now.
  expect((await json(await call('editor', 'GET', '/api/songs'))).map((song: { id: string }) => song.id).sort()).toEqual([id, version].sort())
})

test('an arrangement is one more song: it never replaces the original', async () => {
  const id = await general()
  const copy = (await json(await call('editor', 'POST', `/api/songs/${id}/duplicate`, { title: 'Arreglo propio' }))).id
  const { id: proposal, seen, kind } = await proposed(copy)
  expect(kind).toBe('arrangement')
  expect((await json(await decide(proposal, { decision: 'replace', seen }))).error).toBe('Nothing to replace')
  expect((await decide(proposal, { decision: 'add', seen })).status).toBe(200)
})

test('what changed after it was opened is not accepted: neither the version nor the original', async () => {
  const id = await general()
  const version = await versionOf(id)
  const { id: proposal, seen } = await proposed(version)
  await write('editor', version, sections => sections.slice(0, 2))
  const stale = await decide(proposal, { decision: 'replace', seen })
  expect([stale.status, (await json(stale)).error]).toEqual([409, 'Proposal changed'])
  const again = await open(proposal)
  await call('owner', 'PATCH', `/api/songs/${id}`, { ...meta, bpm: 99 })
  expect((await decide(proposal, { decision: 'replace', seen: again.seen })).status).toBe(409)
  expect((await decide(proposal, { decision: 'replace' })).status).toBe(400)
  expect((await decide(proposal, { decision: 'replace', seen: (await open(proposal)).seen })).status).toBe(200)
  expect((await read('owner', id)).sections).toHaveLength(2)
})

test('rejected: the song stays in the church unchanged, and it can be sent again', async () => {
  const id = await general()
  const version = await versionOf(id)
  const before = await read('editor', version)
  const { id: proposal } = await proposed(version)
  // The church's editors hear the decision; the owner, who took it, does not, even as one of them.
  await db.membership.create({ data: { userId: 'owner', churchId: 'church-a', role: 'ADMIN' } })
  onTestFinished(async () => { await db.membership.delete({ where: { userId_churchId: { userId: 'owner', churchId: 'church-a' } } }) })
  await db.pushSubscription.createMany({ data: ['owner', 'admin'].map(userId => ({ endpoint: `https://fcm.googleapis.com/${userId}`, userId, p256dh: 'p', auth: 'a' })) })
  sent.length = 0
  expect((await decide(proposal, { decision: 'reject' })).status).toBe(200)
  expect(sent).toEqual([{ endpoint: 'https://fcm.googleapis.com/admin', body: 'General no aceptó «Canto base»; sigue en tu iglesia', url: `/canciones/${version}/letra?iglesia=church-a` }])
  expect(await read('editor', version)).toEqual({ ...before, propose: 'rejected' })
  expect((await send(version)).status).toBe(201)
  expect(await list()).toHaveLength(1)
})

test('two sends at once leave one proposal, and two decisions at once one winner', async () => {
  const id = await general()
  const version = await versionOf(id)
  expect((await Promise.all([send(version), send(version, 'admin')])).map(response => response.status).sort()).toEqual([200, 201])
  const [{ id: proposal }] = await list()
  const { seen } = await open(proposal)
  const statuses = (await Promise.all([decide(proposal, { decision: 'replace', seen }), decide(proposal, { decision: 'replace', seen })])).map(response => response.status)
  expect(statuses.sort()).toEqual([200, 409])
})

test('the owner moving the song to General directly closes its proposal', async () => {
  const id = await own()
  await send(id)
  await db.pushSubscription.create({ data: { endpoint: 'https://fcm.googleapis.com/admin', userId: 'admin', p256dh: 'p', auth: 'a' } })
  sent.length = 0
  expect((await call('owner', 'POST', `/api/songs/${id}/general`)).status).toBe(200)
  // Accepted all the same: the church hears it, once.
  expect((await call('owner', 'POST', `/api/songs/${id}/general`)).status).toBe(200)
  expect(sent.map(({ body, url }) => ({ body, url }))).toEqual([{ body: 'General aceptó «Canto propio»', url: `/canciones/${id}/letra?iglesia=church-a` }])
  expect(await list()).toEqual([])
  expect(await db.songProposal.findFirstOrThrow({ where: { songId: id } })).toMatchObject({ status: 'ACCEPTED_ADDITIONAL', resolvedById: 'owner' })
})

const accept = async (version: string) => { const { id, seen } = await proposed(version); return decide(id, { decision: 'replace', seen }) }

test('a version that only set the base key of a song without lyrics gives it to General', async () => {
  const { id } = await db.song.create({ data: { ...meta, titleKey: nameKey(meta.title), authorKey: nameKey(meta.author) } })
  const version = (await json(await call('editor', 'PATCH', `/api/songs/${id}`, { ...meta, key: 'D' }))).id
  expect((await accept(version)).status).toBe(200)
  expect((await read('editor', id)).key).toBe('D')
})

test('that key does not reach the chords General wrote later in another one', async () => {
  const { id } = await db.song.create({ data: { ...meta, titleKey: nameKey(meta.title), authorKey: nameKey(meta.author) } })
  const version = (await json(await call('editor', 'PATCH', `/api/songs/${id}`, { ...meta, key: 'D' }))).id
  const type = await verse()
  await write('owner', id, () => [{ type, chordPro: '[G]Letra posterior' }], 'G')
  expect((await accept(version)).status).toBe(200)
  expect((await read('owner', id)).key).toBe('G')
})

test('a version without a base key leaves the one General had', async () => {
  const id = await general()
  const version = await versionOf(id)
  await call('editor', 'PATCH', `/api/songs/${version}`, { ...meta, key: null })
  expect((await accept(version)).status).toBe(200)
  expect((await read('editor', id)).key).toBe('G')
})

test('a personal key removed from the version does not come back, unless it is also of another church', async () => {
  const id = await general()
  await db.songPreference.createMany({ data: ['member', 'multi'].map(userId => ({ songId: id, userId, key: 'D' })) })
  const version = await versionOf(id)
  await db.songPreference.deleteMany({ where: { songId: version } })
  expect((await accept(version)).status).toBe(200)
  expect(await db.songPreference.findMany({ select: { userId: true } })).toEqual([{ userId: 'multi' }])
})

test.each([[false, true, true], [true, false, true], [false, false, false]])('lyrics published in General (%s) or in the version (%s) end up published: %s', async (inGeneral, inVersion, after) => {
  const id = await general()
  const version = await versionOf(id)
  await db.songLyrics.update({ where: { songId: id }, data: { published: inGeneral } })
  await db.songLyrics.update({ where: { songId: version }, data: { published: inVersion } })
  const { id: proposal, seen, song, original } = await proposed(version)
  // The reviewer is told what becomes public.
  expect([original.published, song.published]).toEqual([inGeneral, inVersion])
  expect((await decide(proposal, { decision: 'replace', seen })).status).toBe(200)
  expect((await read('owner', id)).published).toBe(after)
})

test('a replacement does not take the title and author of another General song, and nothing changes', async () => {
  const id = await general()
  const taken = { title: 'Canto ocupado', author: 'Autora Uno' }
  await db.song.create({ data: { ...taken, titleKey: nameKey(taken.title), authorKey: nameKey(taken.author) } })
  const version = await versionOf(id)
  // The author left blank stays as in General, so it is the same song all the same.
  await call('editor', 'PATCH', `/api/songs/${version}`, { title: taken.title, author: '' })
  const { id: proposal, seen } = await proposed(version)
  const refused = await decide(proposal, { decision: 'replace', seen })
  expect([refused.status, (await json(refused)).error]).toEqual([409, 'Song exists'])
  expect(await db.song.count({ where: { id: version } })).toBe(1)
  expect(await read('owner', id)).toMatchObject({ title: 'Canto base', key: 'G' })
})

test('two General songs that already shared their name do not block a replacement that keeps it', async () => {
  const id = await general()
  await db.song.create({ data: { ...meta, titleKey: nameKey(meta.title), authorKey: nameKey(meta.author) } })
  expect((await accept(await versionOf(id))).status).toBe(200)
})
