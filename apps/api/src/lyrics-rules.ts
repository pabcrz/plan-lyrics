import { z } from 'zod'
import { nameKey } from './people-rules.js'
import { CHORD_LIMITS, SUFFIX_SHAPE, parseChordPro, parseKey, planTransposition, serializeChordPro, transposeChordPro } from './chord-rules.js'

export const LYRICS_LIMITS = { maxSections: 60, maxText: 4000, maxLabel: 60, maxRepeat: 8, maxOrder: 120 } as const

/** The name a section is shown with: its type's name plus its numbering label («Coro 2», «Final»). */
export const sectionName = (typeName: string, label: string | null) => label ? `${typeName} ${label}` : typeName

// Control characters other than the line break are refused (the text is later rendered by other clients).
const hasControl = (value: string) => [...value].some(char => { const code = char.charCodeAt(0); return code === 0x7f || (code < 0x20 && code !== 0x0a) })

const normalize = (value: string) => value.replace(/\r\n?/g, '\n').split('\n').map(line => line.trim()).join('\n').trim()
const text = z.string()
  .transform(normalize)
  .pipe(z.string().min(1).max(LYRICS_LIMITS.maxText).refine(value => !hasControl(value)))

// An empty label means «no label».
const label = z.string()
  .transform(value => value.trim().replace(/\s+/g, ' ') || null)
  .pipe(z.string().max(LYRICS_LIMITS.maxLabel).refine(value => !hasControl(value)).nullable())

/**
 * A section may carry its chords inline (`chordPro`, ChordPro marks like `[Am]`). The clean `text` is then derived from
 * it, and a `text` that is also sent must be exactly that: the two can never disagree. A chordPro without any mark is
 * stored as plain text (`null`). Omitting `chordPro` (`undefined`) is not the same as sending `null`: a client that
 * does not know about chords keeps the ones its unchanged text already has (see `lyrics.ts`), `null` removes them.
 */
const times = z.number().int().min(1).max(LYRICS_LIMITS.maxRepeat).default(1)
// Stable name of a section inside its song: what an order points at, kept across saves.
const ref = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)

const sectionSchema = (accepted: ReadonlySet<string>) => z.strictObject({
  ref: ref.optional(),
  // The id of a section type; that it exists is checked where the database is (`replace` in lyrics.ts).
  type: z.string().min(1).max(64),
  label: label.nullish().transform(value => value ?? null),
  text: z.string().optional(),
  chordPro: z.string().nullish(),
  repeat: z.number().int().min(1).max(LYRICS_LIMITS.maxRepeat).default(1),
  // «I checked these chords»: clears the review mark a correction of the original left on a version's section.
  reviewed: z.boolean().optional(),
}).transform((value, context) => {
  const fail = () => { context.addIssue({ code: 'custom', message: 'Invalid section' }); return z.NEVER }
  let chordPro: string | null | undefined = value.chordPro === null ? null : undefined
  let candidate = value.text
  if (value.chordPro !== undefined && value.chordPro !== null) {
    // Size first, so an oversized input is never parsed.
    if (value.chordPro.length > CHORD_LIMITS.maxChordPro || hasControl(value.chordPro.replace(/\r\n?/g, '\n'))) return fail()
    const parsed = parseChordPro(value.chordPro.replace(/\r\n?/g, '\n'), accepted)
    if (!parsed.ok) return fail()
    const canonical = canonicalChordPro(parsed)
    if (canonical.chordPro.length > CHORD_LIMITS.maxChordPro) return fail()
    if (value.text !== undefined && value.text !== canonical.text && normalize(value.text) !== canonical.text) return fail()
    candidate = canonical.text
    chordPro = parsed.chords.length > 0 ? canonical.chordPro : null
    // A chorded text is already canonical (and may be only chords): normalizing it again would lose its spacing.
    if (chordPro !== null) {
      return canonical.text.length <= LYRICS_LIMITS.maxText && !hasControl(canonical.text)
        ? { ref: value.ref, type: value.type, label: value.label, text: canonical.text, chordPro, repeat: value.repeat, ...(value.reviewed ? { reviewed: true } : {}) } : fail()
    }
  }
  const clean = text.safeParse(candidate)
  return clean.success ? { ref: value.ref, type: value.type, label: value.label, text: clean.data, chordPro, repeat: value.repeat, ...(value.reviewed ? { reviewed: true } : {}) } : fail()
})

/** A line without words: an intro, an instrumental or a blank one. */
export const isInstrumentalLine = (line: string) => !/[\p{L}\p{N}]/u.test(line)

