import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { ProposalPage } from './ProposalPage'
import type { ProposalView } from './proposal-api'

// La página del director es pública: no usa Clerk.
vi.mock('@clerk/react', () => ({}))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const base: ProposalView = {
  church: 'Betel', service: { title: 'Servicio dominical', date: '2026-11-22', slot: 'SINGLE' }, state: 'OPEN', sent: [],
  songs: [
    { id: 's1', title: 'Bendito ficticio', author: 'Autora Uno', status: 'AVAILABLE' },
    { id: 's2', title: 'Canto estrenado', author: 'Autor Dos', status: 'TOO_SOON', availableFrom: '2026-12-22' },
    { id: 's3', title: 'Himno inventado', author: '', status: 'AVAILABLE' },
    { id: 's4', title: 'Canto usado', author: 'Autora Uno', status: 'BLOCKED', lastUsed: '2020-11-30', freeFrom: '2020-12-14' },
    { id: 's5', title: 'Canto programado', author: '', status: 'BLOCKED', lastUsed: '2099-01-05' },
  ],
}
type Call = { url: string; method: string; body?: unknown }
function serve(views: Array<ProposalView | number>, send: (body: { songIds: string[] }) => Response = (body) => new Response(JSON.stringify({ ...base, state: 'SENT', sent: body.songIds }))) {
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
const picked = () => within(screen.getByRole('region', { name: 'Tu propuesta' })).queryAllByRole('listitem').map((item) => item.querySelector('b')?.textContent)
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
  expect((screen.getByRole('button', { name: 'Enviar propuesta' }) as HTMLButtonElement).disabled).toBe(true)
  add('Bendito ficticio'); add('Himno inventado')
  expect(picked()).toEqual(['Bendito ficticio', 'Himno inventado'])
  fireEvent.click(screen.getByRole('button', { name: 'Subir Himno inventado' }))
  expect(picked()).toEqual(['Himno inventado', 'Bendito ficticio'])
  fireEvent.click(screen.getByRole('button', { name: 'Bajar Himno inventado' }))
  expect(picked()).toEqual(['Bendito ficticio', 'Himno inventado'])
  fireEvent.click(screen.getByRole('button', { name: 'Quitar Bendito ficticio' }))
  add('Bendito ficticio')
  expect(picked()).toEqual(['Himno inventado', 'Bendito ficticio'])
  fireEvent.click(screen.getByRole('button', { name: 'Enviar propuesta' }))
  expect(await screen.findByText('Propuesta enviada')).toBeTruthy()
  expect(calls.find((call) => call.method === 'PUT')).toMatchObject({ url: '/api/public/proposals/abcdefghijkl', body: { songIds: ['s3', 's1'] } })
})

test('a sent proposal starts as the selection and can be changed and sent again', async () => {
  const calls = serve([{ ...base, state: 'SENT', sent: ['s1'] }])
  open()
  expect(await screen.findByText('Propuesta enviada')).toBeTruthy()
  expect(picked()).toEqual(['Bendito ficticio'])
  expect((screen.getByRole('button', { name: 'Enviar propuesta' }) as HTMLButtonElement).disabled).toBe(true)
  add('Himno inventado')
  fireEvent.click(screen.getByRole('button', { name: 'Enviar propuesta' }))
  await waitFor(() => expect(calls.filter((call) => call.method === 'PUT')).toHaveLength(1))
  expect(calls.find((call) => call.method === 'PUT')!.body).toEqual({ songIds: ['s1', 's3'] })
})

test('an accepted proposal is read-only', async () => {
  serve([{ ...base, state: 'ACCEPTED', sent: ['s1', 's3'] }])
  open()
  expect(await screen.findByText('Tu propuesta ya fue aceptada')).toBeTruthy()
  expect(picked()).toEqual(['Bendito ficticio', 'Himno inventado'])
  expect(screen.queryByRole('button', { name: 'Enviar propuesta' })).toBeNull()
  expect(screen.queryByRole('button', { name: /^Agregar / })).toBeNull()
  expect(screen.queryByRole('button', { name: /^Quitar / })).toBeNull()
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
  fireEvent.click(screen.getByRole('button', { name: 'Enviar propuesta' }))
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
  fireEvent.click(screen.getByRole('button', { name: 'Enviar propuesta' }))
  expect((await screen.findByRole('alert')).textContent).toContain('ya no admite más envíos')
  cleanup()
  serve([base], () => new Response(JSON.stringify({ error: 'Too many requests' }), { status: 429 }))
  open()
  await screen.findByRole('button', { name: 'Agregar Bendito ficticio' })
  add('Bendito ficticio')
  fireEvent.click(screen.getByRole('button', { name: 'Enviar propuesta' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Espera un minuto')
})

test('when the link stops working after the page was open, the board goes away with the notice', async () => {
  serve([base, 404], () => new Response('{}', { status: 404 }))
  open()
  await screen.findByRole('button', { name: 'Agregar Bendito ficticio' })
  add('Bendito ficticio')
  fireEvent.click(screen.getByRole('button', { name: 'Enviar propuesta' }))
  expect(await screen.findByText('Este enlace no está disponible')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Enviar propuesta' })).toBeNull()
})
