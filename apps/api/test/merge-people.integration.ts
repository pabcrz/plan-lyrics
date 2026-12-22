import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { connectDatabase } from '../src/database.ts'
import { mergePeople } from '../src/merge-people.js'
import { seedFixtures } from './fixtures.ts'

const url = process.env.TEST_DATABASE_URL
if (!url || !/^postgresql:\/\/planlyrics_fixture@127\.0\.0\.1:\d+\/plan_lyrics_access_fixture$/.test(url)) throw new Error('Use pnpm test:db')
const db = connectDatabase(url)

const reset = async () => {
  await db.service.deleteMany()
  await db.musicalRole.deleteMany({ where: { id: 'role-merge' } })
  await db.person.deleteMany({ where: { name: { startsWith: 'fusion ', mode: 'insensitive' } } })
}
beforeAll(async () => { await seedFixtures(db) })
beforeEach(async () => { await reset(); await db.musicalRole.create({ data: { id: 'role-merge', churchId: 'church-a', name: 'Rol fusión', nameKey: 'rol fusion' } }) })
afterAll(async () => { await reset(); await db.$disconnect() })

const at = (days: number) => new Date(Date.UTC(2026, 10, 1 + days))
let tick = 0
// `createdAt` is spaced so «the oldest» is the first one created.
const person = (name: string, churches: string[], over: Record<string, unknown> = {}) =>
  db.person.create({ data: { name, createdAt: at(tick++), churches: { create: churches.map(churchId => ({ churchId })) }, ...over } })
const service = (churchId: string, directorId: string, day: number) => db.service.create({ data: { churchId, directorId, title: 'Servicio fusión', date: at(10 + day) } })
const named = (name: string) => db.person.findMany({ where: { name }, include: { churches: { orderBy: { churchId: 'asc' } } } })

test('merges the same e-mail into the oldest person: services, assignments, churches and rotation follow', async () => {
  const keeper = await person('Fusion Pablo', ['church-a'], { email: 'fusion@example.com' })
  const same = await person('Fusion Pablo C.', ['church-a'], { email: 'FUSION@example.com', phone: '+525550100000' })
  const away = await person('Fusion Pablo', ['church-b'], { email: 'fusion@example.com' })
  await db.churchPerson.update({ where: { churchId_personId: { churchId: 'church-a', personId: same.id } }, data: { canPlay: true, roleIds: ['role-merge'], canDirect: true } })
  const first = await service('church-a', same.id, 0)
  await service('church-b', away.id, 1)
  // Both held the same role of the same service: one assignment stays. The other service only had the duplicate.
  await db.assignment.create({ data: { churchId: 'church-a', serviceId: first.id, roleId: 'role-merge', roleName: 'Rol fusión', personId: keeper.id, source: 'MANUAL' } })
  await db.assignment.create({ data: { churchId: 'church-a', serviceId: first.id, roleId: 'role-merge', roleName: 'Rol fusión', personId: same.id, source: 'MANUAL' } })
  const third = await service('church-a', keeper.id, 2)
  await db.assignment.create({ data: { churchId: 'church-a', serviceId: third.id, roleId: 'role-merge', roleName: 'Rol fusión', personId: same.id, source: 'MANUAL' } })
  await db.rolePlan.create({ data: { roleId: 'role-merge', churchId: 'church-a', habitualIds: [same.id, keeper.id], sequences: { create: { weekday: -1, memberIds: [keeper.id, same.id], nextPersonId: same.id } } } })

  const report = await mergePeople(db, true)

  expect(report.skipped).toEqual([])
  expect(report.merged).toEqual([{ keep: { id: keeper.id, name: 'Fusion Pablo', email: 'fusion@example.com' }, removed: [{ id: same.id, name: 'Fusion Pablo C.', email: 'FUSION@example.com' }, { id: away.id, name: 'Fusion Pablo', email: 'fusion@example.com' }] }])
  expect(await db.person.count({ where: { name: { startsWith: 'Fusion ' } } })).toBe(1)
  const [left] = await named('Fusion Pablo')
  expect(left).toMatchObject({ id: keeper.id, phone: '+525550100000' })
  expect(left!.churches.map(link => link.churchId)).toEqual(['church-a', 'church-b'])
  expect(left!.churches[0]).toMatchObject({ canPlay: true, canDirect: true, roleIds: ['role-merge'] })
  expect((await db.service.findMany({ where: { title: 'Servicio fusión' }, orderBy: { date: 'asc' } })).map(row => row.directorId)).toEqual([keeper.id, keeper.id, keeper.id])
  expect((await db.assignment.findMany()).map(row => row.personId)).toEqual([keeper.id, keeper.id])
  expect(await db.assignment.count({ where: { serviceId: first.id } })).toBe(1)
  expect(await db.rolePlan.findUniqueOrThrow({ where: { roleId: 'role-merge' } })).toMatchObject({ habitualIds: [keeper.id] })
  expect(await db.rotationSequence.findFirstOrThrow({ where: { roleId: 'role-merge' } })).toMatchObject({ memberIds: [keeper.id], nextPersonId: keeper.id })
})

