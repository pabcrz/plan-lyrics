/**
 * Texto plano (acordes en una línea y la letra debajo, como en un cancionero) hacia líneas con acordes, y de regreso.
 * Es puro: no pide nada al servidor, que vuelve a validar lo que se guarde.
 */
import { isChord, type ChordMark, type Line } from './chords'
import { verseOf, type SectionType } from './lyrics-model'

type Token = { chord: string; offset: number }
type Scan = { chords: Token[] | null; unknown: string[] }

/** Una línea sin palabras (intro, instrumental o vacía), como la trata la API. */
const instrumental = (text: string) => !/[\p{L}\p{N}]/u.test(text)

/** ¿Es una línea de acordes? Lo es solo si todo lo que no son barras o repeticiones es un acorde. */
function scan(line: string, accepted: ReadonlySet<string>): Scan {
  const chords: Token[] = []
  const others: string[] = []
  for (const match of line.matchAll(/[^\s|]+/g)) {
    const lead = match[0].length - match[0].replace(/^[-:/]+/, '').length
    const token = match[0].slice(lead).replace(/[-:]+$/, '').replace(/\/+$/, '')
    if (!token || /^\(?x\d+\)?$/i.test(token)) continue
    if (isChord(token, accepted)) chords.push({ chord: token, offset: match.index + lead })
    else others.push(token)
  }
  if (others.length === 0) return { chords: chords.length > 0 ? chords : null, unknown: [] }
  // Parece de acordes (se marca para aceptarlos o corregirlos) y no se adivina: sigue siendo texto.
  const chordish = others.every((token) => /^[A-G]/.test(token) && /[\d#/]/.test(token))
  const mostly = chords.length >= others.length && others.every((token) => /^[A-G][#b]?(?![a-záéíóúñ]{3})/.test(token))
  return { chords: null, unknown: chordish || mostly ? others : [] }
}

/** El texto de una línea de acordes sin palabras debajo: lo que queda al quitar los acordes, con cada uno en su sitio. */
function alone(line: string, tokens: Token[]): Line {
  let text = ''
  let last = 0
  const chords: ChordMark[] = tokens.map(({ chord, offset }) => {
    text += line.slice(last, offset)
    last = offset + chord.length
    return { chord, offset: text.length }
  })
  return { text: (text + line.slice(last)).trimEnd().padEnd(chords.at(-1)!.offset), chords }
}

const spaced = (source: string) => source.replace(/\r\n?/g, '\n').replace(/\t/g, '    ')

export function plainToLines(source: string, accepted: ReadonlySet<string>): { lines: Line[]; unknown: string[] } {
  const rows = spaced(source).split('\n')
  const scans = rows.map((row) => scan(row, accepted))
  const lines: Line[] = []
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index]!.trimEnd()
    const { chords } = scans[index]!
    if (!chords) { lines.push({ text: row, chords: [] }); continue }
    const below = rows[index + 1]?.trimEnd()
    // Las barras marcan compases: esa línea va sola aunque debajo haya letra.
    if (below && !row.includes('|') && !scans[index + 1]!.chords && !instrumental(below)) {
      const text = below.trimStart()
      const lead = below.length - text.length
      lines.push({ text, chords: chords.map(({ chord, offset }) => ({ chord, offset: Math.min(Math.max(offset - lead, 0), text.length) })) })
      index++
    } else lines.push(alone(row, chords))
  }
  return { lines, unknown: [...new Set(scans.flatMap((item) => item.unknown))] }
}

function linePlain({ text, chords }: Line) {
  if (chords.length === 0) return text
  if (instrumental(text)) {
    let result = ''
    let last = 0
    for (const { offset, chord } of chords) {
      result += text.slice(last, offset)
      if (/[^\s|:]$/.test(result) && !result.endsWith('-')) result += ' '
      result += chord
      last = offset
    }
    return (result + text.slice(last)).trimEnd()
  }
  let row = ''
  for (const { offset, chord } of chords) row = row.padEnd(row ? Math.max(offset, row.length + 1) : offset) + chord
  return `${row}\n${text}`
}

export const linesToPlain = (lines: Line[]) => lines.map(linePlain).join('\n')

export type PastedSection = { type: string; typeName: string; label: string; lines: Line[] }
export type Pasted = { sections: PastedSection[]; order: Array<{ index: number; times: number }>; unknown: string[] }

/** Sin mayúsculas ni acentos: así se comparan los encabezados con las palabras del catálogo. */
const plainWord = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Los encabezados que se reconocen: el nombre de cada tipo del catálogo y sus palabras, con su número («Coro 2»), las
 * veces («(x2)») y, tras «.» o «:», el inicio de la sección. Un acorde («E», «C7») nunca es un encabezado.
 */
function headingReader(catalog: readonly SectionType[], accepted: ReadonlySet<string>) {
  const types = new Map<string, SectionType>()
  for (const type of catalog) for (const word of [type.name, ...type.keywords]) if (!types.has(plainWord(word))) types.set(plainWord(word), type)
  // Cada palabra tal cual y sin acentos; las más largas primero, para que «precoro» no se lea como «pre».
  const words = [...new Set(catalog.flatMap((type) => [type.name, ...type.keywords]).flatMap((word) => [word.toLowerCase(), plainWord(word)]))].sort((a, b) => b.length - a.length)
  if (words.length === 0) return () => null
  const pattern = new RegExp(`^\\s*(${words.map(escape).join('|')})\\s*(\\d*)\\s*(?:([.:])\\s*(?:\\(?x\\s*(\\d+)\\)?)?(.*)|\\(?x\\s*(\\d+)\\)?\\s*[.:]?(.*)|)$`, 'i')
  return (row: string) => {
    const match = pattern.exec(row)
    const type = match && types.get(plainWord(match[1]!))
    if (!match || !type || (!match[3] && isChord(`${match[1]}${match[2]}`, accepted))) return null
    return { type, number: match[2] ?? '', times: Math.min(Math.max(Number(match[4] ?? match[6] ?? 1), 1), 8), rest: (match[5] ?? match[7] ?? '').trim() }
  }
}

/** Sin el recuadro de datos ni el pie (nota, diagramas y aviso) de un texto descargado. */
function withoutFrame(rows: string[]) {
  const edge = /^\s*\+[-=+]{3,}/
  const open = rows.findIndex((row) => edge.test(row))
  let body = rows
  if (open >= 0) {
    let close = open
    for (let at = open + 1; at < rows.length && /^\s*[+|]/.test(rows[at]!); at++) if (edge.test(rows[at]!)) close = at
    body = rows.filter((_, at) => at < open || at > close)
  }
  const foot = body.findIndex((row) => /^\s*_{8,}\s*$/.test(row))
  return foot < 0 ? body : body.slice(0, foot)
}

type Block = { heading: { type: SectionType; number: string; times: number } | null; rows: string[] }

/** El siguiente número libre entre las secciones de un tipo, desde 2. */
const freeNumber = (sections: PastedSection[], type: string) => {
  let next = 2
  while (sections.some((item) => item.type === type && item.label === String(next))) next += 1
  return String(next)
}

/**
 * Un canto pegado en secciones: cada encabezado del catálogo empieza una (tipo y numeración); sin encabezados, cada
 * bloque separado por renglones vacíos es un verso numerado. Los bloques idénticos se guardan una vez.
 */
export function parsePasted(source: string, accepted: ReadonlySet<string>, catalog: readonly SectionType[]): Pasted {
  const rows = withoutFrame(spaced(source).split('\n'))
  const heading = headingReader(catalog, accepted)
  const verse = verseOf(catalog)
  const headed = rows.some((row) => heading(row) !== null)
  const blocks: Block[] = [{ heading: null, rows: [] }]
  for (const row of rows) {
    const found = heading(row)
    if (found) blocks.push({ heading: { type: found.type, number: found.number, times: found.times }, rows: found.rest ? [found.rest] : [] })
    else if (!headed && row.trim() === '') blocks.push({ heading: null, rows: [] })
    else blocks.at(-1)!.rows.push(row)
  }

  const sections: PastedSection[] = []
  const order: Pasted['order'] = []
  const seen: Array<{ content: string; base: string | null }> = []
  const unknown = new Set<string>()
  for (const { heading: head, rows: body } of blocks) {
    while (body.length > 0 && !body[0]!.trim()) body.shift()
    while (body.length > 0 && !body.at(-1)!.trim()) body.pop()
    const base = head ? `${head.type.id} ${head.number}` : null
    const times = head?.times ?? 1
    if (body.length === 0) {
      // Un encabezado sin nada debajo repite la última sección con ese nombre.
      const index = base === null ? -1 : seen.findLastIndex((item) => item.base === base)
      if (index >= 0) order.push({ index, times })
      continue
    }
    const read = plainToLines(body.join('\n'), accepted)
    read.unknown.forEach((chord) => unknown.add(chord))
    const content = JSON.stringify(read.lines)
    let index = seen.findIndex((item) => item.content === content && (base === null || item.base === base))
    if (index < 0) {
      const type = head?.type ?? verse
      const wanted = head ? head.number : String(sections.filter((item) => item.type === type.id).length + 1)
      const label = sections.some((item) => item.type === type.id && item.label === wanted) ? freeNumber(sections, type.id) : wanted
      index = sections.push({ type: type.id, typeName: type.name, label, lines: read.lines }) - 1
      seen.push({ content, base })
    }
    order.push({ index, times })
  }
  return { sections, order, unknown: [...unknown] }
}
