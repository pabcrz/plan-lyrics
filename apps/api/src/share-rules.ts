import { z } from 'zod'
import { isoDate } from './service-rules.js'

/** Pure rules of the ministry links; the routes only add access and persistence around them. */

/** Days a link lasts after its last service: one service is reread until the next one; several dates, a little longer. */
export const LINK_DAYS = { service: 7, range: 15 } as const
export const REACTIVATION_DAYS = 15
/** Days a link stays in the list after it expired or was revoked; it is hidden then, never deleted. */
export const HISTORY_DAYS = 30
export const RANGE_DAYS_MAX = 366
export const versions = ['PRAISE', 'PREACHING', 'FULL', 'CONGREGATION', 'MINISTRY', 'CUSTOM'] as const
export type ShareVersion = (typeof versions)[number]
export type LinkStatus = 'ACTIVE' | 'EXPIRED' | 'REVOKED'
export type Blocks = { keys: boolean; notes: boolean; people: boolean; lyrics?: boolean; preaching?: boolean }

const DAY = 86_400_000
const time = (date: string) => Date.parse(`${date}T00:00:00Z`)

/** Calendar arithmetic on `YYYY-MM-DD` dates: a date carries no time zone, so there is no daylight saving to cross. */
export const addDays = (date: string, days: number) => new Date(time(date) + days * DAY).toISOString().slice(0, 10)
export const daysBetween = (from: string, to: string) => Math.round((time(to) - time(from)) / DAY)

/** A link is active from its creation until `LINK_DAYS` after the date of the last service it includes. */
export const validUntil = (lastServiceDate: string, kind: keyof typeof LINK_DAYS) => addDays(lastServiceDate, LINK_DAYS[kind])
/** A reactivation lasts another 15 days, counted from the day it is done. */
export const reactivationEnd = (today: string) => addDays(today, REACTIVATION_DAYS)

type Lifecycle = { revoked: boolean; activeUntil: string }

/** `today` is the church's calendar day (America/Mexico_City): the last valid day counts through its end. */
export function linkStatus(link: Lifecycle, today: string): LinkStatus {
  if (link.revoked) return 'REVOKED'
  return today <= link.activeUntil ? 'ACTIVE' : 'EXPIRED'
}

/**
 * A deactivated link (expired or revoked) can be activated again. Product leaves open whether a reactivated link
 * can be reactivated again; the strictest reading applies: a link is reactivated at most once.
 */
export function reactivation(link: Lifecycle & { reactivated: boolean }, today: string): 'ok' | 'active' | 'used' {
  if (linkStatus(link, today) === 'ACTIVE') return 'active'
  return link.reactivated ? 'used' : 'ok'
}

const id = z.string().trim().min(1).max(64)
const blocksBody = z.strictObject({ keys: z.boolean().optional(), notes: z.boolean().optional(), people: z.boolean().optional(), lyrics: z.boolean().optional(), preaching: z.boolean().optional() })

// The church is never part of the body: it is always the caller's active church.
export const newLinkBody = z.strictObject({
  version: z.enum(versions),
  scope: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('service'), serviceId: id }),
    z.strictObject({ kind: z.literal('range'), from: isoDate, to: isoDate }),
  ]).refine(scope => scope.kind === 'service' || (scope.from <= scope.to && daysBetween(scope.from, scope.to) < RANGE_DAYS_MAX)),
  blocks: blocksBody.optional(),
})
export type NewLinkBody = z.infer<typeof newLinkBody>

/**
 * Tones and BPM are off by default, notes are off by default, and who directs or preaches is on. A block the
 * version cannot show (notes in «alabanza», tones in «predicación») is refused when asked for, never ignored.
 * The congregation version takes none.
 */
export function effectiveBlocks(version: ShareVersion, asked: z.infer<typeof blocksBody> | undefined): Blocks | null {
  // The custom version starts with everything off, people included; notes are part of the preaching.
  if (version === 'CUSTOM') {
    const { keys = false, notes = false, people = false, lyrics = false, preaching = false } = asked ?? {}
    return notes && !preaching ? null : { keys, notes, people, lyrics, preaching }
  }
  if (asked?.lyrics || asked?.preaching) return null
  // The congregation view is fixed: nothing optional, so nothing can be asked for. Who preaches is a setting of the church.
  if (version === 'CONGREGATION') return asked?.keys || asked?.notes || asked?.people ? null : { keys: false, notes: false, people: false }
  // The roster is fixed too: its whole point is who directs and who preaches.
  if (version === 'MINISTRY') return asked?.keys || asked?.notes || asked?.people === false ? null : { keys: false, notes: false, people: true }
  const blocks = { keys: asked?.keys ?? false, notes: asked?.notes ?? false, people: asked?.people ?? true }
  if ((version === 'PRAISE' && blocks.notes) || (version === 'PREACHING' && blocks.keys)) return null
  return blocks
}
