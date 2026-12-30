import { parseLines, serializeLines } from './chords'
import { linesToPlain, plainToLines } from './plain-text'
import { transposeLyrics } from './transpose'

/**
 * Un tipo de sección del catálogo de la biblioteca (Verso, Coro, Final…). `keywords` son las palabras extra con que se
 * reconoce al pegar; `system` marca los dos que la aplicación necesita: el de una sección nueva y el que repite `{chorus}`.
 */
export type SectionType = { id: string; name: string; keywords: string[]; system: 'VERSE' | 'CHORUS' | null; position: number
  /** Cuántas secciones de la biblioteca son de este tipo (la API siempre lo manda). */
  uses?: number }

/** El Verso del catálogo existe siempre (no se puede borrar) y su id no cambia: sirve mientras el catálogo carga. */
export const fallbackVerse: Pick<SectionType, 'id' | 'name'> = { id: 'verso', name: 'Verso' }
export const verseOf = (catalog: readonly SectionType[] | undefined): Pick<SectionType, 'id' | 'name'> => catalog?.find((type) => type.system === 'VERSE') ?? fallbackVerse

/** El nombre que se muestra: el del tipo y su numeración opcional («Coro 2», «Final»). */
export const sectionName = ({ typeName, label }: { typeName: string; label: string | null }) => (label?.trim() ? `${typeName} ${label.trim()}` : typeName)

/** Mismos límites que la API (`LYRICS_LIMITS`). */
export const limits = { maxSections: 60, maxText: 4000, maxLabel: 60, maxRepeat: 8, maxOrder: 120 } as const

/** `chordPro` trae los acordes en línea (`[Am]texto`); sin acordes es `null`. Quien no los conoce puede omitirlo. */
export type Section = { ref?: string; type: string; typeName: string; label: string | null; text: string; repeat: number; chordPro?: string | null
  /** En una versión: su texto ya no sigue al original, o una corrección del original movió acordes que hay que revisar. */
  ownText?: boolean; reviewChords?: boolean; reviewed?: boolean }
/** `key` es la tonalidad guardada (`null` si no hay); en una lectura transpuesta, `semitones` dice cuánto se movió. */
/** Una entrada del orden del canto: qué sección (por su posición) y cuántas veces seguidas. */
export type OrderEntry = { section: number; times: number }
/** El orden propio de un canto en un servicio: apunta a las secciones por su referencia estable. */
export type RefEntry = { ref: string; times: number }
export type Lyrics = { order?: OrderEntry[]; title?: string; author?: string; bpm?: number | null; links?: string[]; visibleToCongregation?: boolean; pending?: boolean; version: number; published: boolean; key: string | null; canEdit: boolean; sections: Section[]; semitones?: number
  /** Canto de General visto por quien edita en una iglesia: al guardar se copia, o su iglesia ya tiene la versión. */
  makesCopy?: boolean; replacedBy?: string
  /** Canto que solo tiene esta iglesia. `toGeneral`, solo para quien administra la plataforma: puede pasar a General, o antes debe pasar su original. */
  ofChurch?: boolean; toGeneral?: 'ready' | 'original'
  /** Canto de esta iglesia que se puede proponer a General: listo, después de su original, ya enviado, o rechazado (se puede volver a enviar). */
  propose?: 'ready' | 'original' | 'sent' | 'rejected'
  /** Solo en la respuesta de un guardado que creó o alcanzó la versión de la iglesia. */
  songId?: string }

/**
 * Sección en edición: `key` identifica la tarjeta aunque cambie de lugar y `text` es texto plano, con los acordes en la
 * línea de arriba. `original` es lo guardado: mientras el texto no cambie se reenvía tal cual, sin mover un solo acorde.
 */
export type DraftSection = { key: string; ref?: string; type: string; typeName: string; label: string; text: string; original?: { plain: string; text: string; chordPro: string | null }
  ownText?: boolean; reviewChords?: boolean
  /** Se dio por revisado; se manda al guardar. */
  reviewed?: boolean }

let counter = 0
export const newKey = () => `s${(counter += 1)}`

export const toDraft = (sections: Section[]): DraftSection[] =>
  sections.map((section) => {
    const chordPro = section.chordPro || null
    const plain = chordPro ? linesToPlain(parseLines(chordPro)) : section.text
    return { key: newKey(), ref: section.ref, type: section.type, typeName: section.typeName, label: section.label ?? '', text: plain, original: { plain, text: section.text, chordPro },
      ...(section.ownText ? { ownText: true } : {}), ...(section.reviewChords ? { reviewChords: true } : {}) }
  })

/** Una sección vacía del tipo dado (el Verso del catálogo). */
export const blankSection = (type: Pick<SectionType, 'id' | 'name'>): DraftSection => ({ key: newKey(), type: type.id, typeName: type.name, label: '', text: '' })

/** El orden de una letra; sin uno propio (o guardada antes de que existiera), cada sección una vez con sus repeticiones. */
export const orderOf = (lyrics: Pick<Lyrics, 'sections' | 'order'>): OrderEntry[] =>
  lyrics.order?.length ? lyrics.order : lyrics.sections.map((section, index) => ({ section: index, times: section.repeat }))

