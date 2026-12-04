import { parseKey, parseLines, semitonesBetween, serializeLines } from './chords'
import type { Lyrics } from './lyrics-model'

/**
 * La transposición del servidor (`apps/api/src/chord-rules.ts`), en el teléfono: así se mueve de tono sin red y sin
 * peticiones. `transpose.test.ts` compara ambas; si cambias una, cambia la otra.
 */
type Spelling = 'sharp' | 'flat'
const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']
const MAJOR_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
const MINOR_NAMES = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm']
const NOTE = /^([A-G][#b]?)(.*?)(?:\/([A-G][#b]?))?$/
const mod = (value: number) => ((value % 12) + 12) % 12

/** Sostenidos o bemoles según la tonalidad: su propia alteración y, si no tiene, su armadura. */
export function keySpelling(name: string): Spelling {
  if (name[1] === '#') return 'sharp'
  if (name[1] === 'b') return 'flat'
  return (name.endsWith('m') ? ['Dm', 'Gm', 'Cm', 'Fm'] : ['F']).includes(name) ? 'flat' : 'sharp'
}

/** La tonalidad movida `semitones`, con su grafía habitual y el mismo modo; `null` si el nombre no es una tonalidad. */
export function transposeKeyName(name: string, semitones: number) {
  const key = parseKey(name)
  return key ? (key.minor ? MINOR_NAMES : MAJOR_NAMES)[mod(key.pitch + semitones)]! : null
}

export const sameMode = (a: string, b: string) => semitonesBetween(a, b) !== null

const pitchOf = (note: string) => parseKey(note)!.pitch

/** Mueve la raíz y el bajo de un acorde; el resto (calidad y extensiones) queda igual. */
function transposeChord(token: string, semitones: number, spelling: Spelling) {
  const match = NOTE.exec(token)
  if (!match) return token
  const names = spelling === 'sharp' ? SHARPS : FLATS
  const move = (note: string) => names[mod(pitchOf(note) + semitones)]!
  return `${move(match[1]!)}${match[2]}${match[3] ? `/${move(match[3])}` : ''}`
}

const transposeChordPro = (source: string, semitones: number, spelling: Spelling) =>
  serializeLines(parseLines(source).map((line) => ({ ...line, chords: line.chords.map((mark) => ({ ...mark, chord: transposeChord(mark.chord, semitones, spelling) })) })))

/**
 * La letra en otra tonalidad del mismo modo, calculada aquí; `null` si no tiene tono guardado o `toKey` es de otro modo.
 * Las palabras no cambian; con cero medios tonos los acordes quedan como están guardados.
 */
export function transposeLyrics<T extends Pick<Lyrics, 'key' | 'sections'>>(lyrics: T, toKey: string): (T & { semitones: number }) | null {
  const semitones = lyrics.key === null ? null : semitonesBetween(lyrics.key, toKey)
  if (semitones === null) return null
  const spelling = keySpelling(toKey)
  return {
    ...lyrics, key: transposeKeyName(toKey, 0), semitones,
    sections: lyrics.sections.map((section) => (section.chordPro && semitones !== 0 ? { ...section, chordPro: transposeChordPro(section.chordPro, semitones, spelling) } : section)),
  }
}