/**
 * Normalizes a parsed chorded text like `normalize` does with plain text (trimmed lines and edges) and moves each
 * chord offset along, so the derived text always equals what `parseChordPro` finds in the stored `chordPro`. A line
 * with chords and no words keeps its spacing and bars: that is where its chords are.
 */
function canonicalChordPro(parsed: { text: string; chords: Array<{ offset: number; chord: string }> }) {
  let start = 0
  const lines = parsed.text.split('\n').map(line => {
    const own = parsed.chords.filter(item => item.offset >= start && item.offset <= start + line.length).map(item => ({ offset: item.offset - start, chord: item.chord }))
    start += line.length + 1
    const instrumental = own.length > 0 && isInstrumentalLine(line)
    const from = instrumental || !line.trim() ? 0 : line.length - line.trimStart().length
    const to = instrumental ? Math.max(line.trimEnd().length, own.at(-1)!.offset) : line.trimEnd().length
    const text = line.slice(from, Math.max(from, to))
    return { text, chords: own.map(item => ({ offset: Math.min(Math.max(item.offset - from, 0), text.length), chord: item.chord })) }
  })
  const used = (line: (typeof lines)[number]) => line.text !== '' || line.chords.length > 0
  const kept = lines.slice(Math.max(lines.findIndex(used), 0), lines.findLastIndex(used) + 1)
  let offset = 0
  const chords = kept.flatMap(line => {
    const moved = line.chords.map(item => ({ offset: item.offset + offset, chord: item.chord }))
    offset += line.text.length + 1
    return moved
  })
  const text = kept.map(line => line.text).join('\n')
  return { text, chordPro: serializeChordPro(text, chords) }
}

const lyricsKey = z.string().refine(value => parseKey(value) !== null)

/**
 * Replaces the whole lyrics of a song. `version` is the one the client read (0 when none exists yet); the sections,
 * in order, are the order of the song. `published` is optional: absent keeps the stored value (true for a new lyrics that has sections).
 */
export const lyricsBodySchema = (accepted: ReadonlySet<string>) => z.strictObject({
  version: z.number().int().min(0),
  sections: z.array(sectionSchema(accepted)).max(LYRICS_LIMITS.maxSections),
  published: z.boolean().optional(),
  // The tonality of the chorded text (internal data, never public). Absent keeps the stored one; null clears it.
  key: lyricsKey.nullable().optional(),
  // The order the song is sung in, pointing at the sections of this body. Absent: see `lyrics.ts`.
  order: z.array(z.strictObject({ section: z.number().int().min(0), times })).max(LYRICS_LIMITS.maxOrder).optional(),
}).refine(body => body.published !== true || body.sections.length > 0)
  .refine(body => (body.order ?? []).every(entry => entry.section < body.sections.length))
  .refine(body => { const refs = body.sections.flatMap(item => item.ref ?? []); return new Set(refs).size === refs.length })
/** With the built-in chords only. */
export const lyricsBody = lyricsBodySchema(new Set())

export const chordSuffixBody = z.strictObject({ suffix: z.string().regex(SUFFIX_SHAPE) })

/**
 * A section type of the library as an editor sends it. Keywords are matched by `nameKey` when pasting or importing, so
 * two spellings with the same key are one keyword (the first one stays).
 */
const keyword = z.string().transform(value => value.trim().replace(/\s+/g, ' ').toLowerCase()).pipe(z.string().min(1).max(30))
const keywords = z.array(keyword).max(20).transform(words => words.filter((word, index) => words.findIndex(other => nameKey(other) === nameKey(word)) === index))
export const sectionTypeBody = z.strictObject({
  name: z.string().transform(value => value.trim().replace(/\s+/g, ' ')).pipe(z.string().min(1).max(40)),
  keywords: keywords.optional(),
})
export const sectionTypePatch = sectionTypeBody.partial()

/**
 * Whether a type with this name and keywords would make a pasted or imported heading ambiguous: its name or a keyword
 * is already the name or a keyword of another type (`id` is the type being edited, if any).
 */
export function sectionTypeConflict(catalog: ReadonlyArray<{ id: string; name: string; keywords: readonly string[] }>, id: string | undefined, name: string, words: readonly string[]) {
  const others = catalog.filter(type => type.id !== id)
  const taken = new Set(others.flatMap(type => [type.name, ...type.keywords].map(nameKey)))
  if (taken.has(nameKey(name))) return { error: 'Name taken' as const }
  const keyword = words.find(word => taken.has(nameKey(word)))
  return keyword === undefined ? null : { error: 'Keyword taken' as const, keyword }
}

export type LyricsBody = z.infer<typeof lyricsBody>
const storedArrangement = z.array(z.object({ ref: z.string(), times: z.number().int().min(1) }))

