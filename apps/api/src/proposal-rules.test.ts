import { expect, test } from 'vitest'
import { sendBody, tooSoon, unseen } from './proposal-rules.js'

test('a new song needs the weeks of notice counted from today to the service date', () => {
  expect(tooSoon(2, true, '2026-12-08', '2026-12-20')).toBe('2026-12-22')
  expect(tooSoon(2, true, '2026-12-08', '2026-12-22')).toBeNull()
  expect(tooSoon(2, true, '2026-12-08', '2027-01-05')).toBeNull()
})

test('the rule does not apply to songs that are not new or when it is off', () => {
  expect(tooSoon(2, false, '2026-12-08', '2026-12-09')).toBeNull()
  expect(tooSoon(0, true, '2026-12-08', '2026-12-09')).toBeNull()
})

test('sending needs the version and at least one song, no repeats and no extra fields', () => {
  const ok = (body: unknown) => sendBody.safeParse(body).success
  expect(ok({ version: 0, songs: [{ songId: 'a' }, { title: '  Canto   conocido ' }] })).toBe(true)
  expect(ok({ songs: [{ songId: 'a' }] })).toBe(false)
  expect(ok({ version: 0, songs: [] })).toBe(false)
  expect(ok({ version: 0, songs: [{ songId: 'a' }, { songId: 'a' }] })).toBe(false)
  expect(ok({ version: 0, songs: [{ title: 'Canción' }, { title: 'cancion' }] })).toBe(false)
  expect(ok({ version: 0, songs: [{ title: ' ' }] })).toBe(false)
  expect(ok({ version: 0, songs: [{ title: 'x'.repeat(121) }] })).toBe(false)
  expect(ok({ version: 0, songs: [{ songId: 'a', title: 'b' }] })).toBe(false)
  expect(ok({ version: 0, songs: [{ songId: 'a' }], churchId: 'x' })).toBe(false)
  expect(ok({ version: 0, songs: Array.from({ length: 101 }, (_, i) => ({ songId: `s${i}` })) })).toBe(false)
})

test('a list is unseen until an editor looks after the last send', () => {
  const [early, late] = [new Date('2026-12-01T10:00:00Z'), new Date('2026-12-01T11:00:00Z')]
  expect(unseen({ proposedAt: null, seenAt: null })).toBe(false)
  expect(unseen({ proposedAt: early, seenAt: null })).toBe(true)
  expect(unseen({ proposedAt: early, seenAt: late })).toBe(false)
  expect(unseen({ proposedAt: late, seenAt: early })).toBe(true)
})
