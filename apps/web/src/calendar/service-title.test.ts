import { expect, test } from 'vitest'
import { serviceTitle, specialName } from './service-title'

test('the title is only the day: nobody\'s name goes in it, so it never goes stale', () => {
  expect(serviceTitle({ date: '2026-11-27' })).toBe('Viernes 27')
  expect(serviceTitle({ date: '2026-12-04', slot: 'SINGLE' })).toBe('Viernes 4')
})

test('a Sunday with two services says which', () => {
  expect(serviceTitle({ date: '2026-11-29', slot: 'MORNING' })).toBe('Domingo 29 mañana')
  expect(serviceTitle({ date: '2026-11-29', slot: 'AFTERNOON' })).toBe('Domingo 29 tarde')
})

test('only a title somebody wrote is a special name: generated ones, current or old, are not', () => {
  for (const title of ['Viernes 27', 'Domingo 29 mañana', 'Sábado 5 tarde', 'Miércoles 2', 'Viernes 27 - Jairo', 'Domingo 29 mañana - José']) expect(specialName(title)).toBe('')
  expect(specialName('Santa Cena')).toBe('Santa Cena')
  expect(specialName('Domingo 13 - Santa Cena')).toBe('Domingo 13 - Santa Cena')
  expect(specialName('Viernes de oración')).toBe('Viernes de oración')
})