/** The own order a service gives a song, as the client sends it: refs of its sections. */
export const ownOrderSchema = z.array(z.strictObject({ ref, times: z.number().int().min(1).max(LYRICS_LIMITS.maxRepeat) })).min(1).max(LYRICS_LIMITS.maxOrder)

/** The entries of an own order whose section the song still has; `null` when none is left (or there is no own order). */
export function keptOrder(arrangement: unknown, sections: ReadonlyArray<{ ref?: string }>) {
  const parsed = storedArrangement.safeParse(arrangement)
  const refs = new Set(sections.map(item => item.ref))
  const kept = (parsed.success ? parsed.data : []).filter(entry => refs.has(entry.ref))
  return kept.length > 0 ? kept : null
}

/**
 * The order of a song as indexes into its sections. The stored arrangement points at refs; whatever no longer exists is
 * dropped. Without a usable one, each section once with its own repetitions.
 */
export function orderOf(arrangement: unknown, sections: ReadonlyArray<{ ref?: string; repeat: number }>) {
  const at = new Map(sections.map((item, index) => [item.ref, index]))
  const parsed = storedArrangement.safeParse(arrangement)
  const order = (parsed.success ? parsed.data : []).flatMap(entry => { const section = at.get(entry.ref); return section === undefined ? [] : [{ section, times: entry.times }] })
  return order.length > 0 ? order : sections.map((item, section) => ({ section, times: item.repeat }))
}

export type StoredLyrics = { published: boolean; key?: string | null; arrangement?: unknown; sections: Array<{ ref?: string; type: { name: string }; label: string | null; text: string; chordPro?: string | null; repeat: number; position: number }> }

/**
 * What the public view may show of a lyrics: only a published one, and only the fields below. A missing lyrics,
 * an unpublished one and a published one without sections are indistinguishable (`null`).
 */
export function publicLyrics(lyrics: StoredLyrics | null | undefined, ownOrder?: unknown) {
  if (!lyrics?.published || lyrics.sections.length === 0) return null
  const sections = [...lyrics.sections].sort((a, b) => a.position - b.position)
  const joined: Array<{ section: number; times: number }> = []
  for (const entry of orderOf(keptOrder(ownOrder, sections) ?? lyrics.arrangement, sections)) {
    const last = joined.at(-1)
    if (last?.section === entry.section) last.times += entry.times
    else joined.push({ ...entry })
  }
  // Intros and instrumentals are for the musicians: lines of bars or blank space left by chords are not shown.
  const shown = joined.map(({ section, times }) => {
    const item = sections[section]!
    return { name: sectionName(item.type.name, item.label), text: item.text.split('\n').filter(line => line === '' || !/^[\s|:-]+$/.test(line)).join('\n').replace(/^\n+|\n+$/g, ''), repeat: times }
  }).filter(item => item.text !== '')
  return shown.length > 0 ? shown : null
}

/**
 * Optional transposition of a read: `semitones` (a signed integer) or `toKey`, never both. Only these two query
 * parameters are looked at; nothing asked is `request: null`.
 */
export function transposeQuery(query: Record<string, string | undefined>) {
  const parsed = z.strictObject({
    semitones: z.string().regex(/^-?\d{1,2}$/).transform(Number).optional(),
    toKey: z.string().refine(value => parseKey(value) !== null).optional(),
  }).refine(value => value.semitones === undefined || value.toKey === undefined)
    .safeParse({ semitones: query.semitones, toKey: query.toKey })
  if (!parsed.success) return { ok: false as const }
  const { semitones, toKey } = parsed.data
  return { ok: true as const, request: semitones !== undefined ? { semitones } : toKey !== undefined ? { toKey } : null }
}

/**
 * The chords and the key of a lyrics moved as requested, as a pure calculation (nothing is stored). `null` when it
 * cannot be done (a target key without a stored one, or of another mode). Stored chords were validated when saved:
 * finding an invalid one is a defect, not a client error, so it throws.
 */
export function transposeLyrics<T extends { chordPro: string | null }>(key: string | null, sections: T[], request: { semitones?: number; toKey?: string }) {
  const plan = planTransposition(key, request, sections.flatMap(item => item.chordPro === null ? [] : [item.chordPro]))
  if (!plan.ok) return null
  return {
    key: plan.key, semitones: plan.semitones,
    sections: sections.map(item => {
      // Moving by zero returns the stored chords as they are, without respelling them.
      if (item.chordPro === null || plan.semitones === 0) return item
      const moved = transposeChordPro(item.chordPro, plan.semitones, plan.spelling)
      if (moved === null) throw new Error('Stored chords are invalid')
      return { ...item, chordPro: moved }
    }),
  }
}
