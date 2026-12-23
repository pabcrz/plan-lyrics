import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { createApp } from '../src/app.js'
import { connectDatabase } from '../src/database.ts'
import { seedFixtures } from './fixtures.ts'
import { sessionFixture } from './session-fixture.mjs'

const url = process.env.TEST_DATABASE_URL
if (!url || !/^postgresql:\/\/planlyrics_fixture@127\.0\.0\.1:\d+\/plan_lyrics_access_fixture$/.test(url)) throw new Error('Use pnpm test:db')
const db = connectDatabase(url)
const fixture = sessionFixture()
// Thursday 12 Nov 2026, 12:00 in Mexico City.
const api = createApp(fixture.config, db, () => new Date('2026-11-12T18:00:00Z'))
const fixturePeople = { 'person-a': 'Director person-a', 'person-b': 'Director person-b', 'person-no-account': 'Fixture Participant' }
const reset = async () => {
  await db.service.deleteMany()
  await db.churchPerson.updateMany({ data: { canDirect: true, canPreach: true } })
  // Fixture people first (a test may rename them), then everything the tests created.
  for (const [id, name] of Object.entries(fixturePeople)) await db.person.update({ where: { id }, data: { name, phone: null, userId: null } })
  await db.person.deleteMany({ where: { id: { notIn: Object.keys(fixturePeople) }, name: { startsWith: 'Prueba ' } } })
  await db.churchPerson.updateMany({ data: { removedAt: null } })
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
const add = (subject: string | undefined, body: unknown) => call(subject, 'POST', '/api/people', body)

test('lists only the active church people, alphabetically, with the account state', async () => {
  await db.user.update({ where: { id: 'library' }, data: { person: { connect: { id: 'person-a' } } } })
  try {
    const listed = await (await call('member', 'GET', '/api/people')).json()
    expect(listed).toEqual([
      { id: 'person-a', name: 'Director person-a', hasAccount: true, isYou: false, roleIds: [], canDirect: true, canPreach: true, canPlay: false },
      { id: 'person-no-account', name: 'Fixture Participant', hasAccount: false, isYou: false, roleIds: [], canDirect: true, canPreach: true, canPlay: false },
    ])
    expect((await call('b-editor', 'GET', '/api/people').then(r => r.json())).map((p: { id: string }) => p.id)).toEqual(['person-b', 'person-no-account'])
  } finally { await db.person.update({ where: { id: 'person-a' }, data: { userId: null } }) }
  expect((await call(undefined, 'GET', '/api/people')).status).toBe(401)
})

test('an editor and an admin add people without an account; a member cannot', async () => {
  const first = await add('editor', { name: '  Prueba   Uno ', phone: '+525512341234' })
  expect(first.status).toBe(201)
  expect(await first.json()).toMatchObject({ name: 'Prueba Uno', phone: '+525512341234', hasAccount: false })
  expect((await add('admin', { name: 'Prueba Dos' })).status).toBe(201)
  expect((await add('member', { name: 'Prueba Tres' })).status).toBe(403)
  expect((await add(undefined, { name: 'Prueba Tres' })).status).toBe(401)
  const row = await db.person.findFirstOrThrow({ where: { name: 'Prueba Uno' }, include: { churches: true } })
  expect(row.userId).toBeNull()
  expect(row.churches.map(link => link.churchId)).toEqual(['church-a'])
})

test('the church comes from the access, never from the body', async () => {
  expect((await add('editor', { name: 'Prueba Uno', churchId: 'church-b' })).status).toBe(400)
  expect((await add('editor', { name: 'Prueba Uno', userId: 'owner' })).status).toBe(400)
  expect((await add('editor', { name: ' ' })).status).toBe(400)
  expect((await add('editor', { name: 'Prueba Uno', phone: 'llámame' })).status).toBe(400)
  expect(await db.person.count({ where: { name: { startsWith: 'Prueba ' } } })).toBe(0)
})

test('a name that matches an existing person (ignoring case and accents) is not created again', async () => {
  const ok = await add('editor', { name: 'Prueba Pérez' })
  expect(ok.status).toBe(201)
  const dup = await add('admin', { name: '  PRUEBA   perez ' })
  expect(dup.status).toBe(409)
  expect(await dup.json()).toMatchObject({ error: 'Name exists', existing: { name: 'Prueba Pérez' } })
  expect(await db.person.count({ where: { name: { startsWith: 'Prueba ' } } })).toBe(1)
  // Phone never disambiguates; completing the name does.
  expect((await add('editor', { name: 'Prueba Pérez', phone: '+529999999999' })).status).toBe(409)
  expect((await add('editor', { name: 'Prueba Pérez Rodríguez' })).status).toBe(201)
})

test('the same name in another church is offered, not created again, and is added only on request', async () => {
  expect((await add('b-editor', { name: 'Prueba Compartida', email: 'compartida@example.com' })).status).toBe(201)
  const offered = await add('editor', { name: 'prueba compartida' })
  expect(offered.status).toBe(409)
  // Another church's person is never identified by id, nor is any of their data sent.
  expect(await offered.json()).toEqual({ error: 'Name exists', elsewhere: { name: 'Prueba Compartida' } })
  expect(await db.person.count({ where: { name: 'Prueba Compartida' } })).toBe(1)
  expect(await db.churchPerson.count({ where: { churchId: 'church-a', person: { name: 'Prueba Compartida' } } })).toBe(0)
  const added = await add('editor', { name: 'prueba compartida', canDirect: true, reuse: true })
  expect(added.status).toBe(200)
  expect(await added.json()).toMatchObject({ name: 'Prueba Compartida', email: 'compartida@example.com', canDirect: true, canPreach: false, roleIds: [] })
  expect(await db.person.count({ where: { name: 'Prueba Compartida' } })).toBe(1)
  expect(await db.churchPerson.count({ where: { person: { name: 'Prueba Compartida' }, removedAt: null } })).toBe(2)
  // Already in this church: the usual answer, with the id.
  expect(await (await add('editor', { name: 'Prueba Compartida', reuse: true })).json()).toMatchObject({ error: 'Name exists', existing: { name: 'Prueba Compartida' } })
})

test('the e-mail tells people apart: the same one is the same person, a different one allows the same name', async () => {
  expect((await add('b-editor', { name: 'Prueba Correo', email: 'correo@example.com' })).status).toBe(201)
  expect(await (await add('editor', { name: 'Otro Nombre', email: 'CORREO@example.com' })).json()).toEqual({ error: 'Name exists', elsewhere: { name: 'Prueba Correo' } })
  expect((await add('editor', { name: 'Prueba Correo', email: 'distinto@example.com' })).status).toBe(201)
  expect(await db.person.count({ where: { name: 'Prueba Correo' } })).toBe(2)
  expect(await db.person.count({ where: { name: 'Otro Nombre' } })).toBe(0)
})

test('editing a name or an e-mail cannot make a person the same as another, in this church or in another', async () => {
  const mine = await (await add('editor', { name: 'Prueba Uno', email: 'uno@example.com' })).json() as { id: string }
  const second = await (await add('editor', { name: 'Prueba Dos', email: 'dos@example.com' })).json() as { id: string }
  expect((await add('b-editor', { name: 'Prueba Lejana', email: 'lejana@example.com' })).status).toBe(201)
  const patch = (id: string, body: unknown) => call('editor', 'PATCH', `/api/people/${id}`, body)
  const here = await patch(second.id, { email: 'UNO@example.com' })
  expect(here.status).toBe(409)
  expect(await here.json()).toEqual({ error: 'Name exists', existing: { id: mine.id, name: 'Prueba Uno' } })
  const away = await patch(second.id, { email: 'lejana@example.com' })
  expect(away.status).toBe(409)
  expect(await away.json()).toEqual({ error: 'Name exists', elsewhere: { name: 'Prueba Lejana' } })
  // Without an e-mail the name is what counts; with different e-mails the same name is allowed.
  const bare = await (await add('editor', { name: 'Prueba Tres' })).json() as { id: string }
  expect((await patch(bare.id, { name: 'Prueba Lejana' })).status).toBe(409)
  expect((await patch(second.id, { name: 'Prueba Lejana' })).status).toBe(200)
  expect((await patch(second.id, { email: 'nueva@example.com' })).status).toBe(200)
  expect((await patch(second.id, { name: 'Prueba Lejana', phone: '+525550100000' })).status).toBe(200)
  expect(await db.person.findUniqueOrThrow({ where: { id: second.id } })).toMatchObject({ name: 'Prueba Lejana', email: 'nueva@example.com' })
})

test('adding a person who left this church brings the link back without roles', async () => {
  const first = await (await add('editor', { name: 'Prueba Regreso', canPlay: true })).json() as { id: string }
  expect((await call('admin', 'DELETE', `/api/people/${first.id}`)).status).toBe(204)
  const back = await add('editor', { name: 'Prueba Regreso', canDirect: true, reuse: true })
  expect(back.status).toBe(200)
  expect(await back.json()).toMatchObject({ id: first.id, canDirect: true, canPlay: false })
  expect(await db.person.count({ where: { name: 'Prueba Regreso' } })).toBe(1)
})

test('reads one person with account state, upcoming services and sharing, hiding other churches', async () => {
  await db.service.create({ data: { churchId: 'church-a', directorId: 'person-no-account', title: 'Culto', date: new Date('2026-11-20T00:00:00Z'), status: 'PUBLISHED' } })
  await db.service.create({ data: { churchId: 'church-a', directorId: 'person-no-account', title: 'Pasado', date: new Date('2026-11-06T00:00:00Z'), status: 'PUBLISHED' } })
  const shared = await (await call('member', 'GET', '/api/people/person-no-account')).json()
  expect(shared).toEqual({ id: 'person-no-account', name: 'Fixture Participant', phone: null, email: null, roleIds: [], canDirect: true, canPreach: true, canPlay: false, availableDays: [], hasAccount: false, isYou: false, sharedWithOtherChurches: true, upcomingServices: 0, upcomingAssignments: 0 })
  expect((await (await call('editor', 'GET', '/api/people/person-no-account')).json()).upcomingServices).toBe(1)
  const own = await (await call('member', 'GET', '/api/people/person-a')).json()
  expect(own).toMatchObject({ sharedWithOtherChurches: false, upcomingServices: 0 })
  expect((await call('member', 'GET', '/api/people/person-b')).status).toBe(404)
  expect((await call('member', 'GET', '/api/people/missing')).status).toBe(404)
})

test('personal data is general: a shared person is edited from either church and both see it', async () => {
  const edited = await call('editor', 'PATCH', '/api/people/person-no-account', { name: 'Prueba Compartido', phone: '+525550100000' })
  expect(edited.status).toBe(200)
  expect(await edited.json()).toMatchObject({ name: 'Prueba Compartido', phone: '+525550100000' })
  expect((await call('b-editor', 'GET', '/api/people/person-no-account').then(r => r.json())).phone).toBe('+525550100000')
  expect((await call('b-editor', 'PATCH', '/api/people/person-no-account', { phone: null })).status).toBe(200)
  expect((await call('editor', 'GET', '/api/people/person-no-account').then(r => r.json())).phone).toBeNull()
})

test('editing never reaches a person of another church, church data or the account link', async () => {
  expect((await call('editor', 'PATCH', '/api/people/person-b', { name: 'Prueba Intruso' })).status).toBe(404)
  expect((await db.person.findUniqueOrThrow({ where: { id: 'person-b' } })).name).toBe('Director person-b')
  for (const extra of [{ churchId: 'church-b' }, { userId: 'owner' }, { roles: ['x'] }]) {
    expect((await call('admin', 'PATCH', '/api/people/person-a', { name: 'Prueba X', ...extra })).status).toBe(400)
  }
  expect((await call('admin', 'PATCH', '/api/people/person-a', {})).status).toBe(400)
  expect((await call('member', 'PATCH', '/api/people/person-a', { name: 'Prueba X' })).status).toBe(403)
  expect(await db.churchPerson.count({ where: { personId: 'person-a' } })).toBe(1)
  expect((await db.person.findUniqueOrThrow({ where: { id: 'person-a' } })).userId).toBeNull()
})

test('renaming to the name of another person of the church is refused; keeping or recasing your own is fine', async () => {
  const clash = await call('editor', 'PATCH', '/api/people/person-a', { name: 'fixture participant' })
  expect(clash.status).toBe(409)
  expect(await clash.json()).toMatchObject({ existing: { id: 'person-no-account' } })
  expect((await call('editor', 'PATCH', '/api/people/person-a', { name: 'DIRECTOR PERSON-A' })).status).toBe(200)
})

test('only the administrator removes a person; the person and past services stay, and lists and directors exclude them', async () => {
  await db.service.create({ data: { churchId: 'church-a', directorId: 'person-a', title: 'Pasado', date: new Date('2026-11-06T00:00:00Z'), status: 'COMPLETED' } })
  expect((await call('editor', 'DELETE', '/api/people/person-a')).status).toBe(403)
  expect((await call('member', 'DELETE', '/api/people/person-a')).status).toBe(403)
  expect((await call('admin', 'DELETE', '/api/people/person-b')).status).toBe(404)
  expect((await call('admin', 'DELETE', '/api/people/person-a')).status).toBe(204)
  expect((await call('admin', 'DELETE', '/api/people/person-a')).status).toBe(404)
  expect(await db.person.count({ where: { id: 'person-a' } })).toBe(1)
  expect((await call('member', 'GET', '/api/people').then(r => r.json())).map((p: { id: string }) => p.id)).toEqual(['person-no-account'])
  expect((await call('member', 'GET', '/api/people/person-a')).status).toBe(404)
  const past = await (await call('editor', 'GET', '/api/services?month=2026-11')).json()
  expect(past[0].director).toEqual({ id: 'person-a', name: 'Director person-a' })
  const again = await call('editor', 'POST', '/api/services', { title: 'Nuevo', date: '2026-11-27', status: 'DRAFT', directorId: 'person-a' })
  expect(again.status).toBe(400)
})

test('removing from one church keeps the shared person in the other', async () => {
  expect((await call('admin', 'DELETE', '/api/people/person-no-account')).status).toBe(204)
  expect((await call('b-editor', 'GET', '/api/people/person-no-account').then(r => r.json()))).toMatchObject({ name: 'Fixture Participant', sharedWithOtherChurches: false })
  expect((await call('member', 'GET', '/api/people/person-no-account')).status).toBe(404)
})

test('a person with upcoming services can be removed; the count tells the administrator beforehand', async () => {
  await db.service.create({ data: { churchId: 'church-a', directorId: 'person-a', title: 'Futuro', date: new Date('2026-11-27T00:00:00Z'), status: 'PUBLISHED' } })
  expect((await call('admin', 'GET', '/api/people/person-a').then(r => r.json())).upcomingServices).toBe(1)
  expect((await call('admin', 'DELETE', '/api/people/person-a')).status).toBe(204)
  // The service stays, without director.
  expect(await db.service.count({ where: { title: 'Futuro', directorId: null } })).toBe(1)
})

test('removing a person leaves their assignments pending from today on and keeps the past ones', async () => {
  const role = await db.musicalRole.create({ data: { churchId: 'church-a', name: 'Prueba Guitarra', nameKey: 'prueba guitarra' }, select: { id: true, name: true } })
  const mk = (title: string, date: string) => db.service.create({ data: { churchId: 'church-a', directorId: 'person-a', title, date: new Date(`${date}T00:00:00Z`), status: 'PUBLISHED' } })
  const [past, today, ahead] = [await mk('Pasado', '2026-11-06'), await mk('Hoy', '2026-11-12'), await mk('Futuro', '2026-11-27')]
  for (const service of [past, today, ahead]) await db.assignment.create({ data: { churchId: 'church-a', serviceId: service.id, roleId: role.id, roleName: role.name, personId: 'person-no-account', source: 'MANUAL' } })
  expect((await call('admin', 'GET', '/api/people/person-no-account').then(r => r.json())).upcomingAssignments).toBe(2)
  expect((await call('admin', 'DELETE', '/api/people/person-no-account')).status).toBe(204)
  const rows = await db.assignment.findMany({ where: { churchId: 'church-a' }, orderBy: { service: { date: 'asc' } }, select: { personId: true, pending: true, roleName: true } })
  expect(rows).toEqual([
    { personId: 'person-no-account', pending: null, roleName: role.name },
    { personId: null, pending: 'PERSON_REMOVED', roleName: role.name },
    { personId: null, pending: 'PERSON_REMOVED', roleName: role.name },
  ])
  await db.musicalRole.delete({ where: { id: role.id } })
})

test('removing a person also leaves them without directing or preaching the services from today on', async () => {
  const mk = (title: string, date: string) => db.service.create({ data: { churchId: 'church-a', directorId: 'person-no-account', title, date: new Date(`${date}T00:00:00Z`), status: 'PUBLISHED' } })
  const [past, ahead] = [await mk('Pasado', '2026-11-06'), await mk('Futuro', '2026-11-27')]
  for (const service of [past, ahead]) await db.servicePreaching.create({ data: { churchId: 'church-a', serviceId: service.id, preacherId: 'person-no-account' } })
  expect((await call('admin', 'GET', '/api/people/person-no-account').then(r => r.json())).upcomingAssignments).toBe(1)
  expect((await call('admin', 'DELETE', '/api/people/person-no-account')).status).toBe(204)
  const rows = await db.service.findMany({ where: { churchId: 'church-a' }, orderBy: { date: 'asc' }, select: { directorId: true, preaching: { select: { preacherId: true } } } })
  expect(rows).toEqual([
    { directorId: 'person-no-account', preaching: { preacherId: 'person-no-account' } },
    { directorId: null, preaching: { preacherId: null } },
  ])
})

test('the roles of a person select who the pickers offer, and are set by editors on this church only', async () => {
  const created = await (await call('editor', 'POST', '/api/people', { name: 'Prueba Roles', canPreach: true })).json()
  expect(created).toMatchObject({ canDirect: false, canPreach: true })
  const ids = async (query: string) => (await (await call('member', 'GET', `/api/people${query}`)).json()).map((p: { id: string }) => p.id)
  expect(await ids('?role=preach')).toContain(created.id)
  expect(await ids('?role=direct')).not.toContain(created.id)
  expect(await ids('')).toContain(created.id)
  expect((await call('member', 'GET', '/api/people?role=bass')).status).toBe(400)
  expect((await call('member', 'PATCH', `/api/people/${created.id}`, { canDirect: true })).status).toBe(403)
  const patched = await call('editor', 'PATCH', `/api/people/${created.id}`, { canDirect: true, canPreach: false })
  expect(await patched.json()).toMatchObject({ name: 'Prueba Roles', canDirect: true, canPreach: false })
  expect(await ids('?role=preach')).not.toContain(created.id)
  expect(await ids('?role=direct')).toContain(created.id)
  expect((await call('editor', 'PATCH', `/api/people/${created.id}`, {})).status).toBe(400)
  expect((await call('editor', 'PATCH', `/api/people/${created.id}`, { canDirect: 'yes' })).status).toBe(400)
  // A person of another church is not reachable through this one.
  expect((await call('editor', 'PATCH', '/api/people/person-b', { canPreach: false })).status).toBe(404)
})

test('a preacher is chosen only among people who preach, but one already saved may stay', async () => {
  await db.church.update({ where: { id: 'church-a' }, data: { usesPreaching: true } })
  try {
    const service = await db.service.create({ data: { churchId: 'church-a', title: 'Predicación', date: new Date('2026-11-20T00:00:00Z'), status: 'DRAFT' } })
    const save = (preacherId: string) => call('editor', 'PUT', `/api/services/${service.id}/preaching`, { preacherId, topic: 'Tema', passages: [], notes: '' })
    await db.churchPerson.update({ where: { churchId_personId: { churchId: 'church-a', personId: 'person-a' } }, data: { canPreach: false } })
    expect((await save('person-a')).status).toBe(400)
    await db.churchPerson.update({ where: { churchId_personId: { churchId: 'church-a', personId: 'person-a' } }, data: { canPreach: true } })
    expect((await save('person-a')).status).toBe(200)
    await db.churchPerson.update({ where: { churchId_personId: { churchId: 'church-a', personId: 'person-a' } }, data: { canPreach: false } })
    expect((await save('person-a')).status).toBe(200)
  } finally { await db.church.update({ where: { id: 'church-a' }, data: { usesPreaching: false } }) }
})

test('only the worship group holds musical roles: the group is chosen per church, the filter lists it, and leaving it takes the roles away', async () => {
  const role = await db.musicalRole.create({ data: { id: 'rol-grupo', churchId: 'church-a', name: 'Rol de prueba grupo', nameKey: 'rol de prueba grupo' } })
  try {
    const roles = (ids: string[]) => call('admin', 'PUT', '/api/people/person-a/roles', { roleIds: ids })
    // Not in the group: no roles (taking them all away is always fine).
    const refused = await roles([role.id])
    expect(refused.status).toBe(409)
    expect(await refused.json()).toEqual({ error: 'Not in worship group' })
    expect((await roles([])).status).toBe(200)
    // The group is a flag of the person in THIS church; editors set it like the other jobs.
    expect(await (await call('editor', 'PATCH', '/api/people/person-a', { canPlay: true })).json()).toMatchObject({ canPlay: true })
    expect((await roles([role.id])).status).toBe(200)
    const listed = async (query = '') => ((await (await call('member', 'GET', `/api/people${query}`)).json()) as Array<{ id: string; canPlay: boolean }>)
    expect((await listed('?role=play')).map(person => person.id)).toEqual(['person-a'])
    expect((await listed()).find(person => person.id === 'person-a')).toMatchObject({ canPlay: true, roleIds: [role.id] })
    expect((await call('member', 'GET', '/api/people?role=otro')).status).toBe(400)
    // Free to leave: the roles go with it.
    expect(await (await call('editor', 'PATCH', '/api/people/person-a', { canPlay: false })).json()).toMatchObject({ canPlay: false, roleIds: [] })
    expect((await listed('?role=play'))).toEqual([])
  } finally {
    await db.musicalRole.deleteMany({ where: { id: 'rol-grupo' } })
    await db.churchPerson.updateMany({ where: { churchId: 'church-a', personId: 'person-a' }, data: { canPlay: false, roleIds: [] } })
  }
})

test('the days a person can go are the church service days: all of them means any day, others are refused, only an editor sets them', async () => {
  const patch = (subject: string, availableDays: unknown) => call(subject, 'PATCH', '/api/people/person-a', { availableDays })
  try {
    expect(await (await patch('editor', [0])).json()).toMatchObject({ availableDays: [0] })
    expect(await (await call('member', 'GET', '/api/people/person-a')).json()).toMatchObject({ availableDays: [0] })
    expect(await (await patch('editor', [5, 0])).json()).toMatchObject({ availableDays: [] })
    expect((await patch('editor', [3])).status).toBe(400)
    expect((await patch('editor', [0, 0])).status).toBe(400)
    expect((await patch('editor', [7])).status).toBe(400)
    expect((await patch('member', [0])).status).toBe(403)
    expect(await (await patch('editor', [])).json()).toMatchObject({ availableDays: [] })
  } finally {
    await db.churchPerson.updateMany({ where: { personId: 'person-a' }, data: { availableDays: [] } })
  }
})

/** Quita a la persona mientras otra operación tiene la iglesia y crea un servicio suyo: quitar espera y ve ese servicio. */
const removeDuringCreation = async (path: string, subject: string, personId: string) => {
  let removal: Promise<Response> | undefined
  const { id } = await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Church" WHERE id = 'church-a' FOR UPDATE`
    removal = Promise.resolve(call(subject, 'DELETE', path))
    await new Promise(done => setTimeout(done, 300))
    return tx.service.create({ data: { churchId: 'church-a', title: 'Prueba simultánea', date: new Date('2026-12-04T00:00:00Z'), directorId: personId }, select: { id: true } })
  })
  return { status: (await removal!).status, director: (await db.service.findUniqueOrThrow({ where: { id }, select: { directorId: true } })).directorId }
}

test('removing a person while a service of theirs is being created does not leave them directing it', async () => {
  expect(await removeDuringCreation('/api/people/person-a', 'admin', 'person-a')).toEqual({ status: 204, director: null })
})
