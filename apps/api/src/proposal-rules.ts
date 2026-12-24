import { z } from 'zod'
import { nameKey } from './people-rules.js'
import { MAX_ENTRIES, text } from './setlist-rules.js'

const DAY = 86_400_000
const days = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY
const isoDate = (day: number) => new Date(day * DAY).toISOString().slice(0, 10)

/**
 * The notice a new song needs: the weeks are counted from `today` (when the director sends the proposal) to the service date.
 * Returns the first service date that would be late enough when the song is new and the service comes sooner; `null` when it does not apply.
 */
export function tooSoon(weeks: number, isNew: boolean, today: string, serviceDate: string): string | null {
  if (!isNew || weeks === 0) return null
  const first = days(today) + weeks * 7
  return days(serviceDate) < first ? isoDate(first) : null
}

const newTitle = z.strictObject({ title: text(120) })
const known = z.strictObject({ songId: z.string().trim().min(1).max(64) })
const itemKey = (item: { songId: string } | { title: string }) => 'songId' in item ? `id:${item.songId}` : `title:${nameKey(item.title)}`

/** What the director sends: the version of the setlist they edited and its songs in order, at least one; a `title` is a song the library does not have. */
export const sendBody = z.strictObject({
  version: z.number().int().min(0),
  songs: z.array(z.union([known, newTitle])).min(1).max(MAX_ENTRIES).refine(items => new Set(items.map(itemKey)).size === items.length),
})

export type Sent = { proposedAt: Date | null; seenAt: Date | null }
/** The director sent a list after the last time an editor looked. */
export const unseen = ({ proposedAt, seenAt }: Sent) => proposedAt !== null && (seenAt === null || seenAt < proposedAt)

/** Saying the list was seen: the send the editor was looking at, so one that arrived later is still announced. */
export const seenBody = z.strictObject({ serviceId: z.string().trim().min(1).max(64), sentAt: z.iso.datetime() })

/** Creating a link: only the service. The church is always the caller's active church. */
export const proposalServiceBody = z.strictObject({ serviceId: z.string().trim().min(1).max(64) })
