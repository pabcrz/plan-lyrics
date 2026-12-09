import { describe, expect, test } from 'vitest'
import { convertCho, type SectionCatalog } from './import-cho.js'

// Every text below is invented for these tests.
const verse = (label: string | null, ...lines: string[]) => [`{start_of_verse${label === null ? '' : `: label="${label}"`}}`, ...lines, '{end_of_verse}'].join('\n')
const chorus = (label: string | null, ...lines: string[]) => [`{start_of_chorus${label === null ? '' : `: label="${label}"`}}`, ...lines, '{end_of_chorus}'].join('\n')
// The default catalog of the library (see the section_types migration).
const catalog: SectionCatalog = [
  { id: 'intro', name: 'Intro', keywords: [], system: null },
  { id: 'verso', name: 'Verso', keywords: ['estrofa', 'estr', 'e', 'verse'], system: 'VERSE' },
  { id: 'precoro', name: 'Precoro', keywords: ['pre-coro', 'pre coro', 'pre'], system: null },
  { id: 'coro', name: 'Coro', keywords: ['chorus', 'c'], system: 'CHORUS' },
  { id: 'puente', name: 'Puente', keywords: ['bridge'], system: null },
  { id: 'instrumental', name: 'Instrumental', keywords: [], system: null },
  { id: 'outro', name: 'Outro', keywords: [], system: null },
  { id: 'final', name: 'Final', keywords: ['cierre'], system: null },
]
const ok = (name: string, content: string) => {
  const result = convertCho(name, content, catalog)
  if (!result.ok) throw new Error('expected a conversion')
  return result
}

