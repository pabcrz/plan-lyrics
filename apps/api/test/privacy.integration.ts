import { afterAll, beforeAll, expect, test } from 'vitest'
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
const ME = 'person-privacy'
const ids: Record<string, string> = {}

const reset = async () => {
  await db.service.deleteMany()
  await db.song.deleteMany({ where: { authorKey: 'privacidad' } })
  await db.musicalRole.deleteMany({ where: { id: 'role-privacy' } })
  await db.churchPerson.deleteMany({ where: { personId: ME } })
  await db.person.deleteMany({ where: { id: ME } })
}
beforeAll(async () => {
  await seedFixtures(db)
  await reset()
  await db.church.update({ where: { id: 'church-a' }, data: { usesPreaching: true } })
  await db.person.create({ data: { id: ME, name: 'Integrante', userId: 'member', churches: { create: { churchId: 'church-a' } } } })
  await db.musicalRole.create({ data: { id: 'role-privacy', churchId: 'church-a', name: 'Batería privada', nameKey: 'bateria privada' } })
  const song = await db.song.create({ data: { title: 'Canto privado', author: 'Privacidad', titleKey: 'canto privado', authorKey: 'privacidad' } })
  // In each service the member does something else; the rest is held by another person.
  for (const [title, date, praise, preaching, status] of [
    ['pasado ajeno', '2026-11-06', false, false, 'PUBLISHED'],
    ['alabanza', '2026-11-13', true, false, 'PUBLISHED'],
    ['predica', '2026-11-15', false, true, 'PUBLISHED'],
    ['ambas', '2026-11-20', true, true, 'PUBLISHED'],
    ['ajeno', '2026-11-22', false, false, 'PUBLISHED'],
    ['borrador', '2026-11-27', true, true, 'DRAFT'],
  ] as const) {
    const service = await db.service.create({ data: { churchId: 'church-a', title, status, date: new Date(`${date}T00:00:00Z`), directorId: 'person-a' } })
    ids[title] = service.id
    await db.setlistEntry.create({ data: { serviceId: service.id, position: 0, songId: song.id } })
    await db.assignment.create({ data: { churchId: 'church-a', serviceId: service.id, roleId: 'role-privacy', roleName: 'Batería privada', personId: praise ? ME : 'person-a', source: 'MANUAL' } })
    await db.servicePreaching.create({ data: { serviceId: service.id, churchId: 'church-a', topic: `Tema de ${title}`, preacherId: preaching ? ME : 'person-a' } })
  }
})
afterAll(async () => {
  await reset()
  await db.church.update({ where: { id: 'church-a' }, data: { usesPreaching: false } })
  await db.$disconnect()
})

const call = (subject: string, path: string) => api.request(path, { headers: { Authorization: `Bearer ${fixture.token(`fixture-${subject}`)}` } })
const get = async (subject: string, path: string) => (await call(subject, path)).json()
type Item = { title: string; director: unknown; songCount: number; preaching: { topic: string } | null; access?: unknown }
const shown = (items: Item[]) => Object.fromEntries(items.map(item => [item.title, [item.director !== null, item.songCount, item.preaching?.topic ?? null]]))

test('a member only gets the services they take part in, with their side of each', async () => {
  const expected = {
    alabanza: [true, 1, null],
    predica: [true, 0, 'Tema de predica'],
    ambas: [true, 1, 'Tema de ambas'],
  }
  expect(shown((await get('member', '/api/services?month=2026-11')).filter((item: Item) => item.title !== 'pasado ajeno'))).toEqual({ ...expected, borrador: [true, 0, 'Tema de borrador'] })
  expect(shown(await get('member', '/api/me/agenda'))).toEqual(expected)
  const editor = await get('editor', '/api/services?month=2026-11')
  expect(editor).toHaveLength(6)
  expect(editor[0]).not.toHaveProperty('access')
})

