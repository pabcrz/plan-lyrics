import { describe, expect, test } from 'vitest'
import { CHORD_LIMITS, parseChordPro } from './chord-rules.js'
import { LYRICS_LIMITS, lyricsBody, sectionTypeBody, sectionTypeConflict, orderOf, publicLyrics, sectionName, transposeLyrics, transposeQuery } from './lyrics-rules.js'

// Every text below is invented for these tests.
const section = (over: Record<string, unknown> = {}) => ({ type: 'verso', text: 'Línea ficticia uno\nLínea ficticia dos', ...over })
const body = (over: Record<string, unknown> = {}) => ({ version: 0, sections: [section()], ...over })
const parse = (value: unknown) => lyricsBody.safeParse(value)

describe('cuerpo de la letra', () => {
  test('takes the type of each section as an id, in the order given (that it exists is checked with the database)', () => {
    const types = ['intro', 'verso', 'coro', 'final']
    const result = parse(body({ sections: types.map(type => section({ type })) }))
    expect(result.success && result.data.sections.map(item => item.type)).toEqual(types)
  })

  test('refuses a missing or empty type, the old kind, an unknown field and a missing or invalid version', () => {
    expect(parse(body({ sections: [{ text: 'x' }] })).success).toBe(false)
    expect(parse(body({ sections: [section({ type: '' })] })).success).toBe(false)
    expect(parse(body({ sections: [section({ kind: 'VERSE' })] })).success).toBe(false)
    expect(parse(body({ extra: true })).success).toBe(false)
    expect(parse(body({ sections: [section({ chords: 'G C' })] })).success).toBe(false)
    expect(parse({ sections: [section()] }).success).toBe(false)
    expect(parse(body({ version: -1 })).success).toBe(false)
    expect(parse(body({ version: 1.5 })).success).toBe(false)
  })

  test('normalizes line breaks and trims text and label but keeps inner lines', () => {
    const result = parse(body({ sections: [section({ label: '  Parte   1 ', text: '\r\n  Uno  \r\n\r\nDos \n\n' })] }))
    expect(result.success && result.data.sections[0]).toEqual({ type: 'verso', label: 'Parte 1', text: 'Uno\n\nDos', repeat: 1 })
  })

  test('a section needs text, and an empty label means no label', () => {
    expect(parse(body({ sections: [section({ text: '  \n ' })] })).success).toBe(false)
    const result = parse(body({ sections: [section({ label: '   ' })] }))
    expect(result.success && result.data.sections[0]?.label).toBeNull()
  })

  test('repeat defaults to 1 and stays within its limits', () => {
    const repeats = (repeat: unknown) => parse(body({ sections: [section({ repeat })] })).success
    const plain = parse(body())
    expect(plain.success && plain.data.sections[0]?.repeat).toBe(1)
    expect(repeats(LYRICS_LIMITS.maxRepeat)).toBe(true)
    expect(repeats(0)).toBe(false)
    expect(repeats(LYRICS_LIMITS.maxRepeat + 1)).toBe(false)
    expect(repeats(2.5)).toBe(false)
  })

  test('bounds the number of sections and the size of text and label', () => {
    const many = (count: number) => Array.from({ length: count }, () => section())
    expect(parse(body({ sections: many(LYRICS_LIMITS.maxSections) })).success).toBe(true)
    expect(parse(body({ sections: many(LYRICS_LIMITS.maxSections + 1) })).success).toBe(false)
    expect(parse(body({ sections: [section({ text: 'a'.repeat(LYRICS_LIMITS.maxText) })] })).success).toBe(true)
    expect(parse(body({ sections: [section({ text: 'a'.repeat(LYRICS_LIMITS.maxText + 1) })] })).success).toBe(false)
    expect(parse(body({ sections: [section({ label: 'a'.repeat(LYRICS_LIMITS.maxLabel + 1) })] })).success).toBe(false)
  })

  test('refuses control characters in text and label', () => {
    expect(parse(body({ sections: [section({ text: 'hola\u0000mundo' })] })).success).toBe(false)
    expect(parse(body({ sections: [section({ label: 'a\u0007b' })] })).success).toBe(false)
  })

  test('published is optional (absent keeps the stored value) and must be a boolean', () => {
    const plain = parse(body())
    expect(plain.success && 'published' in plain.data).toBe(false)
    expect(parse(body({ published: false, sections: [] })).success).toBe(true)
    expect(parse(body({ published: 'yes' })).success).toBe(false)
  })

  test('an empty lyrics cannot be published', () => {
    expect(parse(body({ published: true, sections: [] })).success).toBe(false)
    expect(parse(body({ published: true })).success).toBe(true)
  })
})

