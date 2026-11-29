import { parseLines, serializeLines } from './chords'
import { linesToPlain, plainToLines } from './plain-text'

/** Tipos de sección que nombra el producto; el servidor vuelve a validarlos. */
export type SectionKind = 'INTRO' | 'VERSE' | 'CHORUS' | 'BRIDGE' | 'OUTRO' | 'CLOSING'

export const kinds: ReadonlyArray<{ value: SectionKind; label: string }> = [
  { value: 'INTRO', label: 'Intro' },
  { value: 'VERSE', label: 'Estrofa' },
  { value: 'CHORUS', label: 'Coro' },
  { value: 'BRIDGE', label: 'Puente' },
  { value: 'OUTRO', label: 'Outro' },
  { value: 'CLOSING', label: 'Cierre' },
]

export const kindLabel = (kind: SectionKind) => kinds.find((item) => item.value === kind)?.label ?? kind

/** Mismos límites que la API (`LYRICS_LIMITS`). */
export const limits = { maxSections: 60, maxText: 4000, maxLabel: 60, maxRepeat: 8 } as const

/** `chordPro` trae los acordes en línea (`[Am]texto`); sin acordes es `null`. Quien no los conoce puede omitirlo. */
export type Section = { kind: SectionKind; label: string | null; text: string; repeat: number; chordPro?: string | null }
/** `key` es la tonalidad guardada (`null` si no hay); en una lectura transpuesta, `semitones` dice cuánto se movió. */
export type Lyrics = { title?: string; version: number; published: boolean; key: string | null; canEdit: boolean; sections: Section[]; semitones?: number }

/**
 * Sección en edición: `key` identifica la tarjeta aunque cambie de lugar y `text` es texto plano, con los acordes en la
 * línea de arriba. `original` es lo guardado: mientras el texto no cambie se reenvía tal cual, sin mover un solo acorde.
 */
export type DraftSection = { key: string; kind: SectionKind; label: string; text: string; repeat: number; original?: { plain: string; text: string; chordPro: string | null } }

let counter = 0
export const newKey = () => `s${(counter += 1)}`

export const toDraft = (sections: Section[]): DraftSection[] =>
  sections.map((section) => {
    const chordPro = section.chordPro || null
    const plain = chordPro ? linesToPlain(parseLines(chordPro)) : section.text
    return { key: newKey(), kind: section.kind, label: section.label ?? '', text: plain, repeat: section.repeat, original: { plain, text: section.text, chordPro } }
  })

export const blankSection = (): DraftSection => ({ key: newKey(), kind: 'VERSE', label: '', text: '', repeat: 1 })

/** El servidor rechaza los caracteres de control salvo el salto de línea: una tabulación pegada pasa a ser un espacio. */
export function cleanText(text: string) {
  return [...text.replace(/\r\n?/g, '\n')].map((char) => { const code = char.charCodeAt(0); return code === 0x7f || (code < 0x20 && code !== 0x0a) ? ' ' : char }).join('')
}

export const hasText = (section: DraftSection) => cleanText(section.text).trim() !== ''

/** El contenido a guardar: con acordes viaja solo `chordPro`; sin ellos, el texto y `chordPro: null`. */
function content({ text, original }: DraftSection, accepted: ReadonlySet<string>) {
  if (original && text === original.plain) return original.chordPro ? { chordPro: original.chordPro } : { text: original.text, chordPro: null }
  const clean = cleanText(text)
  const { lines } = plainToLines(clean, accepted)
  return lines.some((line) => line.chords.length > 0) ? { chordPro: serializeLines(lines) } : { text: clean, chordPro: null }
}

/** Cuerpo del reemplazo completo; sin secciones no se puede publicar. Sin `key` se conserva la tonalidad guardada. */
export function toBody(version: number, sections: DraftSection[], published: boolean, accepted: ReadonlySet<string>, key?: string | null) {
  return {
    version,
    published: published && sections.length > 0,
    ...(key === undefined ? {} : { key }),
    sections: sections.map((section) => ({ kind: section.kind, label: cleanText(section.label).trim() || null, repeat: section.repeat, ...content(section, accepted) })),
  }
}

/** ¿Hay cambios respecto a lo cargado? Compara lo escrito, no las claves de las tarjetas. */
export function changed(initial: { sections: Section[]; published: boolean }, sections: DraftSection[], published: boolean) {
  if ((published && sections.length > 0) !== initial.published || sections.length !== initial.sections.length) return true
  const before = toDraft(initial.sections)
  return sections.some((section, index) => {
    const original = before[index]!
    return section.kind !== original.kind || section.repeat !== original.repeat || section.text !== original.text || (section.label.trim() || '') !== original.label.trim()
  })
}

export function moveItem<T>(items: T[], from: number, to: number) {
  const next = [...items]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

/** Estado de navegación que deja el setlist: título de la canción y a dónde volver (solo rutas internas). */
/** `key` es la tonalidad de la entrada del setlist: con ella se muestran los acordes. */
export type LyricsNav = { title?: string; back?: string; saved?: boolean; key?: string }

export function navState(state: unknown): LyricsNav {
  if (typeof state !== 'object' || state === null) return {}
  const { title, back, saved, key } = state as Record<string, unknown>
  return {
    title: typeof title === 'string' && title.trim() ? title.slice(0, 200) : undefined,
    back: typeof back === 'string' && /^\/(?![/\\])/.test(back) ? back : undefined,
    saved: saved === true,
    key: typeof key === 'string' && /^[A-G][#b]?m?$/.test(key) ? key : undefined,
  }
}
