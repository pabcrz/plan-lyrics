import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { mount } from '../calendar/test-utils'
import { ProposalSheet } from './ProposalSheet'
import type { ProposalLink } from './proposal-links-api'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const song = (id: string, title: string) => ({ id, title, author: 'Autora Uno' })
const link = (over: Partial<ProposalLink> = {}): ProposalLink => ({ id: 'l1', serviceId: 's1', date: '2026-11-22', status: 'ACTIVE', path: '/p/abcdefghijkl', proposal: null, ...over })
const sent = (over: Partial<NonNullable<ProposalLink['proposal']>> = {}): ProposalLink['proposal'] => ({ state: 'SENT', sentAt: '2026-11-12T18:00:00.000Z', songs: [song('a', 'Bendito ficticio'), song('b', 'Himno inventado'), song('c', 'Canto tercero')], missing: 0, ...over })

type Call = { url: string; method: string; body?: unknown }
function serve(links: ProposalLink[], reply: (call: Call) => Response | undefined = () => undefined) {
  const calls: Call[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const call = { url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined }
    calls.push(call)
    const custom = reply(call)
    if (custom) return custom
    if (url.startsWith('/api/proposal-links?serviceId=')) return new Response(JSON.stringify(links))
    return new Response('{}', { status: 404 })
  }))
  return calls
}
const open = (onClose = () => undefined) => mount(<ProposalSheet serviceId="s1" onClose={onClose} />)
const titles = () => within(screen.getByRole('list', { name: 'Propuesta recibida' })).getAllByRole('listitem').map((item) => item.querySelector('b')?.textContent)
const writes = (calls: Call[]) => calls.filter((call) => call.method !== 'GET')

test('without a link it offers to create one, and then shows the address to copy', async () => {
  const created = link()
  const calls = serve([], (call) => (call.method === 'POST' && call.url === '/api/proposal-links' ? new Response(JSON.stringify(created), { status: 201 }) : undefined))
  const writeText = vi.fn(async () => undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  open()
  fireEvent.click(await screen.findByRole('button', { name: 'Crear enlace' }))
  await waitFor(() => expect(writes(calls)).toEqual([{ url: '/api/proposal-links', method: 'POST', body: { serviceId: 's1' } }]))
  expect(calls.filter((call) => call.method === 'GET').length).toBeGreaterThan(1)
})

test('a working link shows its address, copies it and asks before revoking', async () => {
  const calls = serve([link()], (call) => (call.url.endsWith('/revoke') ? new Response(JSON.stringify(link({ status: 'REVOKED', path: null }))) : undefined))
  const writeText = vi.fn(async () => undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  open()
  expect(await screen.findByText(`${window.location.origin}/p/abcdefghijkl`)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Copiar enlace' }))
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/p/abcdefghijkl`))
  fireEvent.click(screen.getByRole('button', { name: 'Revocar enlace' }))
  expect(writes(calls)).toHaveLength(0)
  fireEvent.click(screen.getByRole('button', { name: 'Revocar enlace' }))
  await waitFor(() => expect(writes(calls)).toEqual([{ url: '/api/proposal-links/l1/revoke', method: 'POST', body: undefined }]))
})

test('the proposal received is listed in order and the editor can adjust it before accepting', async () => {
  const accepted = { service: { id: 's1' }, version: 1, entries: [] }
  const calls = serve([link({ proposal: sent() })], (call) => (call.url.endsWith('/accept') ? new Response(JSON.stringify(accepted)) : undefined))
  open()
  await screen.findByRole('list', { name: 'Propuesta recibida' })
  expect(titles()).toEqual(['Bendito ficticio', 'Himno inventado', 'Canto tercero'])
  fireEvent.click(screen.getByRole('button', { name: 'Subir Canto tercero' }))
  expect(titles()).toEqual(['Bendito ficticio', 'Canto tercero', 'Himno inventado'])
  fireEvent.click(screen.getByRole('button', { name: 'Quitar Bendito ficticio' }))
  expect(titles()).toEqual(['Canto tercero', 'Himno inventado'])
  fireEvent.click(screen.getByRole('button', { name: 'Aceptar propuesta' }))
  await waitFor(() => expect(writes(calls)).toEqual([{ url: '/api/proposal-links/l1/accept', method: 'POST', body: { songIds: ['c', 'b'], sentAt: '2026-11-12T18:00:00.000Z' } }]))
})

test('after accepting, the sheet says so and the setlist is read again', async () => {
  let answered = false
  const calls = serve([link({ proposal: sent() })], (call) => {
    if (call.url.endsWith('/accept')) { answered = true; return new Response(JSON.stringify({ entries: [] })) }
    if (answered && call.url.startsWith('/api/proposal-links?')) return new Response(JSON.stringify([link({ proposal: sent({ state: 'ACCEPTED' }) })]))
    return undefined
  })
  open()
  fireEvent.click(await screen.findByRole('button', { name: 'Aceptar propuesta' }))
  expect(await screen.findByText('Propuesta aceptada')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Aceptar propuesta' })).toBeNull()
  expect(writes(calls)).toHaveLength(1)
})

test('songs that left the library are counted, and a refusal by the rules names the songs without closing the sheet', async () => {
  const calls = serve([link({ proposal: sent({ missing: 2 }) })], (call) => (call.url.endsWith('/accept')
    ? new Response(JSON.stringify({ error: 'Song rules', blocked: [{ songId: 'b', date: '2026-11-15' }] }), { status: 409 })
    : undefined))
  open()
  expect(await screen.findByText('2 cantos de la propuesta ya no existen en la biblioteca.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Aceptar propuesta' }))
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toContain('Himno inventado')
  expect(alert.textContent).toContain('15 de nov.')
  expect(screen.getByRole('dialog')).toBeTruthy()
  expect(titles()).toEqual(['Bendito ficticio', 'Himno inventado', 'Canto tercero'])
  expect(writes(calls)).toHaveLength(1)
})

test('a revoked link has no address, but what it received can still be reviewed', async () => {
  serve([link({ status: 'REVOKED', path: null, proposal: sent() })])
  open()
  await screen.findByRole('list', { name: 'Propuesta recibida' })
  expect(screen.queryByRole('button', { name: 'Copiar enlace' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Aceptar propuesta' })).toBeTruthy()
})

test('when the director replaces the proposal while the sheet is open, the list shown follows what was sent last', async () => {
  const calls = serve([link({ proposal: sent() })])
  open()
  await screen.findByRole('list', { name: 'Propuesta recibida' })
  fireEvent.click(screen.getByRole('button', { name: 'Quitar Bendito ficticio' }))
  cleanup()
  vi.unstubAllGlobals()
  serve([link({ proposal: sent({ sentAt: '2026-11-12T19:00:00.000Z', songs: [song('d', 'Canto nuevo del director')] }) })])
  open()
  await screen.findByRole('list', { name: 'Propuesta recibida' })
  expect(titles()).toEqual(['Canto nuevo del director'])
  expect(calls.length).toBeGreaterThan(0)
})
