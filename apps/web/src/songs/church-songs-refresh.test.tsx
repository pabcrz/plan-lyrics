import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { useProposalActions } from '../proposal/proposal-links-api'
import { useSetlistActions } from '../setlist/setlist-api'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }) }))
afterEach(() => vi.unstubAllGlobals())

// Poner un canto en un setlist o aceptar una propuesta lo agrega a Mi iglesia en el servidor: las listas de la biblioteca,
// aunque no se estén viendo, se vuelven a pedir en el acto.
function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
  const reads: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/songs?')) { reads.push(url); return new Response('[]', { status: 200 }) }
    if (init?.method === 'POST' || url.includes('/accept')) return new Response(JSON.stringify({ version: 1, entries: [] }), { status: 200 })
    return new Response('{}', { status: 200 })
  }))
  // Una lista de la biblioteca ya vista y sin observadores (otra pantalla).
  client.setQueryData(['songs', 'library', '', 'title', false, 'church'], { pages: [[]], pageParams: [0] })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  return { client, reads, wrapper }
}

test('adding a song to a setlist refreshes the library lists', async () => {
  const { client, reads, wrapper } = setup()
  client.getQueryCache().find({ queryKey: ['songs', 'library', '', 'title', false, 'church'] })!.setOptions({ queryFn: () => fetch('/api/songs?q=').then((response) => response.json()) })
  const { result } = renderHook(() => useSetlistActions('v1'), { wrapper })
  await act(async () => { await result.current.add({ songId: 's1' }) })
  await vi.waitFor(() => expect(reads.length).toBeGreaterThan(0))
})

test('accepting a proposal refreshes the library lists', async () => {
  const { client, reads, wrapper } = setup()
  client.getQueryCache().find({ queryKey: ['songs', 'library', '', 'title', false, 'church'] })!.setOptions({ queryFn: () => fetch('/api/songs?q=').then((response) => response.json()) })
  const { result } = renderHook(() => useProposalActions('v1'), { wrapper })
  await act(async () => { await result.current.accept('l1', ['s1'], '2026-11-12T18:00:00.000Z') })
  await vi.waitFor(() => expect(reads.length).toBeGreaterThan(0))
})