describe('letra pública', () => {
  const stored = (published: boolean) => ({ published, sections: [{ type: { name: 'Coro' }, label: '2', text: 'Texto ficticio', repeat: 2, position: 0 }] })

  test('an unpublished or missing lyrics is not shown, and both look the same', () => {
    expect(publicLyrics(stored(false))).toBeNull()
    expect(publicLyrics(undefined)).toBeNull()
  })

  test('a published lyrics shows only the name (type and numbering), text and repeat', () => {
    expect(publicLyrics(stored(true))).toEqual([{ name: 'Coro 2', text: 'Texto ficticio', repeat: 2 }])
  })

  test('a section is named by its type plus its optional numbering', () => {
    expect(sectionName('Coro', '2')).toBe('Coro 2')
    expect(sectionName('Final', null)).toBe('Final')
  })

  test('a published lyrics with no sections is not shown', () => {
    expect(publicLyrics({ published: true, sections: [] })).toBeNull()
  })
})

describe('acordes en el cuerpo de la letra', () => {
  const chorded = (over: Record<string, unknown> = {}) => section({ text: undefined, chordPro: '[G]Luz de la [Em]mañana\n[C]Canto [D]hoy', ...over })
  const first = (value: unknown) => { const result = parse(body({ sections: [value] })); return result.success ? result.data.sections[0] : undefined }

  test('the clean text is derived from the chords when it is omitted', () => {
    expect(first(chorded())).toEqual({ type: 'verso', label: null, text: 'Luz de la mañana\nCanto hoy', chordPro: '[G]Luz de la [Em]mañana\n[C]Canto [D]hoy', repeat: 1 })
  })

  test('a text that is sent must be exactly the chorded one without its marks', () => {
    expect(first(chorded({ text: 'Luz de la mañana\nCanto hoy' }))?.text).toBe('Luz de la mañana\nCanto hoy')
    expect(first(chorded({ text: 'Luz de la mañana\nCanto ayer' }))).toBeUndefined()
    expect(first(chorded({ text: '' }))).toBeUndefined()
  })

  test('omitting chordPro is not the same as sending null, and a chordPro without marks is plain text', () => {
    expect(first(section())).toEqual({ type: 'verso', label: null, text: 'Línea ficticia uno\nLínea ficticia dos', repeat: 1 })
    expect(first(section())).not.toHaveProperty('chordPro', null)
    expect(first(section({ chordPro: null }))?.chordPro).toBeNull()
    // Marks that carry no chord at all are the same as no chords.
    expect(first(section({ text: undefined, chordPro: 'solo texto' }))).toMatchObject({ text: 'solo texto', chordPro: null })
  })

  test('refuses an invalid, empty or unknown mark and a section with neither text nor chords', () => {
    for (const chordPro of ['[Hm]x', '[Am', 'x]', '[]x', 'texto [libre]', '']) expect(first(chorded({ chordPro })), chordPro).toBeUndefined()
    expect(first({ type: 'verso' })).toBeUndefined()
    expect(first(section({ chordPro: 5 }))).toBeUndefined()
  })

  test('normalizes line breaks and edges like the text, and refuses control characters and excess size', () => {
    expect(first(chorded({ chordPro: '\r\n [G]Uno \r\n\r\n[C]Dos  \n' }))).toMatchObject({ text: 'Uno\n\nDos', chordPro: '[G]Uno\n\n[C]Dos' })
    expect(first(chorded({ chordPro: '[G]hola\u0000' }))).toBeUndefined()
    expect(first(chorded({ chordPro: `[G]${'a'.repeat(LYRICS_LIMITS.maxText)}` }))).toBeDefined()
    expect(first(chorded({ chordPro: `[G]${'a'.repeat(LYRICS_LIMITS.maxText + 1)}` }))).toBeUndefined()
  })

  test('the tonality is optional (absent keeps the stored one), nullable and must be a note with an optional m', () => {
    const plain = parse(body())
    expect(plain.success && 'key' in plain.data).toBe(false)
    expect(parse(body({ key: 'Em' })).success).toBe(true)
    expect(parse(body({ key: null })).success).toBe(true)
    for (const key of ['', 'H', 'em', 'G7', 'Gmaj', ' G', 5]) expect(parse(body({ key })).success, String(key)).toBe(false)
  })
})

