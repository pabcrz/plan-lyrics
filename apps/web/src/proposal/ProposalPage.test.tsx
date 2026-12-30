import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ProposalPage } from './ProposalPage'
import type { ProposalView } from './proposal-api'

// La página del director es pública: no usa Clerk.
vi.mock('@clerk/react', () => ({}))
beforeEach(() => { vi.stubGlobal('scrollTo', vi.fn()) })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear() })

const base: ProposalView = {
  church: 'Betel', service: { title: 'Servicio dominical', date: '2026-11-22', slot: 'SINGLE' }, state: 'OPEN', version: 3, list: [],
  songs: [
    { id: 's1', title: 'Bendito ficticio', author: 'Autora Uno', inChurch: true, status: 'AVAILABLE' },
    { id: 's2', title: 'Canto estrenado', author: 'Autor Dos', inChurch: true, status: 'TOO_SOON', availableFrom: '2026-12-22' },
    { id: 's3', title: 'Himno inventado', author: '', inChurch: true, status: 'AVAILABLE' },
    { id: 's4', title: 'Canto usado', author: 'Autora Uno', inChurch: true, status: 'BLOCKED', lastUsed: '2020-11-30', freeFrom: '2020-12-14' },
    { id: 's5', title: 'Canto programado', author: '', inChurch: true, status: 'BLOCKED', lastUsed: '2099-01-05' },
    { id: 'g1', title: 'Bendito general', author: '', inChurch: false, status: 'AVAILABLE' },
  ],
}
const item = (id: string) => { const { title, author } = base.songs.find((song) => song.id === id)!; return { id, title, author } }
type Sent = { version: number; songs: Array<{ songId: string } | { title: string }> }
type Call = { url: string; method: string; body?: unknown }
function serve(views: Array<ProposalView | number>, send: (body: Sent) => Response = (body) => new Response(JSON.stringify({ ...base, state: 'SENT', version: body.version + 1, list: body.songs.map((song, index) => ('songId' in song ? item(song.songId) : { id: `n${index}`, title: song.title, author: '', pending: true })) }))) {
  const calls: Call[] = []
  let read = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    if (method === 'PUT') return send(JSON.parse(String(init!.body)))
    const next = views[Math.min(read++, views.length - 1)]!
    return typeof next === 'number' ? new Response('{}', { status: next }) : new Response(JSON.stringify(next))
  }))
  return calls
}
const open = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={['/p/abcdefghijkl']}><Routes><Route path="/p/:token" element={<ProposalPage />} /></Routes></MemoryRouter>
  </QueryClientProvider>,
)
const picked = () => within(screen.getByRole('region', { name: 'Tu lista' })).queryAllByRole('listitem').map((item) => item.querySelector('b')?.textContent)
const add = (title: string) => fireEvent.click(screen.getByRole('button', { name: `Agregar ${title}` }))

test('shows the service and the songs with the state each one has for that date', async () => {
  const calls = serve([base])
  open()
  expect(await screen.findByText(/domingo,? 22 de noviembre/i)).toBeTruthy()
  expect(calls[0]).toMatchObject({ url: '/api/public/proposals/abcdefghijkl', method: 'GET' })
  expect((screen.getByRole('button', { name: 'Agregar Bendito ficticio' }) as HTMLButtonElement).disabled).toBe(false)
  expect((screen.getByRole('button', { name: 'Agregar Canto usado' }) as HTMLButtonElement).disabled).toBe(true)
  expect(screen.getByText('Se cantó el 30 de nov., disponible desde el 14 de dic.')).toBeTruthy()
  expect((screen.getByRole('button', { name: 'Agregar Canto estrenado' }) as HTMLButtonElement).disabled).toBe(true)
  expect(screen.getByText('Disponible desde el 22 de dic.')).toBeTruthy()
})