test('the screens of a service only carry the side the member takes part in', async () => {
  const detail = async (title: string) => {
    const setlist = await get('member', `/api/services/${ids[title]}/setlist`)
    const team = await get('member', `/api/services/${ids[title]}/assignments`)
    const sermon = await get('member', `/api/services/${ids[title]}/preaching`)
    return { access: setlist.access, songs: setlist.entries.length, team: team.assignments.length, director: team.service.director !== null, topic: sermon.topic, preacher: sermon.preacher !== null }
  }
  expect(await detail('alabanza')).toEqual({ access: { praise: true, preaching: false }, songs: 1, team: 1, director: true, topic: '', preacher: false })
  expect(await detail('predica')).toEqual({ access: { praise: false, preaching: true }, songs: 0, team: 1, director: true, topic: 'Tema de predica', preacher: true })
  expect(await detail('ambas')).toEqual({ access: { praise: true, preaching: true }, songs: 1, team: 1, director: true, topic: 'Tema de ambas', preacher: true })
  // A draft of theirs opens with the team and their own preaching, never with the setlist.
  expect(await detail('borrador')).toEqual({ access: { praise: true, preaching: true }, songs: 0, team: 1, director: true, topic: 'Tema de borrador', preacher: true })
  for (const title of ['ajeno']) {
    for (const part of ['setlist', 'assignments', 'preaching']) expect((await call('member', `/api/services/${ids[title]}/${part}`)).status, `${title} ${part}`).toBe(404)
  }
})

test('the lists across services only count the side the member takes part in', async () => {
  const plan = await get('member', '/api/preaching?month=2026-11')
  expect(plan.map((row: { service: { title: string } }) => row.service.title)).toEqual(['predica', 'ambas', 'borrador'])
  const turns = await get('member', '/api/role-turns?roleId=role-privacy')
  expect(turns.map((turn: { serviceId: string }) => turn.serviceId)).toEqual([ids.alabanza, ids.ambas])
  expect((await get('member', '/api/songs?q=privado'))[0]).toMatchObject({ uses: 0, lastUsed: null })
  expect((await get('editor', '/api/songs?q=privado'))[0]).toMatchObject({ uses: 1, lastUsed: '2026-11-06' })
})

test('contact data and the rotation are only for whoever edits, and for oneself', async () => {
  const phone = '+525512345678'
  await db.person.updateMany({ where: { id: { in: ['person-a', ME] } }, data: { phone, email: 'ficticio@example.com' } })
  try {
    expect(await get('member', '/api/people/person-a')).toMatchObject({ phone: null, email: null, upcomingServices: 0 })
    expect(await get('member', `/api/people/${ME}`)).toMatchObject({ phone, email: 'ficticio@example.com', isYou: true })
    expect(await get('editor', '/api/people/person-a')).toMatchObject({ phone, email: 'ficticio@example.com' })
    expect((await call('member', '/api/role-participations')).status).toBe(403)
    expect((await call('editor', '/api/role-participations')).status).toBe(200)
  } finally {
    await db.person.updateMany({ where: { id: 'person-a' }, data: { phone: null, email: null } })
  }
})

test('leaving a service takes it away, and an account without a person sees none', async () => {
  await db.assignment.deleteMany({ where: { serviceId: ids.alabanza, personId: ME } })
  expect((await call('member', `/api/services/${ids.alabanza}/setlist`)).status).toBe(404)
  // Directing counts as praise.
  await db.service.update({ where: { id: ids.alabanza }, data: { directorId: null } })
  await db.service.update({ where: { id: ids.ajeno }, data: { director: { connect: { churchId_personId: { churchId: 'church-a', personId: ME } } } } })
  expect((await get('member', `/api/services/${ids.ajeno}/setlist`)).access).toEqual({ praise: true, preaching: false })
  await db.person.update({ where: { id: ME }, data: { userId: null } })
  expect(await get('member', '/api/services?month=2026-11')).toEqual([])
  expect(await get('member', '/api/me/agenda')).toEqual([])
})