describe('convertCho', () => {
  test('the {title} directive wins over the file name', () => {
    expect(ok('NOMBRE VIEJO.cho', `{title: Canto Nuevo}\n${verse('Verso 1', 'Línea inventada')}`).title).toBe('Canto Nuevo')
  })

  test('without {title} the name loses its extension and the trailing author', () => {
    const result = ok('MI CANTO (JUAN PEREZ).cho', verse('Verso 1', 'Línea inventada'))
    expect(result).toMatchObject({ title: 'Mi Canto', author: 'Juan Perez' })
    expect(ok('MI CANTO.cho', verse('Verso 1', 'Línea inventada')).author).toBe('')
  })

  test('a {title} that ends in (AUTHOR) loses it; the author of the name wins, else the one of the title', () => {
    expect(ok('A (ANA LOPEZ).cho', `{title: Mi Canto (ANA LOPEZ)}\n${verse('Verso 1', 'uno')}`)).toMatchObject({ title: 'Mi Canto', author: 'Ana Lopez' })
    expect(ok('A.cho', `{title: Mi Canto (JUAN PEREZ)}\n${verse('Verso 1', 'uno')}`)).toMatchObject({ title: 'Mi Canto', author: 'Juan Perez' })
    expect(ok('A (ANA LOPEZ).cho', `{title: Mi Canto (JUAN PEREZ)}\n${verse('Verso 1', 'uno')}`)).toMatchObject({ title: 'Mi Canto', author: 'Ana Lopez' })
  })

  test('titles become Title Case, also after an opening ¡ or ¿', () => {
    expect(ok('CRISTO VIVE EN MÍ.cho', verse('Verso 1', 'uno')).title).toBe('Cristo Vive En Mí')
    expect(ok('A.cho', `{title: ¡ALELUYA, ÉL VIVE! ¿QUIÉN como tú?}\n${verse('Verso 1', 'uno')}`).title).toBe('¡Aleluya, Él Vive! ¿Quién Como Tú?')
    expect(ok('EL  CANTO.cho', verse('Verso 1', 'uno')).title).toBe('El Canto')
  })

  test('accents written as a letter plus a combining mark are stored composed (NFC)', () => {
    const result = ok('CORAZO\u0301N.cho', verse('Verso 1', 'Jesu\u0301s'))
    expect(result).toMatchObject({ title: 'Corazón', sections: [{ label: '1', text: 'Jesús' }] })
  })

  test.each([['E1', '1'], ['Estrofa 2', '2'], ['verso 3', '3'], ['3', '3'], ['verso', null], ['estr', null], ['e', null], ['Verso 1.2', '1.2']])('the verse heading %s becomes Verso with the label %s', (raw, label) => {
    expect(ok('A.cho', verse(raw, 'Línea inventada')).sections).toEqual([{ type: 'verso', label, text: 'Línea inventada' }])
  })

  test('chorus, bridge, closing, intro and instrumental headings pick their type; the label is only the number', () => {
    const result = ok('A.cho', [chorus('Coro 2', 'uno'), verse('Puente', 'dos'), verse('Final', 'tres'), verse('Intro', 'cuatro'), verse('Instrumental', 'cinco'), verse('Cierre', 'seis')].join('\n'))
    expect(result.sections.map(({ type, label }) => [type, label])).toEqual([['coro', '2'], ['puente', null], ['final', null], ['intro', null], ['instrumental', null], ['final', null]])
  })

  test.each(['Pre coro', 'precoro', 'pre-coro', 'pre', 'Precoro'])('the heading %s becomes a Precoro', raw => {
    expect(ok('A.cho', chorus(raw, 'uno')).sections).toEqual([{ type: 'precoro', label: null, text: 'uno' }])
  })

  test('a block without label, or with a heading the catalog does not know, keeps its type and has no label', () => {
    expect(ok('A.cho', `${verse(null, 'uno')}\n${chorus('Tema', 'dos')}`).sections).toEqual([{ type: 'verso', label: null, text: 'uno' }, { type: 'coro', label: null, text: 'dos' }])
  })

  test('a heading that starts with a type takes that type and keeps the rest as its label, never the type twice', () => {
    const result = ok('A.cho', `${verse('Coro final', 'uno')}\n${chorus('Pre coro B', 'dos')}`)
    expect(result.sections.map(({ type, label }) => [type, label])).toEqual([['coro', 'final'], ['precoro', 'B']])
  })

  test('headings are read with the words of the catalog given', () => {
    const own = catalog.map(type => type.id === 'puente' ? { ...type, keywords: ['enlace'] } : type)
    const result = convertCho('A.cho', verse('Enlace 2', 'uno'), own)
    expect(result.ok && result.sections).toEqual([{ type: 'puente', label: '2', text: 'uno' }])
  })

  test('{chorus} repeats the last chorus in the order, without copying its text', () => {
    const result = ok('A.cho', `${verse('Verso 1', 'uno')}\n${chorus('Coro', 'dos')}\n${verse('Verso 2', 'tres')}\n{chorus}`)
    expect(result.sections).toHaveLength(3)
    expect(result.order).toEqual([{ section: 0, times: 1 }, { section: 1, times: 1 }, { section: 2, times: 1 }, { section: 1, times: 1 }])
  })

  test('without {chorus} there is no order of its own', () => {
    expect(ok('A.cho', verse('Verso 1', 'uno')).order).toBeUndefined()
  })

  test('text outside the blocks is kept as a section where it appears', () => {
    const result = ok('A.cho', `${verse('Verso 1', 'uno')}\nlínea suelta\n${chorus('Coro', 'dos')}`)
    expect(result.sections.map(({ label, text }) => [label, text])).toEqual([['1', 'uno'], [null, 'línea suelta'], [null, 'dos']])
  })

  test('a file without blocks is one section with every line that is not a directive', () => {
    expect(ok('A.cho', '{title: X}\nlínea uno\nlínea dos').sections).toEqual([{ type: 'verso', label: null, text: 'línea uno\nlínea dos' }])
  })

  test('a BOM and CRLF line breaks do not reach the result', () => {
    const result = ok('A.cho', `\uFEFF${verse('Verso 1', 'uno', 'dos').replace(/\n/g, '\r\n')}`)
    expect(result.sections).toEqual([{ type: 'verso', label: '1', text: 'uno\ndos' }])
  })

  test('unknown directives are ignored and a file without lyrics cannot be converted', () => {
    expect(ok('A.cho', `{capo: 2}\n${verse('Verso 1', 'uno')}`).sections).toHaveLength(1)
    expect(convertCho('A.cho', '{title: X}\n\n', catalog)).toEqual({ ok: false, reason: 'empty' })
  })
})
