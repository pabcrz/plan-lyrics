import { z } from 'zod'
import { parseKey } from './chord-rules.js'
import { ownOrderSchema } from './lyrics-rules.js'

export const MAX_ENTRIES = 100
/** Moves every position out of the way while a setlist is renumbered (never reached by MAX_ENTRIES). */
export const POSITION_OFFSET = 1000

export const text = (max: number) => z.string().transform(value => value.trim().replace(/\s+/g, ' ')).pipe(z.string().min(1).max(max))

const REFERENCE_HOSTS = ['youtube.com', 'youtu.be', 'spotify.com', 'spotify.link', 'spotify.app.link']
/** A manual reference link: http(s) to YouTube or Spotify (any subdomain), without credentials. */
export function isReferenceLink(value: string) {
  if (value.length > 500) return false
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false
    if (url.username || url.password) return false
    return REFERENCE_HOSTS.some(host => url.hostname === host || url.hostname.endsWith(`.${host}`))
  } catch { return false }
}
/** The reference links of a song: none is required. */
const songLinks = z.array(z.string().trim().refine(isReferenceLink)).max(10)

// Identity of a song is title + author. Neither the church nor lyrics or chords are part of the body.
// The author may be unknown: it is then stored as an empty string (and compared as such). The tempo is optional; null clears it.
export const newSongBody = z.strictObject({
  title: text(120), author: z.string().transform(value => value.trim().replace(/\s+/g, ' ')).pipe(z.string().max(120)).default(''),
  bpm: z.number().int().min(20).max(300).nullable().optional(),
  visibleToCongregation: z.boolean().optional(),
  links: songLinks.optional(),
})
/** A song being created: `forChurch` keeps it in the active church. Only who edits General has a choice; the songs of the others always stay. */
export const createSongBody = newSongBody.extend({ forChurch: z.boolean().optional() })
/** Editing a song may also set (or, with null, clear) the base key of its lyrics; leaving `key` out keeps it. */
export const songPatchBody = newSongBody.extend({ key: z.string().refine(value => parseKey(value) !== null).nullable().optional() })
/** Adding songs to the repertoire of the active church; the church itself never comes in the body. */
export const churchSongsBody = z.strictObject({ songIds: z.array(z.string().min(1).max(64)).min(1).max(200) })
/** What the active church says of a song: «new», and whether its congregation sees it. What is left out does not change. */
export const churchSongBody = z.strictObject({ isNew: z.boolean().optional(), visible: z.boolean().optional() }).refine(body => body.isNew !== undefined || body.visible !== undefined)
/** The address of the public song page of a church: lowercase words joined by hyphens. */
export const songPageAddress = z.string().min(3).max(60).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
export const songPageBody = z.strictObject({ address: songPageAddress.nullable() })
export const songSearch = z.string().max(120)
/** The library list: a search, the order (title or how much the church used it, either way), the service being planned and an offset (pages of 50). */
export const songListQuery = z.object({
  q: songSearch,
  // `church`: only the repertoire of the active church; `missing`: the library songs it does not have yet;
  // `general` and `all` (the default): the whole library.
  scope: z.enum(['church', 'missing', 'general', 'all']).optional(),
  sort: z.enum(['title', 'uses']).optional(),
  dir: z.enum(['asc', 'desc']).optional(),
  serviceId: z.string().min(1).max(64).optional(),
  offset: z.coerce.number().int().min(0).max(100000).optional(),
})

