import { z } from 'zod'
import { MAX_ENTRIES } from './setlist-rules.js'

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

const songIds = (min: number) => z.array(z.string().trim().min(1).max(64)).min(min).max(MAX_ENTRIES).refine(ids => new Set(ids).size === ids.length)

/** What the director sends: the songs in order, at least one. */
export const sendBody = z.strictObject({ songIds: songIds(1) })
/** What the editor confirms when accepting: the final list (it may be empty) and the moment of the proposal they reviewed. */
export const acceptBody = z.strictObject({ songIds: songIds(0), sentAt: z.string().datetime() })

/** Creating a link: only the service. The church is always the caller's active church. */
export const newProposalLinkBody = z.strictObject({ serviceId: z.string().trim().min(1).max(64) })
