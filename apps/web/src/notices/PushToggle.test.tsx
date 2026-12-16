// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { PushBell } from './PushBell'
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

test('the home invitation disappears once notices are on, and the bell turns them off', async () => {
  let current: object | null = null
  const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/x', toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/x' }), unsubscribe: vi.fn(async () => true) }
  const pushManager = { getSubscription: async () => current, subscribe: vi.fn(async () => (current = subscription)) }
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => ({ pushManager }) } })
  vi.stubGlobal('PushManager', class {})
  vi.stubGlobal('Notification', { permission: 'default', requestPermission: async () => 'granted' })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => (url === '/api/push/key' ? new Response(JSON.stringify({ key: 'public' })) : new Response(null, { status: 204 }))))
  render(<><PushToggle invite /><PushBell /></>)

  fireEvent.click(await screen.findByRole('button', { name: 'Activar avisos' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Activar avisos' })).toBeNull())
  // The invitation is gone from the page; turning them off is behind the bell.
  expect(screen.queryByRole('button', { name: 'Desactivar avisos' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Avisos' }))
  expect(await screen.findByText('Los avisos están activados en este dispositivo.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Desactivar avisos' }))
  // Back to the invitation on the page.
  await waitFor(() => expect(screen.getAllByRole('button', { name: 'Activar avisos' }).length).toBeGreaterThan(0))
  expect(subscription.unsubscribe).toHaveBeenCalled()
})

test('no bell where the browser has no push, and no invitation when notices are blocked', async () => {
  const { container } = render(<><PushToggle invite /><PushBell /></>)
  expect(container.innerHTML).toBe('')
  cleanup()
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => ({ pushManager: { getSubscription: async () => null } }) } })
  vi.stubGlobal('PushManager', class {})
  vi.stubGlobal('Notification', { permission: 'denied' })
  render(<><PushToggle invite /><PushBell /></>)
  fireEvent.click(await screen.findByRole('button', { name: 'Avisos' }))
  expect(await screen.findByText(/Los avisos están bloqueados/)).toBeTruthy()
  expect(screen.getAllByText(/Los avisos están bloqueados/)).toHaveLength(1)
})
