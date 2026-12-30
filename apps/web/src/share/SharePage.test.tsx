import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { HomePage } from '../calendar/HomePage'
import { service as calendarService, mount, pickDate } from '../calendar/test-utils'
import { NewLinkPage } from './NewLinkPage'
import { SharePage } from './SharePage'
import { link, stubShare } from './share-test-utils'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-13T18:00:00Z') }) })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

const home = () => mount(<Routes><Route path="/compartir" element={<SharePage />} /><Route path="/compartir/enlace" element={<NewLinkPage />} /><Route path="/" element={<p>Calendario</p>} /></Routes>, '/compartir')
const create = (para = 'ministerio') => mount(<Routes><Route path="/compartir" element={<SharePage />} /><Route path="/compartir/enlace" element={<NewLinkPage />} /></Routes>, `/compartir/enlace?para=${para}`)
const services = [
  calendarService({ id: 's1', date: '2026-11-20', title: 'Servicio de viernes' }),
  calendarService({ id: 's2', date: '2026-11-27', title: 'Servicio de viernes' }),
  calendarService({ id: 's3', date: '2026-12-04', title: 'Servicio de viernes' }),
  calendarService({ id: 's4', date: '2026-11-29', title: 'Servicio cancelado', status: 'CANCELLED' }),
]
const requests = (calls: ReturnType<typeof stubShare>['calls'], method: string) => calls.filter((call) => call.method === method)

test('lists the links with their state, and says when there are none', async () => {
  stubShare({ links: [
    link(),
    link({ id: 'l2', version: 'PRAISE', scope: { kind: 'service', serviceId: 's1', date: '2026-11-20' }, status: 'REVOKED', path: null, canReactivate: true }),
    link({ id: 'l3', version: 'PREACHING', scope: { kind: 'range', from: '2026-10-01', to: '2026-10-31' }, status: 'EXPIRED', activeUntil: '2026-11-30', path: null, canReactivate: true }),
  ] })
  home()
  const older = (await screen.findByText('Anteriores (2)')).closest('details')!
  expect(older.open).toBe(false)
  // Folded, but there: the active ones go first.
  const rows = screen.getAllByRole('listitem', { hidden: true })
  expect(rows.map((row) => row.textContent)).toEqual([
    'Servicio completo · Diciembre 2026Activo hasta 26 ene 2027Activo',
    'Alabanza con dirección · vie 20 novRevocado a manoDesactivado',
    'Predicaciones · Octubre 2026Venció el 1 dic 2026Desactivado',
  ])
  cleanup()
  stubShare({ links: [] })
  home()
  expect(await screen.findByText('Aún no hay enlaces. Los que crees aparecerán aquí.')).toBeTruthy()
  cleanup()
  stubShare({ links: [link({ status: 'EXPIRED', path: null })] })
  home()
  expect(await screen.findByText('No hay enlaces activos.')).toBeTruthy()
})

test('a failed list is announced and can be retried', async () => {
  stubShare({ links: 500 })
  home()
  expect((await screen.findByRole('alert')).textContent).toContain('No se pudieron cargar los enlaces')
  expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy()
})

test('whoever cannot edit sees a notice and the API is never asked for links', async () => {
  const { calls } = stubShare({ church: { canEdit: false, canConfigure: false } })
  home()
  expect(await screen.findByText('Solo para quien edita')).toBeTruthy()
  expect(screen.queryByRole('button', { name: /^Ministerio/ })).toBeNull()
  expect(calls).toEqual([])
})