describe('parámetros de transposición', () => {
  test('reads semitones as a signed integer and a target key; nothing is a no transposition', () => {
    expect(transposeQuery({})).toEqual({ ok: true, request: null })
    expect(transposeQuery({ semitones: '3' })).toEqual({ ok: true, request: { semitones: 3 } })
    expect(transposeQuery({ semitones: '-2' })).toEqual({ ok: true, request: { semitones: -2 } })
    expect(transposeQuery({ toKey: 'F#m' })).toEqual({ ok: true, request: { toKey: 'F#m' } })
    expect(transposeQuery({ other: 'x' })).toEqual({ ok: true, request: null })
  })

  test('refuses non numeric, fractional, huge, empty or combined parameters', () => {
    for (const query of [{ semitones: 'x' }, { semitones: '1.5' }, { semitones: '' }, { semitones: '+2' }, { semitones: '123' }, { toKey: '' }, { toKey: 'H' }, { semitones: '1', toKey: 'A' }])
      expect(transposeQuery(query), JSON.stringify(query)).toEqual({ ok: false })
  })
})

describe('transposición de una letra', () => {
  const sections = [{ text: 'a', chordPro: '[G]a [Em]b' }, { text: 'c', chordPro: null }, { text: 'd', chordPro: '[D/F#]d' }]

  test('moves every chorded section and the key, and leaves the rest as it is', () => {
    expect(transposeLyrics('G', sections, { semitones: 3 })).toEqual({
      key: 'Bb', semitones: 3,
      sections: [{ text: 'a', chordPro: '[Bb]a [Gm]b' }, { text: 'c', chordPro: null }, { text: 'd', chordPro: '[F/A]d' }],
    })
  })

  test('to a target key, and a refusal when it cannot be done', () => {
    expect(transposeLyrics('Em', [{ chordPro: '[Em]x [C]y' }], { toKey: 'Gm' })?.sections).toEqual([{ chordPro: '[Gm]x [Eb]y' }])
    expect(transposeLyrics('Em', sections, { toKey: 'G' })).toBeNull()
    expect(transposeLyrics(null, sections, { toKey: 'G' })).toBeNull()
  })

  test('refuses to guess when the stored chords are corrupt', () => {
    expect(() => transposeLyrics('G', [{ chordPro: '[Zz]x' }], { semitones: 2 })).toThrow()
  })
})

describe('acordes: normalización y compatibilidad', () => {
  const only = (chordPro: string) => { const result = parse(body({ sections: [{ type: 'verso', chordPro }] })); return result.success ? result.data.sections[0] : undefined }

  test('the derived text always matches what the stored chordPro parses to, even with spaces at a mark', () => {
    const shown = only('Uno [G]\nDos')
    expect(shown).toMatchObject({ text: 'Uno\nDos', chordPro: 'Uno[G]\nDos' })
    const reparsed = parseChordPro(shown!.chordPro!)
    expect(reparsed.ok && reparsed.text).toBe(shown!.text)
    for (const source of ['[G] Uno\n [C]  Dos [D] \n\n', '\n\n[G]Uno  [C] dos']) {
      const item = only(source)
      const again = item?.chordPro ? parseChordPro(item.chordPro) : undefined
      expect(item && again?.ok && again.text === item.text, source).toBe(true)
      expect(item?.text).toBe(item?.text?.trim())
    }
    // A line with only chords keeps the spacing up to its last chord.
    expect(only('  [G]  \n[C]Hola mundo  ')).toMatchObject({ text: '  \nHola mundo', chordPro: '  [G]\n[C]Hola mundo' })
    expect(only('[G]')).toMatchObject({ text: '', chordPro: '[G]' })
    expect(only('[G] Uno')).toMatchObject({ text: 'Uno', chordPro: '[G]Uno' })
  })

  test('an oversized chordPro is refused before it is parsed', () => {
    expect(only(`[G]a${' '.repeat(CHORD_LIMITS.maxChordPro)}`)).toBeUndefined()
  })
})

