import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { useProposalActions } from '../proposal/proposal-links-api'
import { useSetlistActions } from '../setlist/setlist-api'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }) }))
afterEach(() => vi.unstubAllGlobals())

// Poner un canto en un setlist o aceptar una propuesta lo agrega a Mi iglesia en el servidor: las listas de la biblioteca,
// que no se están viendo se descartan (sin pedirlas todas a la vez): al abrirlas cargan de cero y nunca se enseñan viejas.
const LIST = ['songs', 'library', '', 'title', false, 'church']
function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
  const reads: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/songs?')) { reads.push(url); return new Response('[]', { status: 200 }) }
    if (init?.method === 'POST' || url.includes('/accept')) return new Response(JSON.stringify({ version: 1, entries: [] }), { status: 200 })
    return new Response('{}', { status: 200 })
  }))
  // Una lista de la biblioteca ya vista y sin observadores (otra pantalla).
  client.setQueryData(LIST, { pages: [[]], pageParams: [0] })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  return { client, reads, wrapper }
}

test('adding a song to a setlist discards the library lists that are not on screen', async () => {
  const { client, reads, wrapper } = setup()
  const { result } = renderHook(() => useSetlistActions('v1'), { wrapper })
  await act(async () => { await result.current.add({ songId: 's1' }) })
  expect(client.getQueryData(LIST)).toBeUndefined()
  expect(reads).toEqual([])
})

test('accepting a proposal discards the library lists that are not on screen', async () => {
  const { client, reads, wrapper } = setup()
  const { result } = renderHook(() => useProposalActions('v1'), { wrapper })
  await act(async () => { await result.current.accept('l1', ['s1'], '2026-11-12T18:00:00.000Z') })
  expect(client.getQueryData(LIST)).toBeUndefined()
  expect(reads).toEqual([])
})