test('an active link is copied from its sheet with the address of this page', async () => {
  stubShare({ links: [link()] })
  const writeText = vi.fn(async () => undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  home()
  fireEvent.click(await screen.findByRole('button', { name: /Servicio completo · Diciembre 2026/ }))
  const sheet = await screen.findByRole('dialog')
  expect(within(sheet).getByText(`${window.location.origin}${link().path}`)).toBeTruthy()
  fireEvent.click(within(sheet).getByRole('button', { name: 'Copiar enlace' }))
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}${link().path}`))
  expect(await screen.findByText('Enlace copiado')).toBeTruthy()
})

test('a copy that fails is said, not hidden', async () => {
  stubShare({ links: [link()] })
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(async () => { throw new Error('denied') }) }, configurable: true })
  home()
  fireEvent.click(await screen.findByRole('button', { name: /Servicio completo/ }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Copiar enlace' }))
  expect((await screen.findByRole('alert')).textContent).toContain('No se pudo copiar')
})

test('revoking asks first, then the link shows as deactivated and offers reactivation', async () => {
  const { calls } = stubShare({ links: [link()] })
  home()
  fireEvent.click(await screen.findByRole('button', { name: /Servicio completo/ }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Revocar enlace' }))
  expect(screen.getByText('Quien tenga este enlace dejará de verlo de inmediato.')).toBeTruthy()
  expect(requests(calls, 'POST')).toHaveLength(0)
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'No revocar' }))
  expect(screen.getByRole('button', { name: 'Copiar enlace' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Revocar enlace' }))
  fireEvent.click(screen.getByRole('button', { name: 'Revocar enlace' }))
  expect(await screen.findByText('Enlace revocado')).toBeTruthy()
  expect(requests(calls, 'POST').map((call) => call.url)).toEqual(['/api/share-links/l1/revoke'])
  const row = (await screen.findByRole('button', { name: /Servicio completo/ }))
  expect(row.textContent).toContain('Revocado a mano')
  expect(row.textContent).toContain('Desactivado')
})

test('a deactivated link is reactivated for 15 days; one already reactivated is not offered again', async () => {
  const { calls } = stubShare({ links: [link({ status: 'EXPIRED', path: null, canReactivate: true, activeUntil: '2026-11-12' }), link({ id: 'l2', version: 'PRAISE', status: 'REVOKED', path: null, reactivated: true, canReactivate: false })] })
  home()
  fireEvent.click(await screen.findByRole('button', { name: /^Alabanza con dirección ·/ }))
  expect(within(await screen.findByRole('dialog')).queryByRole('button', { name: /Reactivar/ })).toBeNull()
  expect(screen.getByText(/Ya se reactivó una vez/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  fireEvent.click(screen.getByRole('button', { name: /Servicio completo/ }))
  expect(screen.getByText(/Puedes reactivarlo por otros 15 días, solo para consulta/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Reactivar por 15 días' }))
  expect(await screen.findByText('Reactivado por 15 días')).toBeTruthy()
  expect(requests(calls, 'POST').map((call) => call.url)).toEqual(['/api/share-links/l1/reactivate'])
  expect((await screen.findByRole('button', { name: /Servicio completo/ })).textContent).toContain('Activo hasta 13 dic 2026')
})

test('a refused change is explained in the sheet', async () => {
  stubShare({ links: [link({ status: 'EXPIRED', path: null, canReactivate: true })], reactivate: () => ({ status: 409, body: { error: 'Reactivation used' } }) })
  home()
  fireEvent.click(await screen.findByRole('button', { name: /Servicio completo/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'Reactivar por 15 días' }))
  expect((await screen.findByRole('alert')).textContent).toContain('ya se reactivó una vez')
})

test('a new link for a range shows how many services it covers and until when, and sends exactly that', async () => {
  const { calls } = stubShare({ services, church: { usesPreaching: true } })
  create()
  await screen.findByRole('button', { name: /^Desde:/ })
  pickDate('Desde', '2026-11-01')
  await screen.findByRole('button', { name: /^Hasta:/ })
  pickDate('Hasta', '2026-11-30')
  // The cancelled service of the 29th does not count: the last one is the 27th.
  expect(await screen.findByText('2 servicios · activo hasta 12 dic 2026')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Crear enlace' }))
  expect(await screen.findByText('Enlace listo')).toBeTruthy()
  expect(requests(calls, 'POST')[0]?.body).toEqual({ version: 'MINISTRY', scope: { kind: 'range', from: '2026-11-01', to: '2026-11-30' }, blocks: { keys: false, notes: false, people: true } })
  expect(within(screen.getByRole('dialog')).getByText(new RegExp(`^${window.location.origin}/m/`))).toBeTruthy()
})

test('a range starts on the first of the month, so asking again on another day is the same link', async () => {
  const { calls } = stubShare({ services, church: { usesPreaching: true } })
  create()
  await screen.findByText(/activo hasta/)
  fireEvent.click(screen.getByRole('button', { name: 'Crear enlace' }))
  await screen.findByText('Enlace listo')
  const { scope } = requests(calls, 'POST')[0]!.body as { scope: { from: string; to: string } }
  expect(scope.from).toMatch(/-01$/)
  expect(scope.to.slice(0, 7)).toBe(scope.from.slice(0, 7))
})

test('a range whose services already passed says so, and still can be shared to consult it', async () => {
  vi.setSystemTime(new Date('2026-11-28T18:00:00Z'))
  stubShare({ services, church: { usesPreaching: true } })
  create()
  expect(await screen.findByText('Todos estos servicios ya pasaron')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Crear enlace' })).toHaveProperty('disabled', false)
  cleanup()
  // The day of the last service still counts as ahead.
  vi.setSystemTime(new Date('2026-11-27T18:00:00Z'))
  create()
  await screen.findByText(/activo hasta/)
  expect(screen.queryByText('Todos estos servicios ya pasaron')).toBeNull()
})

test('a range that ended more than 15 days ago cannot become a link: it would be born expired', async () => {
  vi.setSystemTime(new Date('2026-11-30T18:00:00Z'))
  stubShare({ services: [calendarService({ id: 'old', date: '2026-11-13' })] })
  create()
  expect(await screen.findByText('Estos servicios pasaron hace más de 15 días')).toBeTruthy()
  expect(screen.queryByText(/activo hasta/)).toBeNull()
  expect(screen.getByRole('button', { name: 'Crear enlace' })).toHaveProperty('disabled', true)
})

test('each link for someone has nothing to configure', async () => {
  for (const [name, title, version, blocks] of [
    [/^Alabanza(?! en )/, 'Enlace de alabanza', 'CONGREGATION', { keys: false, notes: false, people: false }],
    [/^Predicaciones/, 'Enlace de predicaciones', 'PREACHING', { keys: false, notes: true, people: true }],
    [/^Ministerio/, 'Enlace del ministerio', 'MINISTRY', { keys: false, notes: false, people: true }],
  ] as const) {
    const { calls } = stubShare({ services, links: [], church: { usesPreaching: true } })
    home()
    fireEvent.click(await screen.findByRole('button', { name }))
    expect(await screen.findByRole('heading', { name: title })).toBeTruthy()
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.queryByRole('switch')).toBeNull()
    await screen.findByText(/servicios? · activo hasta/)
    fireEvent.click(screen.getByRole('button', { name: 'Crear enlace' }))
    await screen.findByText('Enlace listo')
    expect(requests(calls, 'POST')[0]?.body).toMatchObject({ version, blocks })
    cleanup()
  }
})

test('without preaching there is no link of sermons to create', async () => {
  stubShare({ links: [] })
  home()
  expect(await screen.findByRole('button', { name: /^Ministerio/ })).toBeTruthy()
  expect(screen.queryByRole('button', { name: /^Predicaciones/ })).toBeNull()
})

test('one service is chosen from the upcoming ones, never a cancelled one', async () => {
  const { calls } = stubShare({ services })
  create()
  fireEvent.click(await screen.findByRole('button', { name: 'Un servicio' }))
  const select = await screen.findByLabelText('Servicio') as HTMLSelectElement
  await waitFor(() => expect(select.options.length).toBe(3))
  expect([...select.options].map((option) => option.textContent)).toEqual(['vie 20 nov · Servicio de viernes', 'vie 27 nov · Servicio de viernes', 'vie 4 dic · Servicio de viernes'])
  fireEvent.change(select, { target: { value: 's2' } })
  expect(await screen.findByText('1 servicio · activo hasta 4 dic 2026')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Crear enlace' }))
  await screen.findByText('Enlace listo')
  expect(requests(calls, 'POST')[0]?.body).toMatchObject({ scope: { kind: 'service', serviceId: 's2' } })
})

test('the two services of a double Sunday are told apart and listed morning first', async () => {
  const sunday = (id: string, slot: 'MORNING' | 'AFTERNOON') => calendarService({ id, date: '2026-11-15', slot, title: 'Servicio dominical' })
  stubShare({ services: [sunday('s-tarde', 'AFTERNOON'), sunday('s-manana', 'MORNING')] })
  create()
  fireEvent.click(await screen.findByRole('button', { name: 'Un servicio' }))
  const select = await screen.findByLabelText('Servicio') as HTMLSelectElement
  await waitFor(() => expect(select.options.length).toBe(2))
  expect([...select.options].map((option) => option.textContent)).toEqual(['dom 15 nov · mañana · Servicio dominical', 'dom 15 nov · tarde · Servicio dominical'])
})

test('a range without services warns and cannot be created; a reversed one says why', async () => {
  const { calls } = stubShare({ services })
  create()
  await screen.findByRole('button', { name: /^Desde:/ })
  pickDate('Desde', '2027-03-01')
  await screen.findByRole('button', { name: /^Hasta:/ })
  pickDate('Hasta', '2027-03-31')
  expect(await screen.findByText('No hay servicios en estas fechas')).toBeTruthy()
  expect((screen.getByRole('button', { name: 'Crear enlace' }) as HTMLButtonElement).disabled).toBe(true)
  await screen.findByRole('button', { name: /^Hasta:/ })
  pickDate('Hasta', '2027-02-01')
  expect(await screen.findByText('Debe ser posterior a «Desde».')).toBeTruthy()
  expect(requests(calls, 'POST')).toHaveLength(0)
})

test('a server refusal is explained and nothing is shown as created', async () => {
  stubShare({ services, create: () => ({ status: 400, body: { error: 'Scope in the past' } }) })
  create()
  await screen.findByRole('button', { name: /^Hasta:/ })
  pickDate('Hasta', '2026-12-31')
  fireEvent.click(await screen.findByRole('button', { name: 'Crear enlace' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Esas fechas ya pasaron')
  expect(screen.queryByText('Enlace listo')).toBeNull()
})

test('the created sheet closes back to the list of links', async () => {
  stubShare({ services, links: [] })
  create()
  await screen.findByText(/servicios? · activo hasta/)
  fireEvent.click(await screen.findByRole('button', { name: 'Crear enlace' }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Listo' }))
  expect(await screen.findByRole('heading', { name: 'Compartir' })).toBeTruthy()
})

test('the menu offers «Compartir» to whoever edits and not to members', async () => {
  stubShare({})
  mount(<Routes><Route path="/compartir" element={<p>Pantalla compartir</p>} /><Route path="/" element={<HomePage />} /></Routes>, '/')
  fireEvent.click(within(await screen.findByRole('navigation', { name: 'Principal' })).getByRole('button', { name: 'Más' }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Más' })).getByRole('button', { name: 'Compartir' }))
  expect(await screen.findByText('Pantalla compartir')).toBeTruthy()
  cleanup()
  stubShare({ church: { canEdit: false, canConfigure: false } })
  mount(<HomePage />)
  await screen.findByRole('heading', { level: 1 })
  fireEvent.click(screen.getByRole('button', { name: 'Más' }))
  expect(within(screen.getByRole('dialog', { name: 'Más' })).queryByRole('button', { name: 'Compartir' })).toBeNull()
  expect(screen.queryByRole('link', { name: 'Compartir' })).toBeNull()
})

const putBody = (calls: ReturnType<typeof stubShare>['base']) => JSON.parse(String(calls.find((call) => call.init?.method === 'PUT')?.init?.body))

test('the home offers the three documents, and the preaching PDF only when the church uses preaching', async () => {
  stubShare({ links: [] })
  home()
  expect(await screen.findByRole('button', { name: /Alabanza en imagen/ })).toBeTruthy()
  expect(screen.getByRole('button', { name: /Lista mensual de dirección/ })).toBeTruthy()
  expect(screen.queryByRole('button', { name: /PDF de predicaciones/ })).toBeNull()
  cleanup()
  stubShare({ links: [], church: { usesPreaching: true } })
  home()
  expect(await screen.findByRole('button', { name: /PDF de predicaciones/ })).toBeTruthy()
})

test('the congregation switch saves the church setting with the rest of the settings unchanged', async () => {
  const { base } = stubShare({ links: [], church: { usesPreaching: true, canConfigure: true } })
  home()
  const toggle = await screen.findByRole('switch', { name: 'Mostrar predicador y tema' })
  expect(toggle.getAttribute('aria-checked')).toBe('false')
  fireEvent.click(toggle)
  expect(await screen.findByText('Los congregantes verán predicador y tema')).toBeTruthy()
  expect(putBody(base)).toEqual({
    name: 'Betel', sundayDouble: false, usesPreaching: true, congregationShowsPreacher: true,
    days: [{ weekday: 5, slot: 'SINGLE', time: '19:30', title: 'Servicio de viernes' }, { weekday: 0, slot: 'SINGLE', time: '10:00', title: 'Servicio dominical' }],
  })
  await waitFor(() => expect(screen.getByRole('switch', { name: 'Mostrar predicador y tema' }).getAttribute('aria-checked')).toBe('true'))
  fireEvent.click(screen.getByRole('switch', { name: 'Mostrar predicador y tema' }))
  expect(await screen.findByText('Los congregantes ya no ven predicador ni tema')).toBeTruthy()
})

test('an editor who is not the administrator sees the switch but cannot change it', async () => {
  const { base } = stubShare({ links: [], church: { usesPreaching: true, canConfigure: false } })
  home()
  const toggle = await screen.findByRole('switch', { name: 'Mostrar predicador y tema' }) as HTMLButtonElement
  expect(toggle.disabled).toBe(true)
  expect(screen.getByText('Solo quien administra la iglesia puede cambiarlo.')).toBeTruthy()
  fireEvent.click(toggle)
  expect(base.filter((call) => call.init?.method === 'PUT')).toHaveLength(0)
})

test('a refused switch change is explained and the switch keeps what the server has', async () => {
  stubShare({ links: [], church: { usesPreaching: true, canConfigure: true } })
  type Fetch = (url: string, init?: RequestInit) => Promise<Response>
  const calls = globalThis.fetch as unknown as { getMockImplementation: () => Fetch; mockImplementation: (impl: Fetch) => void }
  const original = calls.getMockImplementation()
  calls.mockImplementation(async (url: string, init?: RequestInit) => (url === '/api/active-church' && init?.method === 'PUT' ? new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 }) : original(url, init)))
  home()
  fireEvent.click(await screen.findByRole('switch', { name: 'Mostrar predicador y tema' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Solo quien administra la iglesia puede cambiarlo.')
  expect(screen.getByRole('switch', { name: 'Mostrar predicador y tema' }).getAttribute('aria-checked')).toBe('false')
})

test('without preaching the congregation view says it only shows the setlist, and there is no switch', async () => {
  stubShare({ links: [] })
  home()
  expect(await screen.findByText(/solo muestra los cantos/)).toBeTruthy()
  expect(screen.queryByRole('switch', { name: 'Mostrar predicador y tema' })).toBeNull()
})

test('the praise link starts as one service and says whether the congregation sees who preaches', async () => {
  const { calls } = stubShare({ services, church: { usesPreaching: true, congregationShowsPreacher: true } })
  create('alabanza')
  expect(await screen.findByLabelText('Servicio')).toBeTruthy()
  expect(screen.getByText(/También el predicador y el tema de cada servicio/)).toBeTruthy()
  await screen.findByText(/1 servicio · activo hasta/)
  fireEvent.click(screen.getByRole('button', { name: 'Crear enlace' }))
  await screen.findByText('Enlace listo')
  expect(requests(calls, 'POST')[0]?.body).toMatchObject({ version: 'CONGREGATION', scope: { kind: 'service', serviceId: 's1' } })
})

test('the list names a congregation link and its sheet says what whoever has it sees', async () => {
  stubShare({ links: [link({ version: 'CONGREGATION', blocks: { keys: false, notes: false, people: false } })] })
  home()
  fireEvent.click(await screen.findByRole('button', { name: /^Alabanza ·/ }))
  expect((await screen.findByRole('dialog')).textContent).toContain('Quien lo tenga ve los cantos y sus letras.')
})

test('drafts are not offered or counted for a link, because the API leaves them out (only the preaching link keeps them)', async () => {
  stubShare({ services: [calendarService({ id: 'a', date: '2026-11-20' }), calendarService({ id: 'd', date: '2026-11-27', status: 'DRAFT' })], church: { usesPreaching: true } })
  create()
  // El rol del ministerio deja fuera el borrador.
  expect(await screen.findByText('1 servicio · activo hasta 5 dic 2026')).toBeTruthy()
  cleanup()
  create('predicaciones')
  expect(await screen.findByText(/^2 servicios · activo hasta/)).toBeTruthy()
})

test('the custom link is the last one, starts with everything off and sends only what was turned on', async () => {
  const { calls } = stubShare({ services, links: [], church: { usesPreaching: true } })
  home()
  const rows = within((await screen.findByRole('heading', { name: 'Enlaces' })).closest('section')!).getAllByRole('button')
  expect(rows.at(-1)!.textContent).toMatch(/^Personalizado/)
  fireEvent.click(rows.at(-1)!)
  await screen.findByText(/1 servicio · activo hasta/)
  expect(screen.getAllByRole('switch').map((item) => item.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false', 'false'])
  fireEvent.click(screen.getByRole('switch', { name: 'Tonos y BPM' }))
  // Las notas dependen de la predicación: al apagarla no se quedan encendidas a escondidas.
  fireEvent.click(screen.getByRole('switch', { name: 'Predicación' }))
  fireEvent.click(screen.getByRole('switch', { name: 'Notas de predicación' }))
  fireEvent.click(screen.getByRole('switch', { name: 'Predicación' }))
  expect(screen.queryByRole('switch', { name: 'Notas de predicación' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Crear enlace' }))
  await screen.findByText('Enlace listo')
  expect(requests(calls, 'POST')[0]?.body).toMatchObject({ version: 'CUSTOM', blocks: { lyrics: false, keys: true, preaching: false, notes: false, people: false } })
  fireEvent.click(screen.getByRole('button', { name: 'Listo' }))
  const row = await screen.findByRole('button', { name: /^Personalizado ·/ })
  expect(row.textContent).toContain('los cantos, tonos y BPM')
  fireEvent.click(row)
  expect((await screen.findByRole('dialog')).textContent).toContain('Quien lo tenga ve los cantos, tonos y BPM.')
})
