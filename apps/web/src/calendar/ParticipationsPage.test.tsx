import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ParticipationsPage, RoleParticipationPage } from './ParticipationsPage'
import type { RoleParticipation, Who } from './participations-api'
import { church, detail, mount, stubApi } from './test-utils'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))

// Viernes 13 de noviembre de 2026, mediodía en Ciudad de México.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-13T18:00:00Z') }) })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })

const [ana, luis, pedro, juan]: Who[] = [{ id: 'p1', name: 'Ana Ramírez' }, { id: 'p2', name: 'Luis Herrera' }, { id: 'p3', name: 'Pedro Castillo' }, { id: 'p4', name: 'Juan Pérez' }]
const directory = [ana, luis, pedro, juan].map((person) => detail(person))
const role = (id: string, name: string, over: Partial<RoleParticipation> = {}): RoleParticipation => ({ roleId: id, name, takeTurns: false, onePerService: false, team: [], preview: [], ...over })
const voices = role('r-voices', 'Voces', {
  team: [ana, luis],
  preview: [{ date: '2026-11-13', slot: 'SINGLE', people: [ana, luis] }, { date: '2026-11-15', slot: 'SINGLE', people: [] }],
})
const all = [role('r-drums', 'Batería', { team: [juan, pedro], takeTurns: true }), role('r-guitar', 'Guitarra', { team: [pedro] }), role('r-piano', 'Piano'), voices]

const pages = (path: string) => mount(
  <Routes>
    <Route path="/participaciones" element={<ParticipationsPage />} />
    <Route path="/participaciones/:roleId" element={<RoleParticipationPage />} />
  </Routes>, path)
const puts = (calls: ReturnType<typeof stubApi>) => calls.filter((call) => call.init?.method === 'PUT' && call.url.startsWith('/api/role-participations/')).map((call) => JSON.parse(String(call.init?.body)))

test('the list shows every role alphabetically with what is configured and what is not', async () => {
  stubApi({ participations: all, directory })
  pages('/participaciones')
  const list = await screen.findByRole('list', { name: 'Roles' })
  const rows = within(list).getAllByRole('listitem').map((item) => item.textContent)
  expect(rows).toEqual(['BateríaSe turnan: Juan, Pedro', 'GuitarraSiempre: Pedro', 'PianoSin equipo', 'VocesVan todos: Ana, Luis'])
  expect(screen.getByText(/Cantar mientras toca piano o guitarra no requiere asignarla también a voces/)).toBeTruthy()
  expect(screen.getByText(/salvo las combinaciones que la iglesia no permite/)).toBeTruthy()
})

test('choosing a role opens its configuration', async () => {
  stubApi({ participations: all, directory })
  pages('/participaciones')
  fireEvent.click(await screen.findByRole('button', { name: /^Guitarra/ }))
  expect(await screen.findByRole('heading', { name: 'Guitarra' })).toBeTruthy()
  expect(screen.getByText('Pedro Castillo entra en todos los servicios nuevos.')).toBeTruthy()
})

