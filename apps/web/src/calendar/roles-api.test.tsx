// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { useRoleActions } from './roles-api'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token' }) }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

// Los formularios copian los roles al abrirse: una copia con el rol borrado lo volvería a mandar y el servidor lo rechaza.
test('removing a role forgets the people already read, which still carry it', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })))
  const client = new QueryClient()
  const keys = [['people'], ['person', 'p1'], ['platform', 'people']]
  for (const key of keys) client.setQueryData(key, ['r-drums'])
  const { result } = renderHook(useRoleActions, { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> })
  await result.current.removeRole('r-drums')
  for (const key of keys) expect(client.getQueryData(key)).toBeUndefined()
})
