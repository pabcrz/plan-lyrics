import { afterAll, beforeAll, expect, test } from 'vitest'
import { createApp } from '../src/app.js'
import { connectDatabase } from '../src/database.ts'
import type { PushSender } from '../src/push.js'
import { seedFixtures } from './fixtures.ts'
import { sessionFixture } from './session-fixture.mjs'

const url = process.env.TEST_DATABASE_URL
if (!url || !/^postgresql:\/\/planlyrics_fixture@127\.0\.0\.1:\d+\/plan_lyrics_access_fixture$/.test(url)) throw new Error('Use pnpm test:db')
const db = connectDatabase(url)
const fixture = sessionFixture()
const sent: { endpoint: string; body: string; url: string }[] = []
const push: PushSender = {
  publicKey: 'fixture-public-key',
  send: async (to, payload) => {
    if (to.endpoint.endsWith('/gone')) return 'gone'
    sent.push({ endpoint: to.endpoint, ...JSON.parse(payload) })
    return 'ok'
  },
}
// Thursday 12 Nov 2026, 12:00 in Mexico City.
const api = createApp(fixture.config, db, () => new Date('2026-11-12T18:00:00Z'), { push, shareSecret: 'fixture-share-secret-fixture-share-secret' })

const endpoint = (name: string) => `https://fcm.googleapis.com/fcm/send/${name}`
const reset = async () => {
  await db.pushSubscription.deleteMany()
  await db.service.deleteMany()
  await db.churchPerson.deleteMany({ where: { personId: 'person-notice' } })
  await db.person.deleteMany({ where: { id: 'person-notice' } })
  await db.musicalRole.deleteMany({ where: { id: { in: ['role-notice-drums', 'role-notice-piano'] } } })
}
let userPerson: string
beforeAll(async () => {
  await seedFixtures(db)
  await reset()
  // «person-a» signs in as «member»; «person-notice» has no account.
  const member = await db.user.findUniqueOrThrow({ where: { clerkSubject: 'fixture-member' }, select: { person: { select: { id: true } } } })
  userPerson = member.person?.id ?? 'person-a'
  if (!member.person) await db.person.update({ where: { id: 'person-a' }, data: { user: { connect: { clerkSubject: 'fixture-member' } } } })
  await db.person.create({ data: { id: 'person-notice', name: 'Persona sin cuenta', churches: { create: { churchId: 'church-a', canPlay: true } } } })
  await db.musicalRole.createMany({ data: [{ id: 'role-notice-drums', churchId: 'church-a', name: 'Batería aviso', nameKey: 'bateria aviso' }, { id: 'role-notice-piano', churchId: 'church-a', name: 'Piano aviso', nameKey: 'piano aviso' }] })
})
afterAll(async () => {
  await reset()
  await db.person.updateMany({ where: { id: 'person-a' }, data: { userId: null } })
  await db.$disconnect()
})

