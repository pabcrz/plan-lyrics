import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { church, mount, people } from '../calendar/test-utils'
import { EditServiceSheet, updateFailure } from './EditServiceSheet'
import { ApiError } from '../calendar/api'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-13T18:00:00Z') }) })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })

const service = { id: 's1', title: 'Domingo 22', date: '2026-11-22', slot: 'SINGLE' as const, time: '10:00', status: 'DRAFT' as const }

function open(reply: { status: number; body?: unknown } = { status: 200, body: {} }, over: Partial<typeof church> = {}, current = service) {
  const calls: Array<{ method: string; url: string; body?: unknown }> = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    if (/\/api\/(services|closed-dates)\?/.test(url)) return new Response('[]', { status: 200 })
    if (url === '/api/people?role=direct') return new Response(JSON.stringify(people), { status: 200 })
    return new Response(reply.status === 204 ? null : JSON.stringify(reply.body ?? {}), { status: reply.status })
  }))
  const onSaved = vi.fn()
  const onDeleted = vi.fn()
  mount(<EditServiceSheet church={{ ...church, ...over }} service={current} directorId="p1" onClose={() => undefined} onSaved={onSaved} onDeleted={onDeleted} />)
  return { calls, onSaved, onDeleted }
}
/** Otra fecha se elige en el calendario; los casos usan días de noviembre de 2026. */
async function moveTo(day: number) {
  fireEvent.click(screen.getByRole('button', { name: /Otra fecha/ }))
  const grid = screen.getByRole('group', { name: 'Días de Noviembre 2026' })
  await waitFor(() => expect(grid.getAttribute('aria-busy')).toBe('false'))
  fireEvent.click(within(grid).getByRole('button', { name: new RegExp(` ${day} de noviembre`) }))
}
const patches = (calls: Array<{ method: string; url: string; body?: unknown }>) => calls.filter((call) => call.method === 'PATCH')

test('there is no status to manage: changing the director leaves the name alone, and only what changed is sent', async () => {
  const { calls, onSaved } = open()
  const save = await screen.findByRole('button', { name: 'Guardar cambios' })
  expect((save as HTMLButtonElement).disabled).toBe(true)
  expect(screen.queryByLabelText('Título')).toBeNull()
  expect(screen.queryByRole('group', { name: 'Estado' })).toBeNull()
  fireEvent.click(await screen.findByRole('button', { name: /Luis Herrera/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  await waitFor(() => expect(onSaved).toHaveBeenCalled())
  expect(patches(calls)).toEqual([{ method: 'PATCH', url: '/api/services/s1', body: { directorId: 'p2' } }])
})

test('the date and an empty hour are sent, and the name follows the new date; the slot only appears on a double Sunday', async () => {
  const { calls, onSaved } = open({ status: 200, body: {} }, { sundayDouble: true })
  expect(await screen.findByRole('group', { name: 'Franja' })).toBeTruthy()
  await moveTo(27)
  expect(screen.queryByRole('group', { name: 'Franja' })).toBeNull()
  // La hora se elige con la rueda, como al crear.
  expect(document.querySelector('input[type="time"], input[type="date"]')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Hora de inicio: 10:00 a.m.' }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Hora de inicio' })).getByRole('button', { name: 'Sin hora fija' }))
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  await waitFor(() => expect(onSaved).toHaveBeenCalled())
  expect(patches(calls)[0]?.body).toEqual({ title: 'Viernes 27', date: '2026-11-27', time: null })
})

