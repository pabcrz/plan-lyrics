import { nameKey } from './people-rules.js'

/** The section types of the library, as the importer needs them. */
export type SectionCatalog = ReadonlyArray<{ id: string; name: string; keywords: readonly string[]; system: string | null }>
export type ImportSection = { type: string; label: string | null; text: string }
export type ChoResult =
  | { ok: true; title: string; author: string; sections: ImportSection[]; order?: Array<{ section: number; times: number }> }
  | { ok: false; reason: 'empty' }

const directive = /^\{\s*([a-z_]+)\s*(?::\s*(.*?))?\s*\}$/
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Reads a heading as a type of the catalog plus its numbering: «E1» and «Estrofa 1» are Verso «1», «Coro 2» is Coro «2»,
 * «Final» is Final without label and a bare number is a numbered verse. A heading that starts with a type word takes
 * that type and keeps the rest as label («Coro final»); any other heading keeps the type of its block, without label.
 */
export function headingReader(catalog: SectionCatalog) {
  const words = new Map<string, string>()
  for (const type of catalog) for (const word of [type.name, ...type.keywords]) if (!words.has(nameKey(word))) words.set(nameKey(word), type.id)
  const verse = catalog.find(type => type.system === 'VERSE')!.id
  const chorus = catalog.find(type => type.system === 'CHORUS')!.id
  // Longest first, so «precoro» is never read as «pre» plus something else.
  const alternatives = [...words.keys()].sort((a, b) => b.length - a.length).map(escape).join('|')
  const pattern = new RegExp(`^(${alternatives})?\\s*(\\d+(?:\\.\\d+)?)?$`)
  // «Coro final»: a type word, then other words.
  const prefix = new RegExp(`^(${alternatives}) `)
  const read = (raw: string | null, blockType: string): { type: string; label: string | null } => {
    const text = raw?.trim().replace(/\s+/g, ' ')
    if (!text) return { type: blockType, label: null }
    const key = nameKey(text)
    const match = pattern.exec(key)
    if (match && (match[1] || match[2])) return { type: match[1] ? words.get(match[1])! : verse, label: match[2] ?? null }
    const lead = prefix.exec(key)
    // The rest keeps how it was written; a heading the catalog does not know leaves no label (the label is never a second type name).
    return lead ? { type: words.get(lead[1]!)!, label: text.split(' ').slice(lead[1]!.split(' ').length).join(' ') } : { type: blockType, label: null }
  }
  return { read, verse, chorus }
}

/** Title Case: the first letter of every word up, the rest down; an opening «¡», «¿» or quote keeps its letter first. */
const capitalize = (value: string) => value.toLowerCase().replace(/\s+/g, ' ').replace(/(^|\s)([^\p{L}\s]*)(\p{L})/gu, (_, space: string, lead: string, letter: string) => space + lead + letter.toUpperCase())
/** «MI CANTO (JUAN PEREZ)» → title «MI CANTO», author «Juan Perez»; without a trailing parenthesis the author is empty. */
function splitAuthor(value: string) {
  const match = /^(.*?)\s*\(([^()]*)\)$/.exec(value)
  return match ? { title: match[1]!.trim(), author: capitalize(match[2]!.trim().replace(/\s+/g, ' ')) } : { title: value, author: '' }
}
const trimmed = (lines: string[]) => lines.map(line => line.trim()).join('\n').replace(/^\n+|\n+$/g, '')

/**
 * Converts one `.cho` file (chords are not expected) into the sections of a song. The name gives the author when it ends
 * in «(AUTOR)»; `{title}` wins over the name. Title and author are stored in Title Case. A `{chorus}` directive repeats the last chorus in the order of the song.
 */
export function convertCho(fileName: string, content: string, catalog: SectionCatalog): ChoResult {
  const headings = headingReader(catalog)
  // macOS hands file names (and some editors write text) with decomposed accents; store them composed.
  const named = splitAuthor(fileName.normalize('NFC').replace(/\.cho$/i, '').trim())
  let titled: { title: string; author: string } | null = null

  const sections: ImportSection[] = []
  const order: Array<{ section: number; times: number }> = []
  let hasChorusDirective = false
  let block: { type: string; label: string | null; lines: string[] } | null = null
  let stray: string[] = []

  const add = (section: ImportSection) => { order.push({ section: sections.length, times: 1 }); sections.push(section) }
  const flushStray = () => {
    const text = trimmed(stray)
    stray = []
    if (text) add({ type: headings.verse, label: null, text })
  }
  const closeBlock = () => {
    if (!block) return
    const text = trimmed(block.lines)
    if (text) add({ type: block.type, label: block.label, text })
    block = null
  }

  for (const line of content.normalize('NFC').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')) {
    const mark = directive.exec(line.trim())
    if (!mark && /^\{.*\}$/.test(line.trim())) continue
    if (!mark) { (block ? block.lines : stray).push(line); continue }
    const [, name, value] = mark
    if (name === 'title' && value) titled = splitAuthor(value.trim())
    else if (name === 'start_of_verse' || name === 'start_of_chorus') {
      closeBlock()
      flushStray()
      const raw = /label\s*=\s*"([^"]*)"/.exec(value ?? '')?.[1] ?? null
      block = { ...headings.read(raw, name === 'start_of_chorus' ? headings.chorus : headings.verse), lines: [] }
    } else if (name === 'end_of_verse' || name === 'end_of_chorus') closeBlock()
    else if (name === 'chorus') {
      closeBlock()
      flushStray()
      const last = sections.findLastIndex(section => section.type === headings.chorus)
      if (last >= 0) { order.push({ section: last, times: 1 }); hasChorusDirective = true }
    }
  }
  closeBlock()
  flushStray()

  if (sections.length === 0) return { ok: false, reason: 'empty' }
  const title = capitalize(titled?.title || named.title)
  const author = named.author || titled?.author || ''
  return { ok: true, title, author, sections, ...(hasChorusDirective ? { order } : {}) }
}
