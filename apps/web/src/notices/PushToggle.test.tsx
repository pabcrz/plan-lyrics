// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { PushToggle } from './PushToggle'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token' }) }))
afterEach(() => { cleanup(); vi.unstubAllGlobals(); Reflect.deleteProperty(navigator, 'serviceWorker') })

test('turns notices on and off for this device', async () => {
  const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/x', toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: 'p', auth: 'a' } }), unsubscribe: vi.fn(async () => true) }
  let current: typeof subscription | null = null
  const pushManager = { getSubscription: async () => current, subscribe: vi.fn(async () => (current = subscription)) }
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => ({ pushManager }) } })
  vi.stubGlobal('PushManager', class {})
  vi.stubGlobal('Notification', { permission: 'default', requestPermission: async () => 'granted' })
  const calls: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${url}`)
    return url === '/api/push/key' ? new Response(JSON.stringify({ key: 'public' })) : new Response(null, { status: 204 })
  }))
  render(<PushToggle />)

  fireEvent.click(await screen.findByRole('button', { name: 'Activar avisos' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Desactivar avisos' }))
  await screen.findByRole('button', { name: 'Activar avisos' })

  expect(pushManager.subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: 'public' })
  expect(subscription.unsubscribe).toHaveBeenCalled()
  expect(calls).toEqual(['GET /api/push/key', 'GET /api/push/key', 'PUT /api/me/push-subscription', 'DELETE /api/me/push-subscription'])
})

test('offers nothing while the server has no keys to send with', async () => {
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => ({ pushManager: { getSubscription: async () => null } }) } })
  vi.stubGlobal('PushManager', class {})
  vi.stubGlobal('Notification', { permission: 'default' })
  const fetch = vi.fn(async () => new Response(JSON.stringify({ error: 'Notices unavailable' }), { status: 503 }))
  vi.stubGlobal('fetch', fetch)
  const { container } = render(<PushToggle />)
  await waitFor(() => expect(fetch).toHaveBeenCalled())
  await act(async () => {})
  expect(container.innerHTML).toBe('')
})

test('shows nothing where the browser has no push', () => {
  const { container } = render(<PushToggle />)
  expect(container.innerHTML).toBe('')
})