describe('transposición por cero', () => {
  test('keeps the stored chords as written, without respelling them', () => {
    expect(transposeLyrics('G', [{ chordPro: '[Bb]x [A#]y' }], { semitones: 0 })).toEqual({ key: 'G', semitones: 0, sections: [{ chordPro: '[Bb]x [A#]y' }] })
    expect(transposeLyrics('G', [{ chordPro: '[Bb]x' }], { toKey: 'G' })?.sections).toEqual([{ chordPro: '[Bb]x' }])
    expect(transposeLyrics('A#', [{ chordPro: '[Bb]x' }], { toKey: 'Bb' })).toMatchObject({ key: 'Bb', sections: [{ chordPro: '[Bb]x' }] })
  })
})

describe('letra pública sin acordes', () => {
  test('never shows chords, key or any other stored field even if the stored rows carry them', () => {
    const stored = { published: true, key: 'G', sections: [{ type: { name: 'Verso' }, label: null, text: 'Luz ficticia', chordPro: '[G]Luz ficticia', repeat: 1, position: 0 }] }
    const shown = publicLyrics(stored)
    expect(shown).toEqual([{ name: 'Verso', text: 'Luz ficticia', repeat: 1 }])
    expect(JSON.stringify(shown)).not.toMatch(/chordPro|key|\[G\]/)
  })
})

describe('chord-only lines', () => {
  const one = (chordPro: string) => lyricsBody.safeParse({ version: 0, sections: [{ type: 'intro', chordPro }] })
  const saved = (chordPro: string) => one(chordPro).data?.sections[0]

  test('keep their spacing and bars, also at the edges of a section', () => {
    expect(saved('[E]    [Bm7]')).toMatchObject({ text: '    ', chordPro: '[E]    [Bm7]' })
    expect(saved('|[E] - - - |[Bm7] - - - |')).toMatchObject({ chordPro: '|[E] - - - |[Bm7] - - - |' })
    expect(saved('\n[E]    [Bm7]\nletra inventada\n\n[A]  \n')).toMatchObject({ text: '    \nletra inventada\n\n', chordPro: '[E]    [Bm7]\nletra inventada\n\n[A]' })
  })

  test('a section with neither text nor chords is still refused', () => {
    expect(one('   ').success).toBe(false)
    expect(lyricsBody.safeParse({ version: 0, sections: [{ type: 'intro', text: '   ' }] }).success).toBe(false)
  })

  test('never reach the public view', () => {
    const section = (text: string, position: number) => ({ type: { name: 'Intro' }, label: null, text, repeat: 1, position })
    expect(publicLyrics({ published: true, sections: [section('    ', 0), section('| - - - |\nletra inventada\n\notra', 1)] }))
      .toEqual([{ name: 'Intro', text: 'letra inventada\n\notra', repeat: 1 }])
    expect(publicLyrics({ published: true, sections: [section('| - |', 0)] })).toBeNull()
  })
})