const call = (subject: string | undefined, method: string, path: string, body?: unknown) => api.request(path, {
  method,
  headers: { ...(subject ? { Authorization: `Bearer ${fixture.token(`fixture-${subject}`)}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
  body: body === undefined ? undefined : JSON.stringify(body),
})
const subscribe = (name: string, subject = 'member') => call(subject, 'PUT', '/api/me/push-subscription', { endpoint: endpoint(name), expirationTime: null, keys: { p256dh: 'p', auth: 'a' } })

test('a person turns notices on and off for one browser', async () => {
  expect(await (await call('member', 'GET', '/api/push/key')).json()).toEqual({ key: 'fixture-public-key' })
  expect((await call(undefined, 'GET', '/api/push/key')).status).toBe(401)
  expect((await call('member', 'PUT', '/api/me/push-subscription', { endpoint: 'https://example.com/x', keys: { p256dh: 'p', auth: 'a' } })).status).toBe(400)
  expect((await subscribe('phone')).status).toBe(204)
  expect((await subscribe('phone')).status).toBe(204)
  // Someone else cannot turn it off.
  await call('editor', 'DELETE', '/api/me/push-subscription', { endpoint: endpoint('phone') })
  expect(await db.pushSubscription.count()).toBe(1)
  expect((await call('member', 'DELETE', '/api/me/push-subscription', { endpoint: endpoint('phone') })).status).toBe(204)
  expect(await db.pushSubscription.count()).toBe(0)
})

test('publishing tells each person once, and later changes only whom they affect', async () => {
  await subscribe('phone')
  await subscribe('gone')
  const service = await db.service.create({ data: { churchId: 'church-a', title: 'Viernes 13', date: new Date('2026-11-13T00:00:00Z'), directorId: userPerson } })
  const drums = await db.assignment.create({ data: { churchId: 'church-a', serviceId: service.id, roleId: 'role-notice-drums', roleName: 'Batería aviso', personId: userPerson, source: 'MANUAL' } })
  await db.assignment.create({ data: { churchId: 'church-a', serviceId: service.id, roleId: 'role-notice-piano', roleName: 'Piano aviso', personId: 'person-notice', source: 'MANUAL' } })
  const path = `/api/services/${service.id}/notice`
  const pending = async () => (await (await call('editor', 'GET', path)).json()).pending
  const press = async () => (await call('editor', 'POST', path)).json()

  expect((await call('member', 'GET', path)).status).toBe(403)
  expect((await call('member', 'POST', path)).status).toBe(403)
  expect(sent).toEqual([])
  expect(await pending()).toBe('publish')

  expect(await press()).toEqual({ sent: 1, missed: [{ name: 'Persona sin cuenta', text: 'Viernes 13: tocas Piano aviso', open: 'public' }] })
  expect(sent).toEqual([{ endpoint: endpoint('phone'), body: 'Viernes 13: diriges y tocas Batería aviso', url: `/servicios/${service.id}?iglesia=church-a` }])
  expect((await db.service.findUniqueOrThrow({ where: { id: service.id } })).status).toBe('PUBLISHED')
  expect((await db.pushSubscription.findMany()).map(row => row.endpoint)).toEqual([endpoint('phone')])
  expect(await pending()).toBeNull()
  expect(await press()).toEqual({ sent: 0, missed: [] })

  // Only the person whose part changed.
  sent.length = 0
  await db.assignment.delete({ where: { id: drums.id } })
  expect(await pending()).toBe('changes')
  expect(await press()).toEqual({ sent: 1, missed: [] })
  expect(sent.map(row => row.body)).toEqual(['Viernes 13: ahora diriges'])

  // A list change tells the whole team.
  sent.length = 0
  await db.setlistEntry.create({ data: { serviceId: service.id, position: 0, moment: 'Oración' } })
  expect(await press()).toEqual({ sent: 1, missed: [{ name: 'Persona sin cuenta', text: 'Viernes 13: cambió la lista', open: 'public' }] })
  expect(sent.map(row => row.body)).toEqual(['Viernes 13: cambió la lista'])

  // Whoever leaves the service gets no link to it.
  await db.assignment.deleteMany({ where: { serviceId: service.id, roleName: 'Piano aviso' } })
  expect(await press()).toEqual({ sent: 0, missed: [{ name: 'Persona sin cuenta', text: 'Viernes 13: ya no participas', open: null }] })
})

test('a published service nobody was told about offers to tell the team; a past one tells nobody', async () => {
  const make = (date: string, status: 'DRAFT' | 'PUBLISHED') => db.service.create({ data: { churchId: 'church-a', title: date, date: new Date(`${date}T00:00:00Z`), status, directorId: userPerson } })
  const upcoming = await make('2026-11-20', 'PUBLISHED')
  const past = await make('2026-11-06', 'DRAFT')
  expect(await (await call('editor', 'GET', `/api/services/${upcoming.id}/notice`)).json()).toEqual({ pending: 'first' })
  sent.length = 0
  expect(await (await call('editor', 'POST', `/api/services/${past.id}/notice`)).json()).toEqual({ sent: 0, missed: [] })
  expect(sent).toEqual([])
  expect((await db.service.findUniqueOrThrow({ where: { id: past.id } })).status).toBe('PUBLISHED')
})

test('when the team cannot be read nothing is recorded as told, so it can be retried', async () => {
  const service = await db.service.create({ data: { churchId: 'church-a', title: 'Reintento', date: new Date('2026-11-27T00:00:00Z'), directorId: userPerson } })
  const failing = db.$extends({ query: { churchPerson: { findMany: () => { throw new Error('fixture database failure') } } } }) as unknown as typeof db
  const broken = createApp(fixture.config, failing, () => new Date('2026-11-12T18:00:00Z'), { push })
  const response = await broken.request(`/api/services/${service.id}/notice`, { method: 'POST', headers: { Authorization: `Bearer ${fixture.token('fixture-editor')}` } })
  expect(response.status).toBe(503)
  expect(await db.service.findUniqueOrThrow({ where: { id: service.id } })).toMatchObject({ status: 'DRAFT', notified: null })
})

test('a proposal sent by the director tells editors and administrators, never members', async () => {
  await db.pushSubscription.deleteMany()
  for (const subject of ['admin', 'editor', 'member']) expect((await subscribe(`proposal-${subject}`, subject)).status).toBe(204)
  const service = await db.service.create({ data: { churchId: 'church-a', title: 'Propuesta', date: new Date('2026-12-04T00:00:00Z') } })
  const keys = { titleKey: 'canto del aviso', authorKey: 'autora' }
  const song = await db.song.findFirst({ where: keys }) ?? await db.song.create({ data: { title: 'Canto del aviso', author: 'Autora', ...keys } })
  await db.churchSong.upsert({ where: { churchId_songId: { churchId: 'church-a', songId: song.id } }, update: {}, create: { churchId: 'church-a', songId: song.id } })
  const made = await (await call('editor', 'POST', '/api/proposal-links', { serviceId: service.id })).json()
  const token = (made.path as string).split('/').pop()
  sent.length = 0
  expect((await call(undefined, 'PUT', `/api/public/proposals/${token}`, { version: 0, songs: [{ songId: song.id }] })).status).toBe(200)
  expect(sent.map(row => row.endpoint).sort()).toEqual([endpoint('proposal-admin'), endpoint('proposal-editor')])
  expect(sent[0]).toMatchObject({ body: 'Viernes 4: llegó la lista de quien dirige. Ya está en el borrador', url: `/servicios/${service.id}?iglesia=church-a` })
  // A refused send tells nobody.
  sent.length = 0
  expect((await call(undefined, 'PUT', `/api/public/proposals/${token}`, { version: 1, songs: [{ songId: 'unknown' }] })).status).toBe(409)
  expect(sent).toEqual([])
})

test('someone without an account who also preaches is offered the full service', async () => {
  await db.church.update({ where: { id: 'church-a' }, data: { usesPreaching: true } })
  try {
    const service = await db.service.create({ data: { churchId: 'church-a', title: 'Ambas', date: new Date('2026-12-18T00:00:00Z') } })
    await db.assignment.create({ data: { churchId: 'church-a', serviceId: service.id, roleId: 'role-notice-piano', roleName: 'Piano aviso', personId: 'person-notice', source: 'MANUAL' } })
    await db.servicePreaching.create({ data: { serviceId: service.id, churchId: 'church-a', topic: 'Tema', preacherId: 'person-notice' } })
    const result = await (await call('editor', 'POST', `/api/services/${service.id}/notice`)).json()
    expect(result.missed).toEqual([expect.objectContaining({ name: 'Persona sin cuenta', open: 'public-full' })])
  } finally {
    await db.church.update({ where: { id: 'church-a' }, data: { usesPreaching: false } })
  }
})