test('adding a role from the list creates it and lists it', async () => {
  const calls = stubApi({ participations: all, directory })
  pages('/participaciones')
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar rol' }))
  const sheet = within(screen.getByRole('dialog', { name: 'Nuevo rol' }))
  fireEvent.change(sheet.getByLabelText('Nombre del rol'), { target: { value: 'Bajo' } })
  fireEvent.click(sheet.getByRole('button', { name: 'Agregar rol' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(JSON.parse(String(calls.find((call) => call.url === '/api/roles' && call.init?.method === 'POST')?.init?.body))).toEqual({ name: 'Bajo' })
})

test('the church administrator is the only one offered the new role button', async () => {
  stubApi({ participations: all, directory, church: { ...church, canConfigure: false } })
  pages('/participaciones')
  await screen.findByRole('list', { name: 'Roles' })
  expect(screen.queryByRole('button', { name: 'Agregar rol' })).toBeNull()
})

test('a team of two or more chooses between going all and taking turns', async () => {
  const calls = stubApi({ participations: [voices], directory })
  pages('/participaciones/r-voices')
  const choice = within(await screen.findByRole('group', { name: 'En cada servicio' }))
  expect(choice.getByRole('button', { name: 'Van todos' }).getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(choice.getByRole('button', { name: 'Se turnan' }))
  await waitFor(() => expect(puts(calls)).toEqual([{ takeTurns: true }]))
  await waitFor(() => expect(choice.getByRole('button', { name: 'Se turnan' }).getAttribute('aria-pressed')).toBe('true'))
})

test('a role limited to one person per service takes turns and no longer offers «Van todos»', async () => {
  const calls = stubApi({ participations: [voices], directory })
  pages('/participaciones/r-voices')
  const limit = await screen.findByRole('switch', { name: /Una sola persona por servicio/ })
  expect(limit.getAttribute('aria-checked')).toBe('false')
  fireEvent.click(limit)
  await waitFor(() => expect(puts(calls)).toEqual([{ takeTurns: false, onePerService: true }]))
  await waitFor(() => expect(screen.queryByRole('group', { name: 'En cada servicio' })).toBeNull())
})

test('with a single person there is nothing to choose: they are always assigned', async () => {
  stubApi({ participations: all, directory })
  pages('/participaciones/r-guitar')
  expect(await screen.findByText('Pedro Castillo entra en todos los servicios nuevos.')).toBeTruthy()
  expect(screen.queryByRole('group', { name: 'En cada servicio' })).toBeNull()
})

test('the preview lists who would be assigned, without touching existing services', async () => {
  stubApi({ participations: [voices], directory })
  pages('/participaciones/r-voices')
  const rows = within(await screen.findByRole('list', { name: 'Próximos servicios' })).getAllByRole('listitem').map((item) => item.textContent)
  expect(rows[0]).toContain('Ana Ramírez, Luis Herrera')
  expect(rows[1]).toContain('Sin asignar')
  expect(screen.getByText('Así quedaría este rol. No cambia los servicios que ya existen.')).toBeTruthy()
})

test('a member does not see the participations, and nothing is asked to the server', async () => {
  const calls = stubApi({ participations: [voices], directory, church: { ...church, canEdit: false, canConfigure: false } })
  pages('/participaciones/r-voices')
  expect(await screen.findByText('Solo quien edita los servicios ve las participaciones y la rotación.')).toBeTruthy()
  expect(screen.queryByText('Luis Herrera')).toBeNull()
  expect(calls.some((call) => call.url.includes('role-participations'))).toBe(false)
})

test('a change the server refuses explains it and leaves the role as it was', async () => {
  stubApi({ participations: [voices], directory, saveParticipation: () => ({ status: 400, body: { error: 'Invalid request' } }) })
  pages('/participaciones/r-voices')
  fireEvent.click(await screen.findByRole('button', { name: 'Se turnan' }))
  expect((await screen.findByRole('alert')).textContent).toContain('No se pudo guardar el cambio')
  expect(screen.getByRole('button', { name: 'Van todos' }).getAttribute('aria-pressed')).toBe('true')
})

test('deleting a role with services ahead warns first and only then leaves their assignments pending', async () => {
  const calls = stubApi({ participations: [voices], directory, futureServices: { 'r-voices': 2 } })
  pages('/participaciones/r-voices')
  fireEvent.click(await screen.findByRole('button', { name: 'Eliminar rol' }))
  fireEvent.click(within(screen.getByRole('dialog', { name: '¿Quitar el rol Voces?' })).getByRole('button', { name: 'Quitar rol' }))
  const warned = within(await screen.findByRole('dialog', { name: '¿Quitar el rol Voces?' }))
  expect(await warned.findByText('2 servicios próximos tienen asignaciones de Voces')).toBeTruthy()
  expect(warned.getByText(/quedan pendientes, sin persona/)).toBeTruthy()
  expect(warned.getByText(/Los servicios pasados conservan su registro/)).toBeTruthy()
  const deletes = () => calls.filter((call) => call.init?.method === 'DELETE').map((call) => call.url)
  expect(deletes()).toEqual(['/api/roles/r-voices'])
  fireEvent.click(warned.getByRole('button', { name: 'Quitar y dejar pendientes' }))
  await waitFor(() => expect(deletes()).toEqual(['/api/roles/r-voices', '/api/roles/r-voices?confirm=future-assignments']))
})

test('deleting a role with nothing ahead needs a single confirmation', async () => {
  const calls = stubApi({ participations: all, directory })
  pages('/participaciones/r-piano')
  fireEvent.click(await screen.findByRole('button', { name: 'Eliminar rol' }))
  fireEvent.click(within(screen.getByRole('dialog', { name: '¿Quitar el rol Piano?' })).getByRole('button', { name: 'Quitar rol' }))
  await waitFor(() => expect(calls.filter((call) => call.init?.method === 'DELETE').map((call) => call.url)).toEqual(['/api/roles/r-piano']))
})

test('a role that does not exist says so', async () => {
  stubApi({ participations: all, directory })
  pages('/participaciones/r-nada')
  expect((await screen.findByRole('alert')).textContent).toBe('Este rol no existe en tu iglesia.')
})

const rolePuts = (calls: ReturnType<typeof stubApi>) => calls.filter((call) => call.init?.method === 'PUT' && /^\/api\/people\/[^/]+\/roles$/.test(call.url))
  .map((call) => ({ person: call.url.split('/')[3], ...(JSON.parse(String(call.init?.body)) as { add?: string[]; remove?: string[] }) }))
const team = [detail({ ...ana, roleIds: ['r-drums'] }), detail({ ...luis, roleIds: ['r-guitar'] })]

test('the team of a role is built from the role: members are listed and anyone else can be added', async () => {
  const calls = stubApi({ participations: [role('r-drums', 'Batería', { team: [ana] })], directory: team })
  pages('/participaciones/r-drums')
  expect(await screen.findByText('1 persona en el equipo de batería.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Administrar equipo' }))
  const sheet = within(await screen.findByRole('dialog', { name: 'Equipo de batería' }))
  expect(within(sheet.getByRole('list', { name: 'Equipo' })).getByText('Ana Ramírez')).toBeTruthy()
  expect(sheet.queryByText('Luis Herrera')).toBeNull()
  fireEvent.click(sheet.getByRole('button', { name: 'Agregar al equipo' }))
  expect(sheet.queryByRole('button', { name: /Ana Ramírez/ })).toBeNull()
  fireEvent.click(sheet.getByRole('button', { name: /Luis Herrera/ }))
  await waitFor(() => expect(rolePuts(calls)).toEqual([{ person: 'p2', add: ['r-drums'] }]))
})

test('anyone can be taken out of the team', async () => {
  const calls = stubApi({ participations: [role('r-drums', 'Batería', { team: [ana] })], directory: team })
  pages('/participaciones/r-drums')
  fireEvent.click(await screen.findByRole('button', { name: 'Administrar equipo' }))
  const sheet = within(await screen.findByRole('dialog', { name: 'Equipo de batería' }))
  fireEvent.click(sheet.getByRole('button', { name: 'Quitar a Ana Ramírez del equipo' }))
  await waitFor(() => expect(rolePuts(calls)).toEqual([{ person: 'p1', remove: ['r-drums'] }]))
})

test('only the administrator manages the team; everyone else just sees how many there are', async () => {
  stubApi({ participations: [role('r-drums', 'Batería', { team: [ana] })], directory: team, church: { ...church, canConfigure: false } })
  pages('/participaciones/r-drums')
  expect(await screen.findByText('1 persona en el equipo de batería.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Administrar equipo' })).toBeNull()
})

test('the team of a role only offers people of the worship group', async () => {
  stubApi({ participations: [role('r-drums', 'Batería')], directory: [detail({ ...ana, roleIds: ['r-drums'], canPlay: true }), detail({ ...luis, roleIds: [], canPlay: true }), detail({ ...pedro, roleIds: [], canPlay: false })] })
  pages('/participaciones/r-drums')
  fireEvent.click(await screen.findByRole('button', { name: 'Administrar equipo' }))
  const sheet = within(await screen.findByRole('dialog', { name: 'Equipo de batería' }))
  fireEvent.click(sheet.getByRole('button', { name: 'Agregar al equipo' }))
  expect(sheet.getByText(/Solo aparecen quienes están en el grupo de alabanza/)).toBeTruthy()
  expect(sheet.getByRole('button', { name: /Luis Herrera/ })).toBeTruthy()
  expect(sheet.queryByRole('button', { name: /Pedro Castillo/ })).toBeNull()
})
