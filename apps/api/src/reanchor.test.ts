import { expect, test } from 'vitest'
import { reanchor } from './reanchor.js'

// Invented text only.
const source = '[G]Camino bajo el [C]cielo\nllevo mi [D]canto'
const oldText = 'Camino bajo el cielo\nllevo mi canto'

test('an unchanged text keeps every chord where it was', () => {
  expect(reanchor(source, oldText)).toEqual({ chordPro: source, review: false })
})

test('an accent, a comma or a capital fixed keeps the chords on their words, with nothing to review', () => {
  expect(reanchor(source, 'Camino, bajo el ciélo\nLlevo mi canto')).toEqual({ chordPro: '[G]Camino, bajo el [C]ciélo\nLlevo mi [D]canto', review: false })
})

test('a new line or word does not move the chords of the others', () => {
  expect(reanchor(source, 'Una línea nueva\nCamino siempre bajo el cielo\nllevo mi canto')).toEqual({ chordPro: 'Una línea nueva\n[G]Camino siempre bajo el [C]cielo\nllevo mi [D]canto', review: false })
})

test('a replaced word keeps its chord in place and asks for review', () => {
  expect(reanchor(source, 'Camino bajo el monte\nllevo mi canto')).toEqual({ chordPro: '[G]Camino bajo el [C]monte\nllevo mi [D]canto', review: true })
})

test('a chord whose words were removed is dropped, never silently', () => {
  expect(reanchor(source, 'Camino bajo el cielo')).toEqual({ chordPro: '[G]Camino bajo el [C]cielo', review: true })
  expect(reanchor('llevo mi [D]canto', 'otra cosa distinta por completo')).toEqual({ chordPro: null, review: true })
})

test('a chord after the last word and custom suffixes survive', () => {
  expect(reanchor('[Gsus4]Camino[D]', 'Camino.')).toEqual({ chordPro: '[Gsus4]Camino.[D]', review: false })
})
