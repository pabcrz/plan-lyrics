import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ServiceFormPage } from './ServiceFormPage'
import { church, detail, mount, service, stubApi } from './test-utils'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))

// Jueves 12 de noviembre de 2026: las próximas fechas son vie 13, dom 15, vie 20 y dom 22.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-12T18:00:00Z') }) })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })

const form = () => mount(
  <Routes><Route path="/servicios/nuevo" element={<ServiceFormPage />} /><Route path="/" element={<p>Calendario</p>} /></Routes>,
  '/servicios/nuevo',
)
// Las fechas se habilitan cuando llegan los servicios del mes (para marcar las ocupadas).
const date = async (name: RegExp) => {
  const button = await screen.findByRole('button', { name })
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false))
  return button
}
const posted = (calls: ReturnType<typeof stubApi>) => calls.filter((call) => call.init?.method === 'POST')

test('offers the habitual dates with their hour and preloads the hour for the chosen one, with no title to fill', async () => {
  stubApi({})
  form()
  expect(await date(/vie 13 nov\s*7:30 p\.m\./)).toBeTruthy()
  expect(screen.getByRole('button', { name: /dom 15 nov\s*10:00 a\.m\./ })).toBeTruthy()
  fireEvent.click(await date(/vie 13 nov/))
  expect(screen.queryByLabelText('Título')).toBeNull()
  expect(screen.queryByRole('group', { name: 'Estado' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Hora de inicio: 7:30 p.m.' })).toBeTruthy()
})

test('a full date is disabled and labelled, and a special date has no preloaded hour', async () => {
  stubApi({ services: [service({ date: '2026-11-13' })] })
  form()
  const busy = await screen.findByRole('button', { name: /vie 13 nov\s*Completo/ })
  expect((busy as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: /Otra fecha/ }))
  fireEvent.change(screen.getByLabelText('Día del servicio'), { target: { value: '2026-11-17' } })
  expect(screen.getByRole('button', { name: 'Hora de inicio: Sin hora fija' })).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Día del servicio'), { target: { value: '2026-11-13' } })
  expect(await screen.findByText('Fecha completa')).toBeTruthy()
  expect((screen.getByRole('button', { name: 'Crear servicio' }) as HTMLButtonElement).disabled).toBe(true)
})

test('does not create without a director and shows the error beside the field', async () => {
  const calls = stubApi({})
  form()
  fireEvent.click(await date(/vie 13 nov/))
  fireEvent.click(screen.getByRole('button', { name: 'Crear servicio' }))
  expect(await screen.findByText('Elige quién dirige el servicio.')).toBeTruthy()
  expect(posted(calls)).toHaveLength(0)
})

test('an optional special name replaces the generated one', async () => {
  const calls = stubApi({})
  form()
  fireEvent.click(await date(/vie 13 nov/))
  fireEvent.change(screen.getByLabelText('Nombre especial'), { target: { value: 'Santa Cena' } })
  const director = screen.getByRole('combobox', { name: /Dirección/ })
  fireEvent.focus(director)
  fireEvent.change(director, { target: { value: 'luis' } })
  fireEvent.click(await screen.findByRole('option', { name: /Luis Herrera/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Crear servicio' }))
  expect(await screen.findByText('Calendario')).toBeTruthy()
  expect(JSON.parse(posted(calls)[0].init!.body as string)).toMatchObject({ title: 'Santa Cena' })
})

test('creates the service for the active church with the chosen director and returns to the calendar', async () => {
  const calls = stubApi({})
  form()
  fireEvent.click(await date(/vie 13 nov/))
  const director = screen.getByRole('combobox', { name: /Dirección/ })
  fireEvent.focus(director)
  fireEvent.change(director, { target: { value: 'luis' } })
  fireEvent.click(await screen.findByRole('option', { name: /Luis Herrera/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Crear servicio' }))
  expect(await screen.findByText('Calendario')).toBeTruthy()
  const [call] = posted(calls)
  expect(JSON.parse(call.init!.body as string)).toEqual({ title: 'Viernes 13', date: '2026-11-13', directorId: 'p2', time: '19:30' })
})

test('a double Sunday asks for the slot, disables the taken one and bounds the hour to it', async () => {
  const calls = stubApi({ church: { ...church, sundayDouble: true, days: [
    { weekday: 0, slot: 'MORNING', time: '09:00', title: 'Culto de la mañana' },
    { weekday: 0, slot: 'AFTERNOON', time: '17:00', title: 'Culto de la tarde' },
  ] }, services: [service({ id: 'm', date: '2026-11-15', slot: 'MORNING', time: '09:00' })] })
  form()
  fireEvent.click(await date(/dom 15 nov/))
  const group = screen.getByRole('group', { name: 'Franja del domingo' })
  expect((within(group).getByRole('button', { name: /Mañana/ }) as HTMLButtonElement).disabled).toBe(true)
  expect(within(group).getByRole('button', { name: /Tarde/ }).getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(screen.getByRole('button', { name: 'Hora de inicio: 5:00 p.m.' }))
  const wheel = await screen.findByRole('group', { name: 'Hora' })
  expect(within(wheel).queryByRole('option', { name: 'a.m.' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Listo' }))
  const director = screen.getByRole('combobox', { name: /Dirección/ })
  fireEvent.focus(director)
  fireEvent.change(director, { target: { value: 'ana' } })
  fireEvent.click(await screen.findByRole('option', { name: /Ana Ramírez/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Crear servicio' }))
  await waitFor(() => expect(posted(calls)).toHaveLength(1))
  expect(JSON.parse(posted(calls)[0].init!.body as string)).toMatchObject({ date: '2026-11-15', slot: 'AFTERNOON', time: '17:00' })
})

test('shows the server rejection when the date filled up meanwhile', async () => {
  stubApi({ post: () => ({ status: 409, body: { error: 'Date full' } }) })
  form()
  fireEvent.click(await date(/vie 13 nov/))
  const director = screen.getByRole('combobox', { name: /Dirección/ })
  fireEvent.focus(director)
  fireEvent.change(director, { target: { value: 'ana' } })
  fireEvent.click(await screen.findByRole('option', { name: /Ana/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Crear servicio' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Esa fecha ya está completa')
})

test('members who can only read see a notice instead of the form', async () => {
  stubApi({ church: { ...church, canEdit: false } })
  form()
  expect(await screen.findByText('Solo lectura')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Crear servicio' })).toBeNull()
})

test('a past date is refused in «Otra fecha» and cannot be submitted; today is allowed', async () => {
  const calls = stubApi({})
  form()
  fireEvent.click(await date(/Otra fecha/))
  const day = screen.getByLabelText('Día del servicio') as HTMLInputElement
  expect(day.min).toBe('2026-11-12')
  fireEvent.change(day, { target: { value: '2026-11-11' } })
  expect(await screen.findByText('No se pueden crear servicios en fechas pasadas.')).toBeTruthy()
  expect((screen.getByRole('button', { name: 'Crear servicio' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.change(day, { target: { value: '2026-11-12' } })
  expect(screen.queryByText('No se pueden crear servicios en fechas pasadas.')).toBeNull()
  expect((screen.getByRole('button', { name: 'Crear servicio' }) as HTMLButtonElement).disabled).toBe(false)
  expect(calls.filter((call) => call.init?.method === 'POST')).toHaveLength(0)
})

test('a closed date is shown unavailable with «No hay culto» and cannot be chosen', async () => {
  const calls = stubApi({ closed: [{ date: '2026-11-13', reason: 'Feriado' }] })
  form()
  const closed = await screen.findByRole('button', { name: /vie 13 nov\s*No hay culto/ })
  expect((closed as HTMLButtonElement).disabled).toBe(true)
  expect((screen.getByRole('button', { name: /dom 15 nov/ }) as HTMLButtonElement).disabled).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: /Otra fecha/ }))
  fireEvent.change(screen.getByLabelText('Día del servicio'), { target: { value: '2026-11-13' } })
  expect(await screen.findByText('No hay culto', { selector: 'b' })).toBeTruthy()
  expect((screen.getByRole('button', { name: 'Crear servicio' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.submit(screen.getByRole('button', { name: 'Crear servicio' }).closest('form')!)
  expect(posted(calls)).toHaveLength(0)
})

test('shows the server rejection when the date was marked «No hay culto» meanwhile', async () => {
  stubApi({ post: () => ({ status: 409, body: { error: 'Date closed' } }) })
  form()
  fireEvent.click(await date(/vie 13 nov/))
  const director = screen.getByRole('combobox', { name: /Dirección/ })
  fireEvent.focus(director)
  fireEvent.change(director, { target: { value: 'ana' } })
  fireEvent.click(await screen.findByRole('option', { name: /Ana/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Crear servicio' }))
  expect((await screen.findByRole('alert')).textContent).toContain('No hay culto')
})

const type = (text: string) => {
  const director = screen.getByRole('combobox', { name: /Dirección/ })
  fireEvent.focus(director)
  fireEvent.change(director, { target: { value: text } })
}

test('the director picker searches the directory without accents', async () => {
  stubApi({ directory: [detail({ id: 'p9', name: 'Álvaro Núñez' }), detail({ id: 'p2', name: 'Luis Herrera' })] })
  form()
  await screen.findByRole('button', { name: /vie 13 nov/ })
  type('alvaro nunez')
  expect(await screen.findByRole('option', { name: /Álvaro Núñez/ })).toBeTruthy()
  expect(screen.queryByRole('option', { name: /Luis Herrera/ })).toBeNull()
})

test('a new person is added from the picker with the full name, saved in the directory and used as director', async () => {
  const calls = stubApi({ createPerson: () => ({ body: detail({ id: 'nueva', name: 'Juan Pérez Rodríguez' }) }) })
  form()
  fireEvent.click(await date(/vie 13 nov/))
  type('Juan Pérez Rodríguez')
  fireEvent.click(await screen.findByRole('option', { name: /Agregar «Juan Pérez Rodríguez» como persona nueva/ }))
  await waitFor(() => expect(calls.filter((call) => call.url === '/api/people' && call.init?.method === 'POST')).toHaveLength(1))
  expect(JSON.parse(String(calls.find((call) => call.init?.method === 'POST')!.init!.body))).toEqual({ name: 'Juan Pérez Rodríguez', canDirect: true })
  await waitFor(() => expect((screen.getByRole('combobox', { name: /Dirección/ }) as HTMLInputElement).value).toBe('Juan Pérez Rodríguez'))
  fireEvent.click(screen.getByRole('button', { name: 'Crear servicio' }))
  expect(await screen.findByText('Calendario')).toBeTruthy()
  expect(JSON.parse(String(posted(calls).find((call) => call.url === '/api/services')!.init!.body)).directorId).toBe('nueva')
})

test('an existing name is not created again: the form asks for the full name or offers the existing person', async () => {
  const calls = stubApi({ createPerson: () => ({ status: 409, body: { error: 'Name exists', existing: { id: 'p1', name: 'Ana Ramírez' } } }) })
  form()
  fireEvent.click(await date(/vie 13 nov/))
  type('Ana')
  fireEvent.click(await screen.findByRole('option', { name: /Agregar «Ana» como persona nueva/ }))
  expect(await screen.findByText('Ya existe «Ana Ramírez»')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /añadir a Ana Ramírez también como director/ }))
  await waitFor(() => expect((screen.getByRole('combobox', { name: /Dirección/ }) as HTMLInputElement).value).toBe('Ana Ramírez'))
  const patch = calls.find((call) => call.init?.method === 'PATCH')!
  expect(patch.url).toBe('/api/people/p1')
  expect(JSON.parse(String(patch.init!.body))).toEqual({ canDirect: true })
  fireEvent.click(screen.getByRole('button', { name: 'Crear servicio' }))
  expect(await screen.findByText('Calendario')).toBeTruthy()
  expect(JSON.parse(String(posted(calls).find((call) => call.url === '/api/services')!.init!.body)).directorId).toBe('p1')
})

test('arrives with the date chosen from the calendar and its habitual hour', async () => {
  stubApi({})
  mount(<Routes><Route path="/servicios/nuevo" element={<ServiceFormPage />} /></Routes>, '/servicios/nuevo?fecha=2026-11-13')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Hora de inicio: 7:30 p.m.' })).toBeTruthy())
  expect(screen.getByRole('button', { name: /vie 13 nov/ }).getAttribute('aria-pressed')).toBe('true')
})

test('a date outside the habitual ones arrives in «Otra fecha»', async () => {
  stubApi({})
  mount(<Routes><Route path="/servicios/nuevo" element={<ServiceFormPage />} /></Routes>, '/servicios/nuevo?fecha=2026-11-17')
  expect(((await screen.findByLabelText('Día del servicio')) as HTMLInputElement).value).toBe('2026-11-17')
})

const preachingChurch = { ...church, usesPreaching: true }
const typeIn = (name: RegExp, text: string) => {
  const field = screen.getByRole('combobox', { name })
  fireEvent.focus(field)
  fireEvent.change(field, { target: { value: text } })
}

test('without preaching the form has no preacher section and a director stays required', async () => {
  stubApi({})
  form()
  await date(/vie 13 nov/)
  expect(screen.queryByRole('combobox', { name: /Predicador/ })).toBeNull()
  expect(screen.queryByLabelText('Tema')).toBeNull()
})

test('with preaching, a service can be created with only the preacher and a topic, and the pickers list their own role', async () => {
  const directory = [detail({ id: 'p1', name: 'Ana Ramírez', canDirect: true, canPreach: false }), detail({ id: 'p2', name: 'Luis Herrera', canDirect: false, canPreach: true })]
  const calls = stubApi({ church: preachingChurch, directory })
  form()
  fireEvent.click(await date(/vie 13 nov/))
  typeIn(/Predicador/, 'Luis')
  expect(await screen.findByRole('option', { name: /Luis Herrera/ })).toBeTruthy()
  typeIn(/Predicador/, 'Ana')
  expect(screen.queryByRole('option', { name: /^Ana Ramírez/ })).toBeNull()
  typeIn(/Predicador/, 'Luis')
  fireEvent.click(await screen.findByRole('option', { name: /Luis Herrera/ }))
  fireEvent.change(screen.getByLabelText('Tema'), { target: { value: 'La gracia' } })
  fireEvent.click(screen.getByRole('button', { name: 'Crear servicio' }))
  expect(await screen.findByText('Calendario')).toBeTruthy()
  const body = JSON.parse(String(posted(calls).find((call) => call.url === '/api/services')!.init!.body))
  expect(body).toMatchObject({ preacher: { personId: 'p2', topic: 'La gracia' } })
  expect(body).not.toHaveProperty('directorId')
})

test('a topic typed before choosing who preaches is sent with the director', async () => {
  const directory = [detail({ id: 'p1', name: 'Ana Ramírez', canDirect: true })]
  const calls = stubApi({ church: preachingChurch, directory })
  form()
  fireEvent.click(await date(/vie 13 nov/))
  typeIn(/Dirección/, 'Ana')
  fireEvent.click(await screen.findByRole('option', { name: /Ana Ramírez/ }))
  fireEvent.change(screen.getByLabelText('Tema'), { target: { value: 'La gracia' } })
  fireEvent.click(screen.getByRole('button', { name: 'Crear servicio' }))
  expect(await screen.findByText('Calendario')).toBeTruthy()
  const body = JSON.parse(String(posted(calls).find((call) => call.url === '/api/services')!.init!.body))
  expect(body).toMatchObject({ directorId: 'p1', preacher: { topic: 'La gracia' } })
  expect(body.preacher).not.toHaveProperty('personId')
})

test('with preaching, creating with neither a director nor a preacher is refused beside the field', async () => {
  const calls = stubApi({ church: preachingChurch })
  form()
  fireEvent.click(await date(/vie 13 nov/))
  fireEvent.click(screen.getByRole('button', { name: 'Crear servicio' }))
  expect(await screen.findByText('Elige quién dirige o quién predica.')).toBeTruthy()
  expect(posted(calls).filter((call) => call.url === '/api/services')).toHaveLength(0)
})

test('a name that already exists without the preacher role is offered the role instead of being duplicated', async () => {
  const calls = stubApi({ church: preachingChurch, createPerson: () => ({ status: 409, body: { error: 'Name exists', existing: { id: 'p1', name: 'Ana Ramírez' } } }) })
  form()
  fireEvent.click(await date(/vie 13 nov/))
  typeIn(/Predicador/, 'Ana')
  fireEvent.click(await screen.findByRole('option', { name: /Agregar «Ana» como persona nueva/ }))
  fireEvent.click(await screen.findByRole('button', { name: /añadir a Ana Ramírez también como predicador/ }))
  await waitFor(() => expect((screen.getByRole('combobox', { name: /Predicador/ }) as HTMLInputElement).value).toBe('Ana Ramírez'))
  expect(JSON.parse(String(calls.find((call) => call.init?.method === 'PATCH')!.init!.body))).toEqual({ canPreach: true })
  expect(JSON.parse(String(calls.find((call) => call.init?.method === 'POST')!.init!.body))).toEqual({ name: 'Ana', canPreach: true })
})
