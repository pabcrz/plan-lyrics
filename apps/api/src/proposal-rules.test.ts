import { expect, test } from 'vitest'
import { acceptBody, sendBody, tooSoon } from './proposal-rules.js'

test('a new song needs the weeks of notice counted from today to the service date', () => {
  expect(tooSoon(2, true, '2026-12-08', '2026-12-20')).toBe('2026-12-22')
  expect(tooSoon(2, true, '2026-12-08', '2026-12-22')).toBeNull()
  expect(tooSoon(2, true, '2026-12-08', '2027-01-05')).toBeNull()
})

test('the rule does not apply to songs that are not new or when it is off', () => {
  expect(tooSoon(2, false, '2026-12-08', '2026-12-09')).toBeNull()
  expect(tooSoon(0, true, '2026-12-08', '2026-12-09')).toBeNull()
})

test('sending needs at least one song, no repeats and no extra fields', () => {
  expect(sendBody.safeParse({ songIds: ['a', 'b'] }).success).toBe(true)
  expect(sendBody.safeParse({ songIds: [] }).success).toBe(false)
  expect(sendBody.safeParse({ songIds: ['a', 'a'] }).success).toBe(false)
  expect(sendBody.safeParse({ songIds: ['a'], churchId: 'x' }).success).toBe(false)
  expect(sendBody.safeParse({ songIds: Array.from({ length: 101 }, (_, i) => `s${i}`) }).success).toBe(false)
})

test('accepting takes the final list, which can be empty, still without repeats or extra fields', () => {
  const sentAt = '2026-11-12T18:00:00.000Z'
  expect(acceptBody.safeParse({ songIds: [], sentAt }).success).toBe(true)
  expect(acceptBody.safeParse({ songIds: ['a', 'a'], sentAt }).success).toBe(false)
  expect(acceptBody.safeParse({ songIds: ['a'], sentAt, extra: 1 }).success).toBe(false)
  expect(acceptBody.safeParse({ songIds: ['a'] }).success).toBe(false)
})