test('searches by title or author ignoring case and accents', async () => {
  serve([base])
  open()
  await screen.findByRole('button', { name: 'Agregar Bendito ficticio' })
  fireEvent.change(screen.getByLabelText('Buscar por título o autor'), { target: { value: 'AUTOR DOS' } })
  expect(screen.queryByRole('button', { name: 'Agregar Bendito ficticio' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Agregar Canto estrenado' })).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Buscar por título o autor'), { target: { value: 'zzz' } })
  expect(screen.getByText('Nada coincide con esa búsqueda.')).toBeTruthy()
})

test('adds, removes and reorders the songs, and sends them in that order', async () => {
  const calls = serve([base])
  open()
  await screen.findByRole('button', { name: 'Agregar Bendito ficticio' })
  expect((screen.getByRole('button', { name: 'Enviar lista' }) as HTMLButtonElement).disabled).toBe(true)
  add('Bendito ficticio'); add('Himno inventado')
  expect(picked()).toEqual(['Bendito ficticio', 'Himno inventado'])
  fireEvent.click(screen.getByRole('button', { name: 'Subir Himno inventado' }))
  expect(picked()).toEqual(['Himno inventado', 'Bendito ficticio'])
  fireEvent.click(screen.getByRole('button', { name: 'Bajar Himno inventado' }))
  expect(picked()).toEqual(['Bendito ficticio', 'Himno inventado'])
  fireEvent.click(screen.getByRole('button', { name: 'Quitar Bendito ficticio' }))
  add('Bendito ficticio')
  expect(picked()).toEqual(['Himno inventado', 'Bendito ficticio'])
  fireEvent.click(screen.getByRole('button', { name: 'Enviar lista' }))
  expect(await screen.findByText('Tu lista ya está en el borrador')).toBeTruthy()
  expect(calls.find((call) => call.method === 'PUT')).toMatchObject({ url: '/api/public/proposals/abcdefghijkl', body: { version: 3, songs: [{ songId: 's3' }, { songId: 's1' }] } })
})

test('opening the link again shows the list of the draft, and its changes are sent over it', async () => {
  const calls = serve([{ ...base, state: 'SENT', list: [item('s1')] }])
  open()
  expect(await screen.findByText('Tu lista ya está en el borrador')).toBeTruthy()
  expect(picked()).toEqual(['Bendito ficticio'])
  expect((screen.getByRole('button', { name: 'Enviar cambios' }) as HTMLButtonElement).disabled).toBe(true)
  add('Himno inventado')
  fireEvent.click(screen.getByRole('button', { name: 'Enviar cambios' }))
  await waitFor(() => expect(calls.filter((call) => call.method === 'PUT')).toHaveLength(1))
  expect(calls.find((call) => call.method === 'PUT')!.body).toEqual({ version: 3, songs: [{ songId: 's1' }, { songId: 's3' }] })
})

test('what was chosen and not sent is still there when the page is opened again, joined with what the team changed', async () => {
  serve([base])
  open()
  await screen.findByRole('button', { name: 'Agregar Bendito ficticio' })
  add('Bendito ficticio')
  expect(screen.getByText('Tienes cambios sin enviar')).toBeTruthy()
  cleanup()
  serve([base])
  open()
  await screen.findByText('Tienes cambios sin enviar')
  expect(picked()).toEqual(['Bendito ficticio'])
  cleanup()
  serve([{ ...base, version: 4, list: [item('s3')] }])
  open()
  expect(await screen.findByText('La lista del servicio cambió')).toBeTruthy()
  expect(picked()).toEqual(['Himno inventado', 'Bendito ficticio'])
  fireEvent.click(screen.getByRole('button', { name: 'Enviar lista' }))
  await screen.findByText('Tu lista ya está en el borrador')
  expect(localStorage.length).toBe(0)
})

test('a search also finds the songs of General, and a title that is nowhere can be written', async () => {
  const calls = serve([base])
  open()
  await screen.findByRole('button', { name: 'Agregar Bendito ficticio' })
  expect(screen.queryByRole('button', { name: 'Agregar Bendito general' })).toBeNull()
  const search = screen.getByLabelText('Buscar por título o autor')
  fireEvent.change(search, { target: { value: 'bendito' } })
  expect(within(screen.getByRole('region', { name: 'Cantos' })).getAllByRole('button', { name: /^Agregar Bendito/ }).map((button) => button.getAttribute('aria-label'))).toEqual(['Agregar Bendito ficticio', 'Agregar Bendito general'])
  fireEvent.change(search, { target: { value: 'canto USADO' } })
  expect(screen.queryByRole('button', { name: /^Agregar «/ })).toBeNull()
  fireEvent.change(search, { target: { value: ' Canto  conocido ' } })
  fireEvent.click(screen.getByRole('button', { name: /^Agregar «/ }))
  expect(picked()).toEqual(['Canto conocido'])
  expect(screen.getByText('Por registrar')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Enviar lista' }))
  await screen.findByText('Tu lista ya está en el borrador')
  expect(calls.find((call) => call.method === 'PUT')!.body).toEqual({ version: 3, songs: [{ title: 'Canto conocido' }] })
})

test('when the team only changed keys the send goes through; when it changed songs they are shown before sending', async () => {
  const stale = () => new Response(JSON.stringify({ error: 'Setlist changed' }), { status: 409 })
  let calls = serve([base, { ...base, version: 5 }], (body) => (body.version === 5 ? new Response(JSON.stringify({ ...base, state: 'SENT', version: 6, list: [item('s1')] })) : stale()))
  open()
  await screen.findByRole('button', { name: 'Agregar Bendito ficticio' })
  add('Bendito ficticio')
  fireEvent.click(screen.getByRole('button', { name: 'Enviar lista' }))
  await screen.findByText('Tu lista ya está en el borrador')
  expect(calls.filter((call) => call.method === 'PUT').map((call) => (call.body as Sent).version)).toEqual([3, 5])
  cleanup()
  calls = serve([base, { ...base, version: 5, list: [item('s3')] }], stale)
  open()
  await screen.findByRole('button', { name: 'Agregar Bendito ficticio' })
  add('Bendito ficticio')
  fireEvent.click(screen.getByRole('button', { name: 'Enviar lista' }))
  await screen.findByText('La lista del servicio cambió')
  expect(picked()).toEqual(['Himno inventado', 'Bendito ficticio'])
  expect(calls.filter((call) => call.method === 'PUT')).toHaveLength(1)
})

test('once the service is published the list is read-only', async () => {
  serve([{ ...base, state: 'CLOSED', list: [item('s1'), item('s3')], songs: [] }])
  open()
  expect(await screen.findByText('Este servicio ya se publicó')).toBeTruthy()
  expect(picked()).toEqual(['Bendito ficticio', 'Himno inventado'])
  expect(screen.queryByRole('button', { name: /^(Enviar|Agregar|Quitar) / })).toBeNull()
})

test('changes that were not sent before the service was published are said to be lost, and only those', async () => {
  serve([base, { ...base, state: 'CLOSED', list: [item('s3')], songs: [] }], () => new Response(JSON.stringify({ error: 'Proposal closed' }), { status: 409 }))
  open()
  await screen.findByRole('button', { name: 'Agregar Bendito ficticio' })
  add('Bendito ficticio')
  fireEvent.click(screen.getByRole('button', { name: 'Enviar lista' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Tus últimos cambios no se enviaron')
  expect(picked()).toEqual(['Himno inventado'])
  expect(screen.queryByText('Tienes cambios sin enviar')).toBeNull()
  cleanup()
  // Lo pendiente ya coincide con lo publicado: no se perdió nada.
  localStorage.setItem('plan-lyrics.propuesta.abcdefghijkl', JSON.stringify({ base: [], picked: [item('s3')] }))
  serve([{ ...base, state: 'CLOSED', list: [item('s3')], songs: [] }])
  open()
  await screen.findByText('Este servicio ya se publicó')
  expect(screen.queryByText(/no se enviaron/)).toBeNull()
})

test('after sending, whatever the result, the page goes up to where the notice is', async () => {
  const scrollTo = vi.fn()
  vi.stubGlobal('scrollTo', scrollTo)
  const answers = [new Response('{}', { status: 500 }), new Response(JSON.stringify({ ...base, state: 'SENT', version: 4, list: [item('s1')] }))]
  serve([base], () => answers.shift()!)
  open()
  await screen.findByRole('button', { name: 'Agregar Bendito ficticio' })
  add('Bendito ficticio')
  expect(scrollTo).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Enviar lista' }))
  await screen.findByText(/No se pudo enviar/)
  await waitFor(() => expect(scrollTo.mock.calls).toEqual([[0, 0]]))
  fireEvent.click(screen.getByRole('button', { name: 'Enviar lista' }))
  await screen.findByText('Tu lista ya está en el borrador')
  await waitFor(() => expect(scrollTo).toHaveBeenCalledTimes(2))
})

test('a link that does not work says so the same way whatever the reason', async () => {
  serve([404])
  open()
  expect(await screen.findByText('Este enlace no está disponible')).toBeTruthy()
  expect(screen.queryByLabelText('Buscar por título o autor')).toBeNull()
})

test('when the rules refuse a song the page reloads, drops it and says which one changed', async () => {
  const after: ProposalView = { ...base, songs: base.songs.map((song) => (song.id === 's1' ? { ...song, status: 'BLOCKED', lastUsed: '2026-11-15' } : song)) }
  const calls = serve([base, after], () => new Response(JSON.stringify({ error: 'Song rules', blocked: [{ songId: 's1', reason: 'REPEAT', date: '2026-11-15' }] }), { status: 409 }))
  open()
  await screen.findByRole('button', { name: 'Agregar Bendito ficticio' })
  add('Bendito ficticio'); add('Himno inventado')
  fireEvent.click(screen.getByRole('button', { name: 'Enviar lista' }))
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toContain('Bendito ficticio')
  await waitFor(() => expect(picked()).toEqual(['Himno inventado']))
  expect((screen.getByRole('button', { name: 'Agregar Bendito ficticio' }) as HTMLButtonElement).disabled).toBe(true)
  expect(calls.filter((call) => call.method === 'GET')).toHaveLength(2)
})

test('the page uses no credentials, cache or referrer', async () => {
  serve([base])
  open()
  await screen.findByRole('button', { name: 'Agregar Bendito ficticio' })
  expect((fetch as ReturnType<typeof vi.fn>).mock.calls[0]![1]).toMatchObject({ credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' })
})

test('a song blocked by a service that is still to come says it is scheduled, not sung', async () => {
  serve([base])
  open()
  await screen.findByRole('button', { name: 'Agregar Canto programado' })
  expect(screen.getByText('Programado el 5 de ene.')).toBeTruthy()
  expect(screen.getByText('Se cantó el 30 de nov., disponible desde el 14 de dic.')).toBeTruthy()
})

test('the two kinds of 429 are told apart', async () => {
  serve([base], () => new Response(JSON.stringify({ error: 'Too many sends' }), { status: 429 }))
  open()
  await screen.findByRole('button', { name: 'Agregar Bendito ficticio' })
  add('Bendito ficticio')
  fireEvent.click(screen.getByRole('button', { name: 'Enviar lista' }))
  expect((await screen.findByRole('alert')).textContent).toContain('ya no admite más envíos')
  cleanup()
  localStorage.clear()
  serve([base], () => new Response(JSON.stringify({ error: 'Too many requests' }), { status: 429 }))
  open()
  await screen.findByRole('button', { name: 'Agregar Bendito ficticio' })
  add('Bendito ficticio')
  fireEvent.click(screen.getByRole('button', { name: 'Enviar lista' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Espera un minuto')
})

test('when the link stops working after the page was open, the board goes away with the notice', async () => {
  serve([base, 404], () => new Response('{}', { status: 404 }))
  open()
  await screen.findByRole('button', { name: 'Agregar Bendito ficticio' })
  add('Bendito ficticio')
  fireEvent.click(screen.getByRole('button', { name: 'Enviar lista' }))
  expect(await screen.findByText('Este enlace no está disponible')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Enviar lista' })).toBeNull()
})

test('a failure that is not the link offers to try again, and never takes away the list already open', async () => {
  serve([503, base, 503])
  open()
  expect(await screen.findByText('No se pudo abrir la lista')).toBeTruthy()
  expect(screen.queryByText('Este enlace no está disponible')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
  await screen.findByRole('button', { name: 'Agregar Bendito ficticio' })
  fireEvent(window, new Event('visibilitychange'))
  await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledTimes(3))
  await new Promise((done) => setTimeout(done, 20))
  expect(screen.getByRole('button', { name: 'Agregar Bendito ficticio' })).toBeTruthy()
})

test('a song that arrived although the answer was lost does not come back when the team removes it', async () => {
  localStorage.setItem('plan-lyrics.propuesta.abcdefghijkl', JSON.stringify({ base: ['s1'], picked: [item('s1'), item('s3')] }))
  serve([{ ...base, state: 'SENT', list: [item('s1'), item('s3')] }])
  open()
  await screen.findByText('Tu lista ya está en el borrador')
  cleanup()
  serve([{ ...base, state: 'SENT', version: 4, list: [item('s1')] }])
  open()
  await screen.findByText('Tu lista ya está en el borrador')
  expect(picked()).toEqual(['Bendito ficticio'])
})
