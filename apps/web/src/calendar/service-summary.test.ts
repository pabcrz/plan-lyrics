import { expect, test } from 'vitest'
import { serviceSummary } from './service-summary'
import { service } from './test-utils'

const full = service({ title: 'Viernes 13', time: '19:30', songCount: 6, director: { id: 'p1', name: 'Jairo León' }, preaching: { topic: 'La gracia', preacher: { id: 'p3', name: 'Fernando Maya' } } })

test('who administers sees everything: topic, who directs, who preaches, the hour and the setlist', () => {
  expect(serviceSummary(full, 'full')).toEqual({ headline: 'La gracia', who: 'Dirige Jairo León · Predica Fernando Maya', when: '7:30 p.m.', songs: '6 canciones en el setlist' })
  // No topic yet: the date stands in; no preacher yet: it says so.
  expect(serviceSummary({ ...full, preaching: { topic: '', preacher: null } }, 'full')).toEqual({ headline: 'Viernes 13', who: 'Dirige Jairo León · Sin predicador', when: '7:30 p.m.', songs: '6 canciones en el setlist' })
})

test('the worship group only needs to know who directs and when, plus the setlist', () => {
  expect(serviceSummary(full, 'worship')).toEqual({ headline: 'Dirige Jairo León', who: '', when: '7:30 p.m.', songs: '6 canciones en el setlist' })
  expect(serviceSummary({ ...full, director: null, songCount: 0 }, 'worship')).toEqual({ headline: 'Sin director asignado', who: '', when: '7:30 p.m.', songs: 'Setlist sin preparar' })
})

test('who only preaches sees the topic and who preaches, and when', () => {
  expect(serviceSummary(full, 'preacher')).toEqual({ headline: 'La gracia', who: 'Predica Fernando Maya', when: '7:30 p.m.', songs: null })
  expect(serviceSummary({ ...full, preaching: { topic: '', preacher: null } }, 'preacher')).toEqual({ headline: 'Sin tema todavía', who: 'Sin predicador asignado', when: '7:30 p.m.', songs: null })
})

test('a church that does not use preaching shows no preaching in the full card', () => {
  expect(serviceSummary({ ...full, preaching: null }, 'full')).toEqual({ headline: 'Viernes 13', who: 'Dirige Jairo León', when: '7:30 p.m.', songs: '6 canciones en el setlist' })
})

test('what a member takes part in decides their card, whatever their usual profile is', () => {
  expect(serviceSummary({ ...full, access: { praise: false, preaching: true } }, 'worship')).toEqual(serviceSummary(full, 'preacher'))
  expect(serviceSummary({ ...full, access: { praise: true, preaching: false } }, 'full')).toEqual(serviceSummary(full, 'worship'))
  expect(serviceSummary({ ...full, access: { praise: true, preaching: true } }, 'preacher')).toEqual(serviceSummary(full, 'full'))
})
