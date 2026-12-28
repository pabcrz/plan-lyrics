import { expect, test } from 'vitest'
import { withCurrent } from './unsent'

const list = (ids: string) => ids.split('').map((id) => ({ id, title: id, author: '' }))
const join = (base: string, picked: string, current: string) => withCurrent({ base: base.split(''), picked: list(picked) }, list(current)).map((song) => song.title).join('')

test('keeps what the director added, removed and ordered, and takes what the team added or removed', () => {
  expect(join('abc', 'cbax', 'abc')).toBe('cbax')
  expect(join('abc', 'ab', 'abcd')).toBe('abd')
  expect(join('abc', 'abcx', 'ac')).toBe('acx')
  expect(join('abc', 'cba', 'aebc')).toBe('cbae')
  expect(join('ab', 'ab', 'eab')).toBe('eab')
  expect(join('ab', 'abx', 'abx')).toBe('abx')
})

test('a written title is the same song whatever its case or accents', () => {
  const typed = { title: 'Canción', author: '' }
  expect(withCurrent({ base: [], picked: [typed] }, [])).toEqual([typed])
  expect(withCurrent({ base: ['titulo:cancion'], picked: [typed] }, [])).toEqual([])
})

test('a written title that already reached the list is that song, not a second one', () => {
  const saved = { id: 'x1', title: 'Canto conocido', author: '', pending: true }
  expect(withCurrent({ base: [], picked: [{ title: 'canto conocido', author: '' }] }, [saved])).toEqual([saved])
})
