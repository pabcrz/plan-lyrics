import { expect, test } from 'vitest'
import { duty, isPushEndpoint, listOf, notices } from './notice-rules.js'

const friday = '2026-11-13'
const entry = { songId: 'a', moment: null, momentId: null, key: 'G', link: null, arrangement: null }

test('one phrase per person, whatever they hold', () => {
  expect(duty(false, ['Batería'])).toBe('tocas Batería')
  expect(duty(true, ['Voces', 'Piano'])).toBe('diriges, cantas y tocas Piano')
  expect(duty(true, [])).toBe('diriges')
})

test('publishing tells each person their part', () => {
  const after = { ...listOf([entry]), team: { ana: 'tocas Batería' } }
  expect([...notices(friday, null, after)]).toEqual([['ana', 'Viernes 13: tocas Batería. Ya está la lista']])
  expect([...notices(friday, null, { ...listOf([]), team: after.team })]).toEqual([['ana', 'Viernes 13: tocas Batería']])
})

test('a list change tells the whole team', () => {
  const before = { ...listOf([entry]), team: { ana: 'tocas Batería', beto: 'diriges' } }
  expect([...notices(friday, before, { ...before, ...listOf([{ ...entry, key: 'A' }]) })]).toEqual([
    ['ana', 'Viernes 13: cambió la lista'], ['beto', 'Viernes 13: cambió la lista'],
  ])
  expect(notices(friday, before, before).size).toBe(0)
})

test('an assignment change tells only who joined, left or changed', () => {
  const before = { ...listOf([entry]), team: { ana: 'tocas Batería', beto: 'diriges', caro: 'cantas' } }
  const after = { ...listOf([entry]), team: { ana: 'tocas Piano', beto: 'diriges', dani: 'cantas' } }
  expect(Object.fromEntries(notices(friday, before, after))).toEqual({
    ana: 'Viernes 13: ahora tocas Piano',
    dani: 'Viernes 13: cantas. Ya está la lista',
    caro: 'Viernes 13: ya no participas',
  })
})

test('only known push services are accepted', () => {
  for (const url of ['https://fcm.googleapis.com/fcm/send/x', 'https://web.push.apple.com/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-by3p.notify.windows.com/w/?token=x']) expect(isPushEndpoint(url)).toBe(true)
  for (const url of ['http://fcm.googleapis.com/x', 'https://example.com/x', 'https://push.apple.com.evil.test/x', 'https://127.0.0.1/x', 'https://fcm.googleapis.com:8443/x', 'nope']) expect(isPushEndpoint(url)).toBe(false)
})
