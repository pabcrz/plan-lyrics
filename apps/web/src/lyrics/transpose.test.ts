import { expect, test } from 'vitest'
import { planTransposition, transposeChordPro as serverTranspose } from '../../../api/src/chord-rules'
import type { Lyrics } from './lyrics-model'
import { transposeBy, transposeLyrics } from './transpose'

// Solo textos inventados.
const source = '[G]Hola [D/F#]mundo [Em7]sí [Cmaj7]no [Bb]bemol [C#m7b5]sostenido'
const lyricsIn = (key: string | null, chordPro: string | null = source): Lyrics => ({
  version: 1, published: false, canEdit: false, key,
  sections: [{ ref: 'a', type: 'verso', typeName: 'Verso', label: null, text: 'Hola mundo sí no bemol sostenido', repeat: 1, chordPro }, { ref: 'b', type: 'coro', typeName: 'Coro', label: null, text: 'Sin acordes', repeat: 1, chordPro: null }],
})
const MAJOR = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B', 'C#', 'Gb']
const MINOR = ['Am', 'Em', 'F#m', 'Dm', 'Gm', 'Cm', 'Bbm', 'C#m', 'G#m', 'Ebm']

test('the phone transposes exactly like the server', () => {
  for (const modes of [MAJOR, MINOR]) {
    for (const base of modes) {
      for (const target of modes) {
        const plan = planTransposition(base, { toKey: target })
        if (!plan.ok) throw new Error(`${base}→${target}`)
        const moved = transposeLyrics(lyricsIn(base), target)
        const expected = plan.semitones === 0 ? source : serverTranspose(source, plan.semitones, plan.spelling)
        expect(moved?.sections[0]?.chordPro, `${base}→${target}`).toBe(expected)
        expect(moved?.key, `${base}→${target}`).toBe(plan.key)
        expect(moved?.semitones).toBe(plan.semitones)
      }
    }
  }
})

test('the words and the sections without chords stay as they are', () => {
  const moved = transposeLyrics(lyricsIn('G'), 'A')!
  expect(moved.sections[0]!.text).toBe('Hola mundo sí no bemol sostenido')
  expect(moved.sections[1]).toEqual(lyricsIn('G').sections[1])
})

test('another mode, or a song without a stored key, cannot be transposed', () => {
  expect(transposeLyrics(lyricsIn('G'), 'Em')).toBeNull()
  expect(transposeLyrics(lyricsIn(null), 'A')).toBeNull()
  expect(transposeLyrics(lyricsIn('G'), 'H')).toBeNull()
})

test('moving by semitones matches the server too, with or without a stored key', () => {
  const flats = '[Bb]Uno [Eb/Bb]dos [F]tres'
  for (const [key, chords] of [['G', source], ['Dm', source], [null, source], [null, flats]] as const) {
    for (let semitones = -11; semitones <= 11; semitones += 1) {
      const plan = planTransposition(key, { semitones }, [chords])
      if (!plan.ok) throw new Error(`${key} ${semitones}`)
      const moved = transposeBy(lyricsIn(key, chords), semitones)
      const expected = plan.semitones === 0 ? chords : serverTranspose(chords, plan.semitones, plan.spelling)
      expect(moved?.sections[0]?.chordPro, `${key} ${semitones}`).toBe(expected)
      expect(moved?.key, `${key} ${semitones}`).toBe(plan.key)
    }
  }
})
