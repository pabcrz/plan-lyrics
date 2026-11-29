import { describe, expect, test } from 'vitest'
import { linesToPlain, parsePasted, plainToLines } from './plain-text'

// Only invented words and progressions.
const none = new Set<string>()
const lines = (source: string) => plainToLines(source, none).lines

describe('chords above lyrics', () => {
  test('go to the column they sit on', () => {
    expect(lines('E     Bm7\nuno dos tres')).toEqual([{ text: 'uno dos tres', chords: [{ offset: 0, chord: 'E' }, { offset: 6, chord: 'Bm7' }] }])
    expect(lines('     E     Bm7\n uno dos tres')).toEqual([{ text: 'uno dos tres', chords: [{ offset: 4, chord: 'E' }, { offset: 10, chord: 'Bm7' }] }])
  })

  test.each(['E     Bm7\nuno dos tres', 'solo letra\n\notra línea', '|E - - - |Bm7 - - - |', 'E    Bm7', 'E        Bm7\nfin'])('round trips %j', source => {
    expect(linesToPlain(lines(source))).toBe(source.replace('E        Bm7\nfin', 'E  Bm7\nfin'))
  })

  test('chords past the end or on the same spot are separated, never dropped', () => {
    expect(linesToPlain([{ text: 'ab', chords: [{ offset: 0, chord: 'Asus2' }, { offset: 1, chord: 'E' }, { offset: 2, chord: 'B' }] }])).toBe('Asus2 E B\nab')
  })

  test('a line of words that starts like a chord is lyrics; uncommon chords are reported, and recognized once accepted', () => {
    expect(plainToLines('A lo lejos', none)).toEqual({ lines: [{ text: 'A lo lejos', chords: [] }], unknown: [] })
    expect(plainToLines('Gsus2add11\nuno', none).unknown).toEqual(['Gsus2add11'])
    expect(plainToLines('E   Hzz  Cfoo\nuno', none).unknown).toEqual([])
    expect(plainToLines('Gsus2add11\nuno', new Set(['sus2add11']))).toEqual({ lines: [{ text: 'uno', chords: [{ offset: 0, chord: 'Gsus2add11' }] }], unknown: [] })
  })
})

describe('a pasted song', () => {
  const song = (source: string) => parsePasted(source, none)
  const summary = (source: string) => { const result = song(source); return { sections: result.sections.map(item => `${item.kind}:${item.label}`), order: result.order.map(item => `${item.index}x${item.times}`) } }

  test('reads headings, their repetitions and the kinds', () => {
    expect(summary('Intro: |E - - - |\n\nEstrofa.\nuno\n\nPrecoro:\ndos\n\nCoro. (x2)\ntres\n\nPuente (x3)\ncuatro\n\nInstrumental.\nE   B\n\nFinal:\ncinco')).toEqual({
      sections: ['INTRO:Intro', 'VERSE:Estrofa', 'VERSE:Precoro', 'CHORUS:Coro', 'BRIDGE:Puente', 'INTRO:Instrumental', 'CLOSING:Final'],
      order: ['0x1', '1x1', '2x1', '3x2', '4x3', '5x1', '6x1'],
    })
    expect(song('Intro2. |E - |').sections[0]).toMatchObject({ label: 'Intro 2', lines: [{ text: '| - |', chords: [{ offset: 1, chord: 'E' }] }] })
    expect(summary('Coro de ángeles').sections).toEqual(['VERSE:Estrofa 1'])
  })

  test('stores identical blocks once, numbers different ones and lets a bare heading repeat', () => {
    expect(summary('Coro.\nE\nuno\n\nEstrofa.\ndos\n\nCoro.\nE\nuno\n\nCoro.\nA\nuno\n\nEstrofa.')).toEqual({
      sections: ['CHORUS:Coro', 'VERSE:Estrofa', 'CHORUS:Coro 2'], order: ['0x1', '1x1', '0x1', '2x1', '1x1'],
    })
  })

  test('without headings splits by blank lines', () => {
    expect(summary('uno\ndos\n\ntres\n\n\nuno\ndos')).toEqual({ sections: ['VERSE:Estrofa 1', 'VERSE:Estrofa 2'], order: ['0x1', '1x1', '0x1'] })
  })

  test('turns tabs into spaces and drops the header box and footer of a downloaded text', () => {
    const result = song('+------+\n| ARTISTA: nadie |\n+------+\n\nCoro.\n\tuno\n________________\nnota del transcriptor\nD2\n|e 0')
    expect(result.sections).toEqual([{ kind: 'CHORUS', label: 'Coro', lines: [{ text: '    uno', chords: [] }] }])
  })
})
