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
const reset = async () => {
  await db.service.deleteMany({ where: { title: { startsWith: 'Prueba ' } } })
  await db.person.deleteMany({ where: { name: { startsWith: 'Prueba ' } } })
  await db.musicalRole.deleteMany({ where: { id: { startsWith: 'prueba-' } } })
}
beforeAll(async () => { await seedFixtures(db); await reset() })
beforeEach(reset)
afterAll(async () => { await reset(); await db.$disconnect() })

function call(subject: string | undefined, method: string, path: string, body?: unknown) {
  return api.request(path, {
    method,
    headers: { ...(subject ? { Authorization: `Bearer ${fixture.token(`fixture-${subject}`)}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}
const create = async (name: string) => (await (await call('owner', 'POST', '/api/platform/people', { name })).json()) as { id: string }
const flags = { canPlay: false, canDirect: false, canPreach: false, roleIds: [] as string[] }

test('only the platform owner reaches these routes; everyone else gets the generic 404', async () => {
  for (const subject of ['admin', 'editor', 'accounts', 'member']) {
    expect((await call(subject, 'GET', '/api/platform/people')).status).toBe(404)
    expect((await call(subject, 'POST', '/api/platform/people', { name: 'Prueba Nadie' })).status).toBe(404)
  }
  expect((await call(undefined, 'GET', '/api/platform/people')).status).toBe(401)
})

test('creates a person with no church, lists it, and refuses a repeated name across the platform', async () => {
  const created = await call('owner', 'POST', '/api/platform/people', { name: '  Prueba   Carlos ', phone: '+525550101234', email: 'Carlos@Example.com' })
  expect(created.status).toBe(201)
  const person = await created.json() as { id: string; name: string }
  expect(person).toMatchObject({ name: 'Prueba Carlos', phone: '+525550101234', email: 'carlos@example.com', hasAccount: false, churches: [] })
  const listed = await (await call('owner', 'GET', '/api/platform/people')).json() as Array<{ id: string; churches: unknown[] }>
  expect(listed.find(item => item.id === person.id)?.churches).toEqual([])
  expect(listed.find(item => item.id === 'person-a')?.churches).toHaveLength(1)
  const again = await call('owner', 'POST', '/api/platform/people', { name: 'prueba carlos' })
  expect(again.status).toBe(409)
  expect(await again.json()).toMatchObject({ error: 'Name exists', existing: { id: person.id } })
  // The same e-mail is the same person, and a different one tells two people with the same name apart.
  expect((await call('owner', 'POST', '/api/platform/people', { name: 'Otro Nombre', email: 'CARLOS@example.com' })).status).toBe(409)
  expect((await call('owner', 'POST', '/api/platform/people', { name: 'Prueba Carlos', email: 'otro@example.com' })).status).toBe(201)
})

test('edits the general data of any person, refusing only a name another person has', async () => {
  const carlos = await create('Prueba Carlos')
  const luis = await create('Prueba Luis')
  const edited = await call('owner', 'PATCH', `/api/platform/people/${carlos.id}`, { phone: '+525550101234', email: null })
  expect(edited.status).toBe(200)
  expect(await edited.json()).toMatchObject({ name: 'Prueba Carlos', phone: '+525550101234', email: null })
  expect((await call('owner', 'PATCH', `/api/platform/people/${carlos.id}`, { name: 'Prueba Luis' })).status).toBe(409)
  expect((await call('owner', 'PATCH', `/api/platform/people/${luis.id}`, { name: 'Prueba Luis' })).status).toBe(200)
  // An e-mail another person has is refused too; the person's own e-mail never collides with itself.
  expect((await call('owner', 'PATCH', `/api/platform/people/${carlos.id}`, { email: 'luis@example.com' })).status).toBe(200)
  expect((await call('owner', 'PATCH', `/api/platform/people/${luis.id}`, { email: 'LUIS@example.com' })).status).toBe(409)
  expect((await call('owner', 'PATCH', `/api/platform/people/${luis.id}`, {})).status).toBe(400)
  expect((await call('owner', 'PATCH', '/api/platform/people/no-existe', { name: 'Prueba X' })).status).toBe(404)
})

test('assigns a person to several churches with their own groups and roles, then reactivates a removed link', async () => {
  const carlos = await create('Prueba Carlos')
  await db.musicalRole.create({ data: { id: 'prueba-batería', churchId: 'church-a', name: 'Prueba Batería', nameKey: 'prueba bateria' } })
  const toA = await call('owner', 'PUT', `/api/platform/people/${carlos.id}/churches/church-a`, { ...flags, canPlay: true, canDirect: true, roleIds: ['prueba-batería'] })
  expect(toA.status).toBe(200)
  expect(await toA.json()).toEqual({ id: 'church-a', canPlay: true, canDirect: true, canPreach: false, roleIds: ['prueba-batería'] })
  expect((await call('owner', 'PUT', `/api/platform/people/${carlos.id}/churches/church-b`, flags)).status).toBe(200)
  const listed = await (await call('owner', 'GET', '/api/platform/people')).json() as Array<{ id: string; churches: Array<{ id: string }> }>
  expect(listed.find(item => item.id === carlos.id)?.churches.map(item => item.id).sort()).toEqual(['church-a', 'church-b'])
  expect((await call('owner', 'DELETE', `/api/platform/people/${carlos.id}/churches/church-b`)).status).toBe(204)
  expect((await call('owner', 'DELETE', `/api/platform/people/${carlos.id}/churches/church-b`)).status).toBe(404)
  const back = await call('owner', 'PUT', `/api/platform/people/${carlos.id}/churches/church-b`, { ...flags, canPreach: true })
  expect(await back.json()).toEqual({ id: 'church-b', canPlay: false, canDirect: false, canPreach: true, roleIds: [] })
  expect(await db.churchPerson.count({ where: { personId: carlos.id } })).toBe(2)
})

test('editing a link changes only what comes and keeps the rest', async () => {
  const carlos = await create('Prueba Carlos')
  for (const name of ['batería', 'guitarra']) await db.musicalRole.create({ data: { id: `prueba-${name}`, churchId: 'church-a', name: `Prueba ${name}`, nameKey: `prueba ${name}` } })
  const put = (body: unknown) => call('owner', 'PUT', `/api/platform/people/${carlos.id}/churches/church-a`, body)
  await put({ ...flags, canPlay: true, roleIds: ['prueba-batería'] })
  await put({ canDirect: true })
  expect(await (await put({ add: ['prueba-guitarra'] })).json()).toEqual({ id: 'church-a', canPlay: true, canDirect: true, canPreach: false, roleIds: ['prueba-batería', 'prueba-guitarra'] })
  expect(await (await put({ canPlay: false })).json()).toMatchObject({ canPlay: false, canDirect: true, roleIds: [] })
  expect((await put({ add: ['prueba-guitarra'] })).status).toBe(400)
  expect((await put({})).status).toBe(400)
})

test('refuses roles without the worship group, roles of another church, and unknown people or churches', async () => {
  const carlos = await create('Prueba Carlos')
  await db.musicalRole.create({ data: { id: 'prueba-batería', churchId: 'church-a', name: 'Prueba Batería', nameKey: 'prueba bateria' } })
  expect((await call('owner', 'PUT', `/api/platform/people/${carlos.id}/churches/church-a`, { ...flags, roleIds: ['prueba-batería'] })).status).toBe(400)
  expect((await call('owner', 'PUT', `/api/platform/people/${carlos.id}/churches/church-b`, { ...flags, canPlay: true, roleIds: ['prueba-batería'] })).status).toBe(400)
  expect((await call('owner', 'PUT', `/api/platform/people/${carlos.id}/churches/no-existe`, flags)).status).toBe(404)
  expect((await call('owner', 'PUT', '/api/platform/people/no-existe/churches/church-a', flags)).status).toBe(404)
  expect(await db.churchPerson.count({ where: { personId: carlos.id } })).toBe(0)
})

test('lists every church with its musical roles', async () => {
  await db.musicalRole.create({ data: { id: 'prueba-batería', churchId: 'church-a', name: 'Prueba Batería', nameKey: 'prueba bateria' } })
  const churches = await (await call('owner', 'GET', '/api/platform/churches')).json() as Array<{ id: string; name: string; usesPreaching: boolean; roles: Array<{ id: string }> }>
  expect(churches.map(church => church.id)).toEqual(expect.arrayContaining(['church-a', 'church-b']))
  expect(churches.find(church => church.id === 'church-a')?.roles.map(role => role.id)).toContain('prueba-batería')
})

test('deleting a person leaves their services and assignments without them, past ones included, and clears their ids', async () => {
  await db.musicalRole.create({ data: { id: 'prueba-baja', churchId: 'church-a', name: 'Prueba Baja', nameKey: 'prueba baja' } })
  const gone = await create('Prueba Baja')
  const stays = await create('Prueba Queda')
  for (const id of [gone.id, stays.id]) expect((await call('owner', 'PUT', `/api/platform/people/${id}/churches/church-a`, { ...flags, canDirect: true, canPreach: true })).status).toBe(200)
  const past = await db.service.create({ data: { churchId: 'church-a', directorId: gone.id, title: 'Prueba pasado', date: new Date('2026-10-04T00:00:00Z') } })
  const ahead = await db.service.create({ data: { churchId: 'church-a', directorId: stays.id, title: 'Prueba próximo', date: new Date('2026-12-06T00:00:00Z') } })
  await db.servicePreaching.create({ data: { serviceId: ahead.id, churchId: 'church-a', preacherId: gone.id, topic: 'Tema' } })
  await db.assignment.create({ data: { churchId: 'church-a', serviceId: past.id, roleId: 'prueba-baja', roleName: 'Prueba Baja', personId: gone.id, source: 'MANUAL' } })
  await db.assignment.create({ data: { churchId: 'church-a', serviceId: ahead.id, roleId: 'prueba-baja', roleName: 'Prueba Baja', personId: stays.id, source: 'MANUAL' } })
  await db.rolePlan.create({ data: { roleId: 'prueba-baja', churchId: 'church-a', habitualIds: [gone.id, stays.id], sequences: { create: { weekday: -1, memberIds: [gone.id, stays.id], nextPersonId: gone.id } } } })

  expect(await (await call('owner', 'GET', `/api/platform/people/${gone.id}/impact`)).json()).toEqual({ services: 2, assignments: 1, hasAccount: false })

  expect((await call('owner', 'DELETE', `/api/platform/people/${gone.id}`)).status).toBe(204)
  expect(await db.person.count({ where: { id: gone.id } })).toBe(0)
  expect(await db.person.count({ where: { id: stays.id } })).toBe(1)
  expect((await db.service.findUniqueOrThrow({ where: { id: past.id } })).directorId).toBeNull()
  expect((await db.service.findUniqueOrThrow({ where: { id: ahead.id } })).directorId).toBe(stays.id)
  expect((await db.servicePreaching.findUniqueOrThrow({ where: { serviceId: ahead.id } })).preacherId).toBeNull()
  expect(await db.assignment.findMany({ where: { serviceId: past.id } })).toMatchObject([{ personId: null, pending: 'PERSON_REMOVED', roleName: 'Prueba Baja' }])
  expect(await db.assignment.findMany({ where: { serviceId: ahead.id } })).toMatchObject([{ personId: stays.id, pending: null }])
  expect(await db.rolePlan.findUniqueOrThrow({ where: { roleId: 'prueba-baja' } })).toMatchObject({ habitualIds: [stays.id] })
  expect(await db.rotationSequence.findFirstOrThrow({ where: { roleId: 'prueba-baja' } })).toMatchObject({ memberIds: [stays.id], nextPersonId: null })
  expect((await call('owner', 'DELETE', `/api/platform/people/${gone.id}`)).status).toBe(404)
  expect((await call('owner', 'GET', `/api/platform/people/${gone.id}/impact`)).status).toBe(404)
})

test('a person with an account is not deleted, and only the owner can delete', async () => {
  const withAccount = await create('Prueba Cuenta')
  await db.person.update({ where: { id: withAccount.id }, data: { userId: 'member' } })
  const refused = await call('owner', 'DELETE', `/api/platform/people/${withAccount.id}`)
  expect(refused.status).toBe(409)
  expect(await refused.json()).toEqual({ error: 'Has account' })
  expect(await db.person.count({ where: { id: withAccount.id } })).toBe(1)
  const other = await create('Prueba Otra')
  for (const subject of ['admin', 'editor', 'member']) {
    expect((await call(subject, 'DELETE', `/api/platform/people/${other.id}`)).status).toBe(404)
    expect((await call(subject, 'GET', `/api/platform/people/${other.id}/impact`)).status).toBe(404)
  }
  expect(await db.person.count({ where: { id: other.id } })).toBe(1)
})

/** Quita a la persona mientras otra operación tiene la iglesia y crea un servicio suyo: quitar espera y ve ese servicio. */
const removeDuringCreation = async (path: string, subject: string, personId: string) => {
  let removal: Promise<Response> | undefined
  const { id } = await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Church" WHERE id = 'church-a' FOR UPDATE`
    removal = Promise.resolve(call(subject, 'DELETE', path))
    await new Promise(done => setTimeout(done, 300))
    return tx.service.create({ data: { churchId: 'church-a', title: 'Prueba simultánea', date: new Date('2027-03-05T00:00:00Z'), directorId: personId }, select: { id: true } })
  })
  return { status: (await removal!).status, director: (await db.service.findUniqueOrThrow({ where: { id }, select: { directorId: true } })).directorId }
}

test('unlinking or deleting a person while a service of theirs is being created leaves it without a director', async () => {
  const linked = await create('Prueba Simultánea')
  await call('owner', 'PUT', `/api/platform/people/${linked.id}/churches/church-a`, { ...flags, canDirect: true })
  expect(await removeDuringCreation(`/api/platform/people/${linked.id}/churches/church-a`, 'owner', linked.id)).toEqual({ status: 204, director: null })
  await db.service.deleteMany({ where: { title: 'Prueba simultánea' } })
  await call('owner', 'PUT', `/api/platform/people/${linked.id}/churches/church-a`, { ...flags, canDirect: true })
  expect(await removeDuringCreation(`/api/platform/people/${linked.id}`, 'owner', linked.id)).toEqual({ status: 204, director: null })
})
