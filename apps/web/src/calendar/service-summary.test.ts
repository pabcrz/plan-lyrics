import { expect, test } from 'vitest'
import { serviceSummary } from './service-summary'
import { service } from './test-utils'

const full = service({ title: 'Viernes 13', time: '19:30', songCount: 6, director: { id: 'p1', name: 'Jairo León' }, preaching: { topic: 'La gracia', preacher: { id: 'p3', name: 'Fernando Maya' } } })
const directs = { role: 'Dirige', name: 'Jairo León' }
const preaches = { role: 'Predica', name: 'Fernando Maya' }
const nobodyPreaches = { role: 'Predica', name: 'Sin asignar' }

test('who administers sees everything: topic, who directs, who preaches, the hour and the setlist', () => {
  expect(serviceSummary(full, 'full')).toEqual({ headline: 'La gracia', topic: '', people: [directs, preaches], when: '7:30 p.m.', songs: '6 canciones en el setlist' })
})

test('with no topic the card says so, and still says who does what', () => {
  expect(serviceSummary({ ...full, preaching: { topic: '', preacher: null } }, 'full')).toMatchObject({ headline: 'Sin tema', people: [directs, nobodyPreaches] })
  // Nothing stored yet in a church that preaches: it is still missing.
  expect(serviceSummary({ ...full, preaching: null }, 'full', true)).toMatchObject({ headline: 'Sin tema', people: [directs, nobodyPreaches] })
})

test('a church that does not use preaching shows no topic at all, only who directs', () => {
  expect(serviceSummary({ ...full, preaching: null }, 'full', false)).toMatchObject({ headline: '', topic: '', people: [directs] })
})

test('the worship group gets who directs, with no headline and nothing of preaching, plus the hour and setlist', () => {
  expect(serviceSummary(full, 'worship', true)).toEqual({ headline: '', topic: '', people: [directs], when: '7:30 p.m.', songs: '6 canciones en el setlist' })
  expect(serviceSummary({ ...full, director: null, songCount: 0 }, 'worship')).toMatchObject({ people: [{ role: 'Dirige', name: 'Sin asignar' }], songs: 'Setlist sin preparar' })
})

test('who only preaches sees the topic and who preaches, and when', () => {
  expect(serviceSummary(full, 'preacher')).toEqual({ headline: 'La gracia', topic: '', people: [preaches], when: '7:30 p.m.', songs: null })
  expect(serviceSummary({ ...full, preaching: { topic: '', preacher: null } }, 'preacher')).toMatchObject({ headline: 'Sin tema', people: [nobodyPreaches] })
})

test('what a member takes part in decides their card, whatever their usual profile is', () => {
  expect(serviceSummary({ ...full, access: { praise: false, preaching: true } }, 'worship')).toEqual(serviceSummary(full, 'preacher'))
  expect(serviceSummary({ ...full, access: { praise: true, preaching: false } }, 'full')).toEqual(serviceSummary(full, 'worship'))
  expect(serviceSummary({ ...full, access: { praise: true, preaching: true } }, 'preacher')).toEqual(serviceSummary(full, 'full'))
})

test('a special name leads for everyone, and each one still reads only their side below it', () => {
  const special = { ...full, title: 'Santa Cena' }
  expect(serviceSummary(special, 'full')).toMatchObject({ headline: 'Santa Cena', topic: 'La gracia', people: [directs, preaches] })
  expect(serviceSummary(special, 'worship')).toMatchObject({ headline: 'Santa Cena', topic: '', people: [directs] })
  expect(serviceSummary(special, 'preacher')).toMatchObject({ headline: 'Santa Cena', topic: 'La gracia', people: [preaches] })
  expect(serviceSummary({ ...special, preaching: { topic: '', preacher: null } }, 'full')).toMatchObject({ headline: 'Santa Cena', topic: 'Sin tema' })
})