/** Una entrada del orden en edición: apunta a la tarjeta por su clave, así sigue ahí aunque cambien las demás. */
export type DraftEntry = { id: string; section: string; times: number }
export const entryFor = (section: DraftSection, times = 1): DraftEntry => ({ id: newKey(), section: section.key, times })
export const toDraftOrder = (lyrics: Pick<Lyrics, 'sections' | 'order'>, drafts: DraftSection[]) =>
  orderOf(lyrics).map(({ section, times }) => entryFor(drafts[section]!, times))

/** El nombre con el que se reconoce cada sección; las que se llaman igual se numeran. */
export function sectionNames(sections: ReadonlyArray<{ typeName: string; label: string | null }>) {
  const base = sections.map(sectionName)
  return base.map((name, index) => (base.filter((other) => other === name).length > 1 ? `${name} (${base.slice(0, index + 1).filter((other) => other === name).length})` : name))
}

/** La numeración de una copia: el siguiente número libre entre las secciones de su tipo («Coro» → «2»). */
export function copyLabel(section: Pick<DraftSection, 'type'>, sections: ReadonlyArray<Pick<DraftSection, 'type' | 'label'>>) {
  const taken = sections.filter((item) => item.type === section.type).map((item) => item.label.trim())
  let next = 2
  while (taken.includes(String(next))) next += 1
  return String(next)
}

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
export function toBody(version: number, sections: DraftSection[], order: DraftEntry[], published: boolean, accepted: ReadonlySet<string>, key?: string | null) {
  return {
    version,
    published: published && sections.length > 0,
    ...(key === undefined ? {} : { key }),
    // Las veces viven en el orden; cada sección se guarda una sola vez.
    sections: sections.map((section) => ({ ...(section.ref ? { ref: section.ref } : {}), type: section.type, label: cleanText(section.label).trim() || null, repeat: 1, ...content(section, accepted), ...(section.reviewed ? { reviewed: true } : {}) })),
    order: order.flatMap((entry) => {
      const section = sections.findIndex((item) => item.key === entry.section)
      return section < 0 ? [] : [{ section, times: entry.times }]
    }),
  }
}

/** El guardado que reescribe los acordes en `toKey` y la deja como tono base; `null` sin tono guardado o si es de otro modo. */
export function transposedBody(lyrics: Lyrics, toKey: string) {
  const moved = transposeLyrics(lyrics, toKey)
  if (!moved) return null
  const drafts = toDraft(moved.sections)
  return toBody(lyrics.version, drafts, toDraftOrder(lyrics, drafts), lyrics.published, new Set(), toKey)
}

/** ¿Hay cambios respecto a lo cargado? Compara lo escrito y el orden, no las claves de las tarjetas. */
export function changed(initial: Pick<Lyrics, 'sections' | 'order' | 'published'>, sections: DraftSection[], order: DraftEntry[], published: boolean) {
  if ((published && sections.length > 0) !== initial.published) return true
  const written = (drafts: DraftSection[], entries: DraftEntry[]) => JSON.stringify([
    drafts.map((section) => [section.type, section.label.trim(), section.text, Boolean(section.reviewed)]),
    entries.map((entry) => [drafts.findIndex((section) => section.key === entry.section), entry.times]),
  ])
  const before = toDraft(initial.sections)
  return written(sections, order) !== written(before, toDraftOrder(initial, before))
}

export function moveItem<T>(items: T[], from: number, to: number) {
  const next = [...items]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

/** Estado de navegación que deja el setlist: título de la canción y a dónde volver (solo rutas internas). */
/** `key` es la tonalidad de la entrada del setlist: con ella se muestran los acordes. */
/** `link`: el enlace de referencia de este servicio, que reemplaza a los de la canción. */
/** Desde un servicio: `serviceId` y `entryId` dicen de qué canto es la letra, y `canEditService` si quien la ve puede cambiar su tono ahí. */
export type LyricsNav = { title?: string; back?: string; key?: string; order?: RefEntry[]; link?: string; serviceId?: string; entryId?: string; canEditService?: boolean }

const isRefEntry = (value: unknown): value is RefEntry => {
  const entry = value as Partial<RefEntry> | null
  return typeof entry?.ref === 'string' && Number.isInteger(entry.times) && entry.times! >= 1 && entry.times! <= limits.maxRepeat
}

export function navState(state: unknown): LyricsNav {
  if (typeof state !== 'object' || state === null) return {}
  const { title, back, key, order, link, serviceId, entryId, canEditService } = state as Record<string, unknown>
  return {
    order: Array.isArray(order) && order.length <= limits.maxOrder && order.every(isRefEntry) ? order : undefined,
    title: typeof title === 'string' && title.trim() ? title.slice(0, 200) : undefined,
    back: typeof back === 'string' && /^\/(?![/\\])/.test(back) ? back : undefined,
    key: typeof key === 'string' && /^[A-G][#b]?m?$/.test(key) ? key : undefined,
    link: typeof link === 'string' && link.length <= 500 ? link : undefined,
    serviceId: typeof serviceId === 'string' && serviceId.length <= 64 ? serviceId : undefined,
    entryId: typeof entryId === 'string' && entryId.length <= 64 ? entryId : undefined,
    canEditService: canEditService === true,
  }
}
