import { afterEach, expect, test, vi } from 'vitest'
import { ApiError } from '../calendar/api'
import { forgetCache } from '../offline-cache'
import { flushPendingPreferences, keepPending } from './song-preferences'

afterEach(() => { localStorage.clear(); vi.restoreAllMocks() })

test('signing out drops pending changes', async () => {
  keepPending('c-a', { key: 'A', note: 'capo 1' })
  forgetCache()
  const api = vi.fn(async () => undefined as never)
  await flushPendingPreferences(api)
  expect(api).not.toHaveBeenCalled()
  expect(localStorage.getItem('plan-lyrics.pending-preferences')).toBeNull()
})

test('a change the server refuses is dropped; one that fails for the network stays for later', async () => {
  keepPending('c-a', { key: 'A', note: null })
  keepPending('c-b', { key: 'D', note: null })
  const api = vi.fn(async (path: string): Promise<never> => { throw path.endsWith('c-a') ? new ApiError(404) : new TypeError('Failed to fetch') })
  await flushPendingPreferences(api)
  expect(api).toHaveBeenCalledTimes(2)
  expect(JSON.parse(localStorage.getItem('plan-lyrics.pending-preferences')!)).toEqual({ 'c-b': { key: 'D', note: null } })
})
