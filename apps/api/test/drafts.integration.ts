import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { createApp } from '../src/app.js'
import { connectDatabase } from '../src/database.ts'
import { createLimiter } from '../src/rate-limit.js'
import { seedFixtures } from './fixtures.ts'
import { sessionFixture } from './session-fixture.mjs'

const url = process.env.TEST_DATABASE_URL
if (!url || !/^postgresql:\/\/planlyrics_fixture@127\.0\.0\.1:\d+\/plan_lyrics_access_fixture$/.test(url)) throw new Error('Use pnpm test:db')
const db = connectDatabase(url)
const fixture = sessionFixture()
// Thursday 12 Nov 2026, 12:00 in Mexico City.
const api = createApp(fixture.config, db, () => new Date('2026-11-12T18:00:00Z'), { shareSecret: 'fixture-share-secret-fixture-share-secret', publicLimiter: createLimiter({ limit: 10_000, windowMs: 60_000 }) })

const reset = async () => {
  await db.shareLink.deleteMany()
  await db.service.deleteMany()
  await db.musicalRole.deleteMany({ where: { id: 'role-drafts' } })
}
beforeAll(async () => {
  await seedFixtures(db)
  await reset()
  await db.church.update({ where: { id: 'church-a' }, data: { usesPreaching: true } })
  await db.musicalRole.create({ data: { id: 'role-drafts', churchId: 'church-a', name: 'Batería borrador', nameKey: 'bateria borrador' } })
  // The plain member takes part in the service, so only its being a draft hides it from them.
  await db.person.update({ where: { id: 'person-a' }, data: { userId: 'member' } })
})
afterAll(async () => {
  await reset()
  await db.church.update({ where: { id: 'church-a' }, data: { usesPreaching: false } })
  await db.person.update({ where: { id: 'person-a' }, data: { userId: null } })
  await db.$disconnect()
})

const call = (subject: string | undefined, method: string, path: string, body?: unknown) => api.request(path, {
  method,
  headers: { ...(subject ? { Authorization: `Bearer ${fixture.token(`fixture-${subject}`)}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
  body: body === undefined ? undefined : JSON.stringify(body),
})
const get = async (subject: string | undefined, path: string) => (await call(subject, 'GET', path)).json()

test('a new service is a draft that only editors see until it is published', async () => {
  const created = await (await call('editor', 'POST', '/api/services', { title: 'Viernes 13', date: '2026-11-13', directorId: 'person-a' })).json()
  expect(created.status).toBe('DRAFT')
  const id = created.id as string
  await db.assignment.create({ data: { churchId: 'church-a', serviceId: id, roleId: 'role-drafts', roleName: 'Batería borrador', personId: 'person-a', source: 'MANUAL' } })
  await db.servicePreaching.create({ data: { serviceId: id, churchId: 'church-a', topic: 'Tema ficticio', preacherId: 'person-a' } })

  const link = async (version: string) => {
    const made = await (await call('editor', 'POST', '/api/share-links', { version, scope: { kind: 'range', from: '2026-11-13', to: '2026-11-13' } })).json()
    return get(undefined, `/api/public/links/${(made.path as string).split('/').pop()}`)
  }
  const praise = await link('PRAISE')
  const preaching = await link('PREACHING')
  expect(praise.services).toEqual([])
  expect(preaching.services).toHaveLength(1)

  const seen = async (subject: string) => ({
    month: (await get(subject, '/api/services?month=2026-11')).length,
    agenda: (await get(subject, '/api/me/agenda')).length,
    turns: (await get(subject, '/api/role-turns?roleId=role-drafts')).length,
    plan: (await get(subject, '/api/preaching?month=2026-11')).length,
    detail: await Promise.all(['assignments', 'setlist', 'preaching'].map(async part => (await call(subject, 'GET', `/api/services/${id}/${part}`)).status)),
  })
  const shown = { month: 1, agenda: 1, turns: 1, plan: 1, detail: [200, 200, 200] }
  // Who takes part reads the date and their side from the start; the turns and the home of several churches wait.
  expect(await seen('member')).toEqual({ ...shown, agenda: 0, turns: 0 })
  expect((await get('member', `/api/services/${id}/setlist`)).entries).toEqual([])
  expect(await seen('editor')).toEqual(shown)
  expect(await seen('admin')).toEqual(shown)

  expect((await call('member', 'PATCH', `/api/services/${id}`, { status: 'PUBLISHED' })).status).toBe(403)
  expect((await call('editor', 'PATCH', `/api/services/${id}`, { status: 'PUBLISHED' })).status).toBe(200)
  expect(await seen('member')).toEqual(shown)
  expect((await link('PRAISE')).services).toHaveLength(1)
})

test('the song library never tells a member what a draft has', async () => {
  await db.service.deleteMany()
  await db.church.update({ where: { id: 'church-a' }, data: { songRepeatUnit: 'WEEKS', songRepeatAmount: 4 } })
  const song = await db.song.create({ data: { title: 'Canto reservado', author: 'Autora', titleKey: 'canto reservado', authorKey: 'autora' } })
  const make = (date: string, status: 'DRAFT' | 'PUBLISHED') => db.service.create({ data: { churchId: 'church-a', title: date, date: new Date(`${date}T00:00:00Z`), status } })
  const draft = await make('2026-11-12', 'DRAFT')
  const published = await make('2026-11-15', 'PUBLISHED')
  await db.setlistEntry.create({ data: { serviceId: draft.id, position: 0, songId: song.id } })
  const find = async (subject: string) => (await get(subject, `/api/songs?q=reservado&serviceId=${published.id}`))[0]
  try {
    expect(await find('editor')).toMatchObject({ lastUsed: '2026-11-12', uses: 1, blockedBy: '2026-11-12' })
    const member = await find('member')
    expect(member).toMatchObject({ lastUsed: null, uses: 0 })
    expect(member.blockedBy ?? null).toBeNull()
  } finally {
    await db.service.deleteMany()
    await db.song.delete({ where: { id: song.id } })
    await db.church.update({ where: { id: 'church-a' }, data: { songRepeatUnit: null, songRepeatAmount: null } })
  }
})

test('the migration leaves upcoming services without songs as drafts and publishes the rest', async () => {
  await db.service.deleteMany()
  const song = await db.song.create({ data: { title: 'Canto de migración', author: 'Autora', titleKey: 'canto de migracion', authorKey: 'autora' } })
  const make = (title: string, date: string, status: 'DRAFT' | 'PUBLISHED' | 'CANCELLED') =>
    db.service.create({ data: { churchId: 'church-a', title, date: new Date(`${date}T00:00:00Z`), status } })
  await make('past draft', '2020-01-03', 'DRAFT')
  await make('future empty', '2099-01-02', 'PUBLISHED')
  const planned = await make('future with songs', '2099-01-09', 'DRAFT')
  await make('future cancelled', '2099-01-16', 'CANCELLED')
  await db.setlistEntry.create({ data: { serviceId: planned.id, position: 0, songId: song.id } })
  try {
    await db.$executeRawUnsafe(readFileSync(new URL('../prisma/migrations/20261210120000_service_drafts/migration.sql', import.meta.url), 'utf8'))
    const rows = await db.service.findMany({ orderBy: { date: 'asc' }, select: { title: true, status: true } })
    expect(rows.map(row => `${row.title}: ${row.status}`)).toEqual(['past draft: PUBLISHED', 'future empty: DRAFT', 'future with songs: PUBLISHED', 'future cancelled: CANCELLED'])
  } finally {
    await db.service.deleteMany()
    await db.song.delete({ where: { id: song.id } })
  }
})