describe('the order of a song', () => {
  const sections = [{ ref: 'a', repeat: 1 }, { ref: 'b', repeat: 2 }]

  test('follows the stored arrangement, dropping what no longer exists; without one, each section once with its repeat', () => {
    expect(orderOf([{ ref: 'b', times: 3 }, { ref: 'gone', times: 1 }, { ref: 'a', times: 1 }], sections)).toEqual([{ section: 1, times: 3 }, { section: 0, times: 1 }])
    for (const none of [null, [], [{ ref: 'gone', times: 1 }], 'junk']) expect(orderOf(none, sections)).toEqual([{ section: 0, times: 1 }, { section: 1, times: 2 }])
  })

  test('is accepted only if it points at sections of the body, from 1 to 8 times, with unique refs', () => {
    const body = (order: unknown, refs = ['a', 'b']) => lyricsBody.safeParse({ version: 0, order, sections: refs.map(ref => ({ type: 'verso', ref, text: 'texto' })) }).success
    expect(body([{ section: 1, times: 2 }, { section: 0 }, { section: 1, times: 8 }])).toBe(true)
    for (const order of [[{ section: 2 }], [{ section: -1 }], [{ section: 0, times: 9 }], [{ section: 0, times: 0 }], Array.from({ length: 121 }, () => ({ section: 0 }))]) expect(body(order)).toBe(false)
    expect(body([], ['a', 'a'])).toBe(false)
    expect(body([], ['con espacio'])).toBe(false)
  })

  test('shapes the public view, joining consecutive entries of the same section', () => {
    const section = (ref: string, position: number) => ({ ref, type: { name: 'Coro' }, label: ref, text: `texto ${ref}`, repeat: 1, position })
    const shown = publicLyrics({ published: true, sections: [section('a', 0), section('b', 1)], arrangement: [{ ref: 'b', times: 2 }, { ref: 'b', times: 1 }, { ref: 'a', times: 1 }, { ref: 'b', times: 1 }] })
    expect(shown?.map(item => `${item.name}x${item.repeat}`)).toEqual(['Coro bx3', 'Coro ax1', 'Coro bx1'])
    expect(Object.keys(shown![0]!)).toEqual(['name', 'text', 'repeat'])
  })
})

describe('section types', () => {
  const catalog = [
    { id: 'verso', name: 'Verso', keywords: ['estrofa', 'e'] },
    { id: 'coro', name: 'Coro', keywords: ['chorus'] },
  ]

  test('a name is trimmed and 1 to 40 characters; keywords are trimmed, lowercased, deduplicated, 1 to 30 characters, at most 20', () => {
    expect(sectionTypeBody.parse({ name: '  Pre   coro ', keywords: [' Pre ', 'pre', 'PRÉ', 'Antecoro'] })).toEqual({ name: 'Pre coro', keywords: ['pre', 'antecoro'] })
    expect(sectionTypeBody.parse({ name: 'Puente' })).toEqual({ name: 'Puente' })
    for (const body of [{ name: '  ' }, { name: 'x'.repeat(41) }, { name: 'A', keywords: [' '] }, { name: 'A', keywords: ['x'.repeat(31)] },
      { name: 'A', keywords: Array.from({ length: 21 }, (_, index) => `w${index}`) }, { name: 'A', extra: 1 }, { name: 3 }])
      expect(sectionTypeBody.safeParse(body).success, JSON.stringify(body).slice(0, 40)).toBe(false)
  })

  test('a name or a keyword that another type already answers to is a conflict; the own ones are not', () => {
    expect(sectionTypeConflict(catalog, undefined, 'CORO', [])).toEqual({ error: 'Name taken' })
    expect(sectionTypeConflict(catalog, undefined, 'Estrofa', [])).toEqual({ error: 'Name taken' })
    expect(sectionTypeConflict(catalog, undefined, 'Puente', ['bridge', 'chorus'])).toEqual({ error: 'Keyword taken', keyword: 'chorus' })
    expect(sectionTypeConflict(catalog, undefined, 'Puente', ['verso'])).toEqual({ error: 'Keyword taken', keyword: 'verso' })
    expect(sectionTypeConflict(catalog, 'verso', 'Verso', ['estrofa', 'e', 'verse'])).toBeNull()
    expect(sectionTypeConflict(catalog, undefined, 'Puente', ['bridge'])).toBeNull()
  })
})
