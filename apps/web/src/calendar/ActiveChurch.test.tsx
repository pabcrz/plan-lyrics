import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ChurchGate } from './ChurchGate'
import { church, mount, stubApi } from './test-utils'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))

beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const gate = <ChurchGate>{(found) => <p>Dentro de {found.name}</p>}</ChurchGate>

test('the church the server resolves alone is remembered, so it stays resolved once the account has more churches', async () => {
  stubApi({})
  mount(gate)
  await screen.findByText('Dentro de Betel')
  await waitFor(() => expect(localStorage.getItem('plan-lyrics.activeChurch')).toBe('church-a'))
})

test('a saved copy of the church does not hide the chooser when the server no longer knows which one is active', async () => {
  stubApi({ church: 409, myChurches: [{ id: 'church-a', name: 'Betel', role: 'ADMIN' }, { id: 'c2', name: 'Iglesia de Cristo', role: 'ADMIN' }] })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(['church'], church)
  render(<QueryClientProvider client={client}><MemoryRouter>{gate}</MemoryRouter></QueryClientProvider>)
  expect(await screen.findByText('Elige una iglesia')).toBeTruthy()
  expect(await screen.findByRole('button', { name: 'Iglesia de Cristo' })).toBeTruthy()
})