test('a merge that would make someone direct and preach one service is reported and left alone', async () => {
  const one = await person('Fusion Noe', ['church-a'])
  const other = await person('Fusion Noe', ['church-a'])
  const held = await service('church-a', one.id, 9)
  await db.servicePreaching.create({ data: { serviceId: held.id, churchId: 'church-a', preacherId: other.id } })
  const report = await mergePeople(db, true)
  expect(report.skipped.map(group => group.reason)).toEqual(['directs-and-preaches'])
  expect(await db.person.count({ where: { name: 'Fusion Noe' } })).toBe(2)
})

test('one record that already directed and preached a service does not block its merge', async () => {
  const one = await person('Fusion Ivo', ['church-a'])
  await person('Fusion Ivo', ['church-b'])
  const held = await service('church-a', one.id, 10)
  await db.servicePreaching.create({ data: { serviceId: held.id, churchId: 'church-a', preacherId: one.id } })
  expect((await mergePeople(db, true)).skipped).toEqual([])
  expect(await db.person.count({ where: { name: 'Fusion Ivo' } })).toBe(1)
})

test('a dry run reports the same groups and writes nothing', async () => {
  await person('Fusion Ana', ['church-a'])
  await person('fusion ana', ['church-b'])
  const report = await mergePeople(db, false)
  expect(report.merged).toHaveLength(1)
  expect(await db.person.count({ where: { name: { equals: 'fusion ana', mode: 'insensitive' } } })).toBe(2)
})

test('the person with a login is kept even if it is not the oldest', async () => {
  await person('Fusion Luis', ['church-a'])
  const withLogin = await person('Fusion Luis', ['church-b'], { userId: 'member' })
  const report = await mergePeople(db, true)
  expect(report.merged[0]!.keep.id).toBe(withLogin.id)
  expect(await db.person.findUniqueOrThrow({ where: { id: withLogin.id } })).toMatchObject({ userId: 'member' })
  expect(await db.person.count({ where: { name: 'Fusion Luis' } })).toBe(1)
})

test('two logins, and different e-mails behind one name, are reported and left alone', async () => {
  await person('Fusion Rosa', ['church-a'], { userId: 'member' })
  await person('Fusion Rosa', ['church-b'], { userId: 'admin' })
  await person('Fusion Eva', ['church-a'], { email: 'eva1@example.com' })
  await person('Fusion Eva', ['church-b'], { email: 'eva2@example.com' })
  await person('Fusion Eva', ['church-a'])
  const report = await mergePeople(db, true)
  expect(report.merged).toEqual([])
  expect(report.skipped.map(group => group.reason).sort()).toEqual(['ambiguous', 'two-accounts'])
  expect(await db.person.count({ where: { name: { startsWith: 'Fusion ' } } })).toBe(5)
})

test('different e-mails with the same name are two people and nothing is merged', async () => {
  await person('Fusion Mara', ['church-a'], { email: 'mara1@example.com' })
  await person('Fusion Mara', ['church-b'], { email: 'mara2@example.com' })
  expect((await mergePeople(db, true)).merged).toEqual([])
  expect(await db.person.count({ where: { name: 'Fusion Mara' } })).toBe(2)
})
