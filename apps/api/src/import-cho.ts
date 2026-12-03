type Kind = 'INTRO' | 'VERSE' | 'CHORUS' | 'BRIDGE' | 'OUTRO' | 'CLOSING'
export type ImportSection = { kind: Kind; label: string | null; text: string }
export type ChoResult =
  | { ok: true; title: string; author: string; sections: ImportSection[]; order?: Array<{ section: number; times: number }> }
  | { ok: false; reason: 'empty' }

const UNSTRUCTURED = 'Sin estructurar'
const directive = /^\{\s*([a-z_]+)\s*(?::\s*(.*?))?\s*\}$/

/** The kind and label a block gets from the label its file gave it (`null`: it had none). */
function labelOf(raw: string | null, blockKind: Kind): { kind: Kind; label: string | null } {
  const text = raw?.trim().replace(/\s+/g, ' ')
  if (!text) return { kind: blockKind, label: null }
  const lower = text.toLowerCase()
  const verse = /^(?:verso|estrofa|estr|e)?\s*(\d+(?:\.\d+)?)?$/.exec(lower)
  if (verse) return { kind: 'VERSE', label: verse[1] ? `Verso ${verse[1]}` : 'Verso' }
  const chorus = /^coro(?:\s*(\d+))?$/.exec(lower)
  if (chorus) return { kind: 'CHORUS', label: chorus[1] ? `Coro ${chorus[1]}` : 'Coro' }
  if (lower === 'puente') return { kind: 'BRIDGE', label: 'Puente' }
  if (lower === 'final') return { kind: 'CLOSING', label: 'Final' }
  if (lower === 'intro') return { kind: 'INTRO', label: 'Intro' }
  if (/^pre[\s-]?(?:coro)?$/.test(lower)) return { kind: blockKind, label: 'Precoro' }
  return { kind: blockKind, label: text }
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
export function convertCho(fileName: string, content: string): ChoResult {
  // macOS hands file names (and some editors write text) with decomposed accents; store them composed.
  const named = splitAuthor(fileName.normalize('NFC').replace(/\.cho$/i, '').trim())
  let titled: { title: string; author: string } | null = null

  const sections: ImportSection[] = []
  const order: Array<{ section: number; times: number }> = []
  let hasChorusDirective = false
  let block: { kind: Kind; label: string | null; lines: string[] } | null = null
  let stray: string[] = []

  const add = (section: ImportSection) => { order.push({ section: sections.length, times: 1 }); sections.push(section) }
  const flushStray = () => {
    const text = trimmed(stray)
    stray = []
    if (text) add({ kind: 'VERSE', label: UNSTRUCTURED, text })
  }
  const closeBlock = () => {
    if (!block) return
    const text = trimmed(block.lines)
    if (text) add({ kind: block.kind, label: block.label, text })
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
      block = { ...labelOf(raw, name === 'start_of_chorus' ? 'CHORUS' : 'VERSE'), lines: [] }
    } else if (name === 'end_of_verse' || name === 'end_of_chorus') closeBlock()
    else if (name === 'chorus') {
      closeBlock()
      flushStray()
      const last = sections.findLastIndex(section => section.kind === 'CHORUS')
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
