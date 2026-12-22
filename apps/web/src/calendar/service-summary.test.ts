import { expect, test } from 'vitest'
import { serviceSummary } from './service-summary'
import { service } from './test-utils'

const full = service({ title: 'Viernes 13', time: '19:30', songCount: 6, director: { id: 'p1', name: 'Jairo León' }, preaching: { topic: 'La gracia', preacher: { id: 'p3', name: 'Fernando Maya' } } })
const directs = { role: 'Dirige', name: 'Jairo León' }
const preaches = { role: 'Predica', name: 'Fernando Maya' }

const nobodyPreaches = { role: 'Predica', name: 'Sin asignar' }

// The API sends nothing of preaching to a member without that side.
const member = (praise: boolean, preaching: boolean) => ({ ...full, preaching: preaching ? full.preaching : null, access: { praise, preaching } })

test('who administers sees everything: topic, who directs, who preaches, the hour and the setlist', () => {
  expect(serviceSummary(full)).toEqual({ headline: 'La gracia', topic: '', people: [directs, preaches], when: '7:30 p.m.', songs: '6 canciones en el setlist' })
})

test('with no topic the card says so, and still says who does what', () => {
  expect(serviceSummary({ ...full, preaching: { topic: '', preacher: null } })).toMatchObject({ headline: 'Sin tema', people: [directs, nobodyPreaches] })
  // Nothing stored yet in a church that preaches: who edits still has to assign it.
  expect(serviceSummary({ ...full, preaching: null }, true)).toMatchObject({ headline: 'Sin tema', people: [directs, nobodyPreaches] })
})

test('a church that does not use preaching shows no topic at all, only who directs', () => {
  expect(serviceSummary({ ...full, preaching: null }, false)).toMatchObject({ headline: '', topic: '', people: [directs] })
})

test('a member without the preaching side reads who directs and the setlist, nothing of preaching', () => {
  expect(serviceSummary(member(true, false), true)).toEqual({ headline: '', topic: '', people: [directs], when: '7:30 p.m.', songs: '6 canciones en el setlist' })
  expect(serviceSummary({ ...member(true, false), director: null, songCount: 0 })).toMatchObject({ people: [{ role: 'Dirige', name: 'Sin asignar' }], songs: 'Setlist sin preparar' })
})

test('who preaches also reads who directs, and gets no setlist of a service they do not play in', () => {
  expect(serviceSummary(member(false, true))).toMatchObject({ headline: 'La gracia', people: [directs, preaches], songs: null })
})

test('the setlist of a draft is pending for a member, never for who edits', () => {
  expect(serviceSummary({ ...member(true, false), status: 'DRAFT' }).songs).toBe('Setlist pendiente')
  expect(serviceSummary({ ...full, status: 'DRAFT' }).songs).toBe('6 canciones en el setlist')
})

test('a special name leads, with the topic below it only for who reads preaching', () => {
  const special = { title: 'Santa Cena' }
  expect(serviceSummary({ ...full, ...special })).toMatchObject({ headline: 'Santa Cena', topic: 'La gracia', people: [directs, preaches] })
  expect(serviceSummary({ ...member(true, false), ...special })).toMatchObject({ headline: 'Santa Cena', topic: '', people: [directs] })
  expect(serviceSummary({ ...full, ...special, preaching: { topic: '', preacher: null } })).toMatchObject({ headline: 'Santa Cena', topic: 'Sin tema' })
})

test('who directs reads the name of who preaches, without the topic', () => {
  const theirs = { ...member(true, false), preaching: { topic: '', preacher: { id: 'p3', name: 'Fernando Maya' } } }
  expect(serviceSummary(theirs, true)).toMatchObject({ headline: '', topic: '', people: [directs, preaches] })
  expect(serviceSummary({ ...theirs, preaching: { topic: '', preacher: null } }, true).people).toEqual([directs])
})