const contextualKey = z.string().regex(/^(C|C#|D|Eb|E|F|F#|G|Ab|A|Bb|B)m?$/)

// spotify.link and spotify.app.link are the short links of Spotify's «Share» button.
// An empty link means «no link».
const link = z.string().trim().transform(value => value || null).pipe(z.string().refine(isReferenceLink).nullable())

const place = z.number().int().min(0).max(MAX_ENTRIES - 1)
// The moment a song belongs to; only a song names one, and it goes to the end of that moment's block.
const momentId = z.string().min(1).max(64)
export const addEntryBody = z.union([
  z.strictObject({ songId: z.string().trim().min(1).max(64), key: contextualKey.nullish(), link: link.nullish(), order: ownOrderSchema.nullish(), momentId: momentId.optional(), position: place.optional() }),
  z.strictObject({ moment: text(60), position: place.optional() }),
])
export const entryPatch = z.strictObject({ key: contextualKey.nullable().optional(), link: link.optional(), order: ownOrderSchema.nullable().optional(), moment: text(60).optional(), momentId: momentId.nullable().optional() })
  .refine(body => body.key !== undefined || body.link !== undefined || body.order !== undefined || body.moment !== undefined || body.momentId !== undefined)
export const orderBody = z.strictObject({
  version: z.number().int().min(0),
  entryIds: z.array(z.string().min(1).max(64)).min(1).max(MAX_ENTRIES).refine(ids => new Set(ids).size === ids.length),
})

/** The list with `item` inserted at `position` (at the end when absent or out of range). */
export function placeAt<T>(list: readonly T[], item: T, position?: number): T[] {
  const next = [...list]
  next.splice(position === undefined ? next.length : Math.min(position, next.length), 0, item)
  return next
}

/** True when both lists hold exactly the same ids, in any order. */
export function sameIds(current: readonly string[], proposed: readonly string[]) {
  return current.length === proposed.length && new Set(proposed).size === proposed.length && proposed.every(id => current.includes(id))
}

/** An entry as the order sees it: a moment has no song; a song may belong to a moment. */
type Placed = { id: string; songId: string | null; momentId: string | null }

/** True when every moment's songs sit right after it, contiguous, and no loose song or other moment splits a block. */
export function intactBlocks(entries: readonly Placed[]) {
  let open: string | null = null
  return entries.every(entry => {
    if (entry.songId === null) open = entry.id
    else if (entry.momentId === null) open = null
    else return entry.momentId === open
    return true
  })
}

/** The index right after the moment `momentId` and its songs; -1 when it is not a moment of the list. */
export function blockEnd(entries: readonly Placed[], momentId: string) {
  let index = entries.findIndex(entry => entry.id === momentId && entry.songId === null)
  if (index < 0) return -1
  do index++; while (entries[index]?.momentId === momentId)
  return index
}

/**
 * The setlist after the director sends `desired` (song ids in order; the ones not in `entries` are new). Moments stay where
 * they are and the songs that stay keep their entry; reordering them swaps who sits in each place, so a place inside a
 * moment stays inside it. A new song goes right after the one before it (inside the moment only when it lands between two of
 * its songs), or at the end when nothing follows it.
 */
export function mergeSongs<T extends Placed>(entries: readonly T[], desired: readonly string[]): Array<T | { id: null; songId: string; momentId: string | null }> {
  const bySong = new Map(entries.flatMap(entry => entry.songId ? [[entry.songId, entry] as const] : []))
  const staying = desired.filter(songId => bySong.has(songId))
  const places = entries.filter(entry => entry.songId === null || desired.includes(entry.songId))
  let next = 0
  const list: Array<T | { id: null; songId: string; momentId: string | null }> =
    places.map(place => place.songId === null ? place : { ...bySong.get(staying[next++]!)!, momentId: place.momentId })
  const lastStaying = staying.length === 0 ? -1 : desired.indexOf(staying.at(-1)!)
  desired.forEach((songId, index) => {
    if (bySong.has(songId)) return
    if (index > lastStaying) { list.push({ id: null, songId, momentId: null }); return }
    const before = index === 0 ? -1 : list.findIndex(entry => entry.songId === desired[index - 1])
    const block = list[before]?.momentId ?? null
    list.splice(before + 1, 0, { id: null, songId, momentId: block && list[before + 1]?.momentId === block ? block : null })
  })
  return list
}

/** Where a loose entry asked at `position` goes: never inside a block, so a position there moves right after it. */
export function looseSpot(entries: readonly Placed[], position: number) {
  let index = Math.min(position, entries.length)
  while (entries[index]?.momentId) index++
  return index
}
