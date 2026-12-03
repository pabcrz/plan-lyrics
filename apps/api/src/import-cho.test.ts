import { describe, expect, test } from 'vitest'
import { convertCho } from './import-cho.js'

// Every text below is invented for these tests.
const verse = (label: string | null, ...lines: string[]) => [`{start_of_verse${label === null ? '' : `: label="${label}"`}}`, ...lines, '{end_of_verse}'].join('\n')
const chorus = (label: string | null, ...lines: string[]) => [`{start_of_chorus${label === null ? '' : `: label="${label}"`}}`, ...lines, '{end_of_chorus}'].join('\n')
const ok = (name: string, content: string) => {
  const result = convertCho(name, content)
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
    const result = ok('CORAZO\u0301N.cho', verse('Cancio\u0301n', 'Jesu\u0301s'))
    expect(result).toMatchObject({ title: 'Corazón', sections: [{ label: 'Canción', text: 'Jesús' }] })
  })

  test.each([['E1', 'Verso 1'], ['Estrofa 2', 'Verso 2'], ['verso 3', 'Verso 3'], ['3', 'Verso 3'], ['verso', 'Verso'], ['estr', 'Verso'], ['e', 'Verso'], ['Verso 1.2', 'Verso 1.2']])('the verse label %s becomes %s', (raw, label) => {
    expect(ok('A.cho', verse(raw, 'Línea inventada')).sections).toEqual([{ kind: 'VERSE', label, text: 'Línea inventada' }])
  })

  test('chorus, bridge, closing and intro labels pick their kind', () => {
    const result = ok('A.cho', [chorus('Coro', 'uno'), verse('Puente', 'dos'), verse('Final', 'tres'), verse('Intro', 'cuatro')].join('\n'))
    expect(result.sections.map(({ kind, label }) => [kind, label])).toEqual([['CHORUS', 'Coro'], ['BRIDGE', 'Puente'], ['CLOSING', 'Final'], ['INTRO', 'Intro']])
  })

  test.each(['Pre coro', 'precoro', 'pre-coro', 'pre'])('the label %s becomes Precoro and keeps the kind of its block', raw => {
    expect(ok('A.cho', chorus(raw, 'uno')).sections).toEqual([{ kind: 'CHORUS', label: 'Precoro', text: 'uno' }])
  })

  test('a block without label has no label and keeps its kind; another label is kept as written', () => {
    expect(ok('A.cho', `${verse(null, 'uno')}\n${chorus('Tema', 'dos')}`).sections).toEqual([{ kind: 'VERSE', label: null, text: 'uno' }, { kind: 'CHORUS', label: 'Tema', text: 'dos' }])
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
    expect(result.sections.map(({ label, text }) => [label, text])).toEqual([['Verso 1', 'uno'], ['Sin estructurar', 'línea suelta'], ['Coro', 'dos']])
  })

  test('a file without blocks is one section with every line that is not a directive', () => {
    expect(ok('A.cho', '{title: X}\nlínea uno\nlínea dos').sections).toEqual([{ kind: 'VERSE', label: 'Sin estructurar', text: 'línea uno\nlínea dos' }])
  })

  test('a BOM and CRLF line breaks do not reach the result', () => {
    const result = ok('A.cho', `\uFEFF${verse('Verso 1', 'uno', 'dos').replace(/\n/g, '\r\n')}`)
    expect(result.sections).toEqual([{ kind: 'VERSE', label: 'Verso 1', text: 'uno\ndos' }])
  })

  test('unknown directives are ignored and a file without lyrics cannot be converted', () => {
    expect(ok('A.cho', `{capo: 2}\n${verse('Verso 1', 'uno')}`).sections).toHaveLength(1)
    expect(convertCho('A.cho', '{title: X}\n\n')).toEqual({ ok: false, reason: 'empty' })
  })
})
