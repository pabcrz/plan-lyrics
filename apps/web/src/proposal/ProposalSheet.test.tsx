import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { mount } from '../calendar/test-utils'
import { ProposalSheet } from './ProposalSheet'
import type { ProposalLink } from './proposal-links-api'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const link = (over: Partial<ProposalLink> = {}): ProposalLink => ({ id: 'l1', serviceId: 's1', date: '2026-11-22', status: 'ACTIVE', path: '/p/abcdefghijkl', sentAt: null, unseen: false, ...over })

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
const open = (draft = true) => mount(<ProposalSheet serviceId="s1" draft={draft} onClose={() => undefined} />)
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

test('a revoked link shows no address and lets the editor create another', async () => {
  serve([link({ status: 'REVOKED', path: null })])
  open()
  expect(await screen.findByText('Enlace revocado.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Copiar enlace' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Crear enlace' })).toBeTruthy()
})

test('outside a draft it creates nothing, and a working link can still be revoked', async () => {
  serve([link()])
  open(false)
  expect(await screen.findByRole('button', { name: 'Revocar enlace' })).toBeTruthy()
  cleanup()
  serve([])
  open(false)
  await screen.findByText(/solo se puede consultar la lista/)
  await waitFor(() => expect(screen.queryByText('Cargando…')).toBeNull())
  expect(screen.queryByRole('button', { name: 'Crear enlace' })).toBeNull()
})