test('the date is chosen as when creating: the service days of the church, with any other date behind «Otra fecha»', async () => {
  const { calls, onSaved } = open()
  expect(await screen.findByRole('button', { name: /Dom 22.*Fecha actual/i })).toBeTruthy()
  expect(screen.queryByRole('group', { name: /Días de/ })).toBeNull()
  expect(screen.queryByDisplayValue('2026-11-22')).toBeNull()
  const friday = screen.getByRole('button', { name: /Vie 20/i })
  await waitFor(() => expect((friday as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(friday)
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  await waitFor(() => expect(onSaved).toHaveBeenCalled())
  expect(patches(calls)[0]?.body).toEqual({ title: 'Viernes 20', date: '2026-11-20' })
})

test('a special name can be added, survives a date change, and removing it brings the generated one back', async () => {
  const added = open()
  fireEvent.change(await screen.findByLabelText('Nombre especial'), { target: { value: ' Santa Cena ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  await waitFor(() => expect(added.onSaved).toHaveBeenCalled())
  expect(patches(added.calls)[0]?.body).toEqual({ title: 'Santa Cena' })
  cleanup()
  const moved = open({ status: 200, body: {} }, {}, { ...service, title: 'Santa Cena' })
  expect((await screen.findByLabelText('Nombre especial') as HTMLInputElement).value).toBe('Santa Cena')
  await moveTo(27)
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  await waitFor(() => expect(moved.onSaved).toHaveBeenCalled())
  expect(patches(moved.calls)[0]?.body).toEqual({ date: '2026-11-27' })
  cleanup()
  const removed = open({ status: 200, body: {} }, {}, { ...service, title: 'Santa Cena' })
  fireEvent.change(await screen.findByLabelText('Nombre especial'), { target: { value: '' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  await waitFor(() => expect(removed.onSaved).toHaveBeenCalled())
  expect(patches(removed.calls)[0]?.body).toEqual({ title: 'Domingo 22' })
})

test('a service cancelled before can be reactivated, which is the only status left to manage', async () => {
  const { calls, onSaved } = open({ status: 200, body: {} }, {}, { ...service, status: 'CANCELLED' as never })
  fireEvent.click(await screen.findByRole('button', { name: 'Reactivar servicio' }))
  await waitFor(() => expect(onSaved).toHaveBeenCalled())
  expect(patches(calls)).toEqual([{ method: 'PATCH', url: '/api/services/s1', body: { status: 'PUBLISHED' } }])
})

test('a refused change explains why and keeps the sheet open', async () => {
  const { onSaved } = open({ status: 409, body: { error: 'Date closed' } })
  await screen.findByRole('button', { name: /Otra fecha/ })
  await moveTo(27)
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  expect((await screen.findByRole('alert')).textContent).toContain('No hay culto')
  expect(onSaved).not.toHaveBeenCalled()
})

test('every refusal the server can give has its own message', () => {
  const text = (status: number, code: string) => updateFailure(new ApiError(status, code))
  expect(text(400, 'Date in the past')).toContain('fecha pasada')
  expect(text(409, 'Date full')).toContain('máximo')
  expect(text(409, 'Combination not allowed')).toContain('no puede dirigir')
  expect(text(403, 'Forbidden')).toContain('permiso')
  expect(text(404, 'Not found')).toContain('ya no existe')
})

test('deleting asks for confirmation first, then removes the service', async () => {
  const { calls, onDeleted } = open({ status: 204 })
  fireEvent.click(await screen.findByRole('button', { name: 'Eliminar servicio' }))
  expect(calls.some((call) => call.method === 'DELETE')).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Sí, eliminar servicio' }))
  await waitFor(() => expect(onDeleted).toHaveBeenCalled())
  expect(calls.filter((call) => call.method === 'DELETE')).toEqual([{ method: 'DELETE', url: '/api/services/s1', body: undefined }])
})

test('a refused deletion explains why and does not leave the page', async () => {
  const { onDeleted } = open({ status: 403, body: { error: 'Forbidden' } })
  fireEvent.click(await screen.findByRole('button', { name: 'Eliminar servicio' }))
  fireEvent.click(screen.getByRole('button', { name: 'Sí, eliminar servicio' }))
  await waitFor(() => expect(screen.getAllByRole('alert').map((a) => a.textContent).join(' ')).toContain('No tienes permiso para eliminar'))
  expect(onDeleted).not.toHaveBeenCalled()
})

test('Escape on the time wheel closes only the wheel, not the service sheet', async () => {
  open()
  fireEvent.click(await screen.findByRole('button', { name: 'Hora de inicio: 10:00 a.m.' }))
  expect(screen.getByRole('dialog', { name: 'Hora de inicio' })).toBeTruthy()
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.queryByRole('dialog', { name: 'Hora de inicio' })).toBeNull()
  expect(screen.getByRole('dialog', { name: 'Editar servicio' })).toBeTruthy()
})
