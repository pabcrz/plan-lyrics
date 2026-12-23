import { afterAll, beforeAll, expect, test } from 'vitest'
import { createApp } from '../src/app.js'
import { connectDatabase } from '../src/database.ts'
import { seedFixtures } from './fixtures.ts'
import { sessionFixture } from './session-fixture.mjs'

const url = process.env.TEST_DATABASE_URL
if (!url || !/^postgresql:\/\/planlyrics_fixture@127\.0\.0\.1:\d+\/plan_lyrics_access_fixture$/.test(url)) throw new Error('Use pnpm test:db')
const db = connectDatabase(url)
const fixture = sessionFixture()
const api = createApp(fixture.config, db)
beforeAll(() => seedFixtures(db))
afterAll(() => db.$disconnect())

function request(body: unknown, subject = 'fixture-owner', id = 'member', claims = {}, target = api) {
  return target.request(`/api/users/${encodeURIComponent(id)}/account-manager`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...(subject ? { Authorization: `Bearer ${fixture.token(subject, claims)}` } : {}) },
    body: JSON.stringify(body),
  })
}
async function result(response: Response, status: number, body: unknown) {
  expect(response.status).toBe(status)
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(await response.json()).toEqual(body)
}
// The database is the observable persistence interface; include timestamps and all access rows.
async function snapshot() {
  return { users: await db.user.findMany({ orderBy: { id: 'asc' } }), memberships: await db.membership.findMany(), owners: await db.platformOwner.findMany() }
}
async function rejected(body: unknown, subject: string, status: number, error: string, id?: string, claims = {}) {
  const before = await snapshot()
  await result(await request(body, subject, id, claims), status, { error })
  expect(await snapshot()).toEqual(before)
}

test.each(['member', 'admin', 'editor', 'library', 'unknown'])('%s cannot delegate', async role => {
  await rejected({ enabled: true }, `fixture-${role}`, 404, 'Not found', 'member')
})

test('account managers cannot delegate or read churches', async () => {
  await rejected({ enabled: true }, 'fixture-accounts', 404, 'Not found', 'member')
  for (const church of ['church-a', 'church-b']) {
    await result(await api.request(`/api/churches/${church}`, { headers: { Authorization: `Bearer ${fixture.token('fixture-accounts')}` } }), 404, { error: 'Not found' })
  }
})

test('missing and expired credentials reject writes', async () => {
  const body = { enabled: true }, id = 'member'
  await rejected(body, '', 401, 'Unauthorized', id)
  await rejected(body, 'fixture-owner', 401, 'Unauthorized', id, { exp: 1 })
})

test.each([{}, { enabled: 'true' }, { enabled: true, extra: true }, null])('invalid delegation body is side-effect free: %j', async body => {
  await rejected(body, 'fixture-owner', 400, 'Invalid request', 'member')
})

test('non-JSON body is rejected', async () => {
  const before = await snapshot()
  await result(await api.request('/api/users/member/account-manager', {
    method: 'PUT', headers: { Authorization: `Bearer ${fixture.token('fixture-owner')}`, 'Content-Type': 'text/plain' }, body: 'not json',
  }), 400, { error: 'Invalid request' })
  expect(await snapshot()).toEqual(before)
})

test('internal users are only created through the accounts, never by their subject', async () => {
  const before = await snapshot()
  const response = await api.request('/api/users', { method: 'POST', headers: { Authorization: `Bearer ${fixture.token('fixture-owner')}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ clerkSubject: 'sin-ruta' }) })
  expect(response.status).toBe(404)
  expect(await snapshot()).toEqual(before)
})

test('only the owner grants and revokes, with immediate effect for an issued token', async () => {
  const { id } = await db.user.create({ data: { clerkSubject: 'delegated-user' }, select: { id: true } })
  const token = fixture.token('delegated-user')
  const accounts = async () => (await api.request('/api/accounts', { headers: { Authorization: `Bearer ${token}` } })).status
  const owners = await db.platformOwner.findMany()
  expect(await accounts()).toBe(404)
  await result(await request({ enabled: true }, 'fixture-owner', id), 200, { id, accountManager: true })
  expect(await accounts()).toBe(200)
  await result(await request({ enabled: false }, 'fixture-owner', id), 200, { id, accountManager: false })
  expect(await accounts()).toBe(404)
  expect(await db.platformOwner.findMany()).toEqual(owners)
  expect(await db.user.findUnique({ where: { id } })).toMatchObject({ accountManager: false, libraryEditor: false })
})

test('owner record and unknown targets cannot be changed', async () => {
  for (const id of ['owner', 'missing', "member' OR TRUE --"]) {
    for (const enabled of [true, false]) await rejected({ enabled }, 'fixture-owner', 404, 'Not found', id)
  }
})

test('missing or failing database fails closed', async () => {
  const body = { enabled: true }
  const before = await snapshot()
  await result(await request(body, 'fixture-owner', 'member', {}, createApp(fixture.config)), 503, { error: 'Access unavailable' })
  const unavailable = connectDatabase(`${url}_missing`)
  try {
    await result(await request(body, 'fixture-owner', 'member', {}, createApp(fixture.config, unavailable)), 503, { error: 'Access unavailable' })
  } finally { await unavailable.$disconnect() }
  expect(await snapshot()).toEqual(before)
})
