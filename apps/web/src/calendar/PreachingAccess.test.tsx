import { cleanup, screen } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { PreachingPlanPage } from './PreachingPlanPage'
import { church, mount, stubApi } from './test-utils'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers() })

test('the predicaciones route sends away to the home whoever does not preach', async () => {
  stubApi({ church: { ...church, usesPreaching: true, canEdit: false, seesPreaching: false } })
  mount(<Routes><Route path="/" element={<p>Portada</p>} /><Route path="/predicaciones" element={<PreachingPlanPage />} /></Routes>, '/predicaciones')
  expect(await screen.findByText('Portada')).toBeTruthy()
})
