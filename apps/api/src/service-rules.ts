import { z } from 'zod'

export const hhmm =/^([01]\d|2[0-3]):[0-5]\d$/
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => { const d = new Date(`${value}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value) }, { abort: true })

// The church is never part of the body: it is always the caller's active church.
export const newServiceBody = z.strictObject({
  title: z.string().trim().min(1).max(120),
  date: isoDate,
  slot: z.enum(['MORNING', 'AFTERNOON']).optional(),
  time: z.string().regex(hhmm).nullish(),
  // A new service stays a draft until whoever edits publishes it.
  status: z.enum(['DRAFT', 'PUBLISHED']).default('DRAFT'),
  directorId: z.string().trim().min(1).max(64).optional(),
  // The topic is cleaned and capped by the route (preaching-rules imports this file, so it cannot be imported here).
  // Without `personId` it only carries the topic of a preacher still to be chosen.
  preacher: z.strictObject({ personId: z.string().trim().min(1).max(64).optional(), topic: z.string().max(2000).optional() }).refine(preacher => preacher.personId !== undefined || preacher.topic !== undefined).optional(),
}).refine(body => body.directorId !== undefined || body.preacher?.personId !== undefined)
// Correcting a service: any subset of its own fields (the church never travels in the body). `time: null` clears the hour.
export const servicePatch = z.strictObject({
  title: z.string().trim().min(1).max(120).optional(),
  date: isoDate.optional(),
  slot: z.enum(['MORNING', 'AFTERNOON']).optional(),
  time: z.string().regex(hhmm).nullable().optional(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'COMPLETED', 'CANCELLED']).optional(),
  directorId: z.string().trim().min(1).max(64).optional(),
}).refine(body => Object.keys(body).length > 0)
// The church is never part of the body either; the date comes from the path.
export const closedDateBody = z.strictObject({ reason: z.string().trim().min(1).max(120).optional() })
export const monthQuery = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)

export type SlotName = 'SINGLE' | 'MORNING' | 'AFTERNOON'

// Calendar dates carry no time zone: the weekday is a property of the date itself.
export function weekdayOf(date: string) {
  return new Date(`${date}T00:00:00Z`).getUTCDay()
}

/** Chooses the slot a service takes; only a double Sunday has MORNING/AFTERNOON (before/after 12:00). */
export function planSlot(input: { date: string; sundayDouble: boolean; slot?: 'MORNING' | 'AFTERNOON'; time?: string | null }):
  { slot: SlotName } | { error: 'Invalid request' } {
  const doubleDay = input.sundayDouble && weekdayOf(input.date) === 0
  if (!doubleDay) return input.slot ? { error: 'Invalid request' } : { slot: 'SINGLE' }
  if (!input.slot) return { error: 'Invalid request' }
  if (input.time && (input.time < '12:00') !== (input.slot === 'MORNING')) return { error: 'Invalid request' }
  return { slot: input.slot }
}

/**
 * The date, slot and time a service ends up with after an edit. A slot is only meaningful on an enabled double Sunday:
 * moving away from it drops the slot, moving onto it keeps the current one when there is one, and asking for a slot
 * anywhere else is refused.
 */
export function planEdit(current: { date: string; slot: SlotName; time: string | null }, patch: { date?: string; slot?: 'MORNING' | 'AFTERNOON'; time?: string | null }, sundayDouble: boolean):
  { date: string; slot: SlotName; time: string | null } | { error: 'Invalid request' } {
  const date = patch.date ?? current.date
  const time = patch.time === undefined ? current.time : patch.time
  const doubleDay = sundayDouble && weekdayOf(date) === 0
  if (patch.slot && !doubleDay) return { error: 'Invalid request' }
  const slot = doubleDay ? (patch.slot ?? (current.slot === 'SINGLE' ? undefined : current.slot)) : undefined
  const plan = planSlot({ date, sundayDouble, slot, time })
  return 'error' in plan ? plan : { date, time, slot: plan.slot }
}

/** A date holds one service, or two on an enabled double Sunday. */
export function dateCapacity(date: string, sundayDouble: boolean) {
  return sundayDouble && weekdayOf(date) === 0 ? 2 : 1
}

/** Día de calendario actual en Ciudad de México; hoy es válido durante todo el día. */
export function todayInZone(now: Date, zone = 'America/Mexico_City') {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

/** Whoever is looking at the services of one church. `personId` is their person in its directory, when they have one. */
export type Viewer = { canEdit: boolean; personId: string | null; usesPreaching: boolean }
/** The two sides of a service: praise (directing or holding a participation) and preaching. */
export type Parts = { praise: boolean; preaching: boolean }

/**
 * What a plain member can reach: published services they take part in (`part` narrows it to one side). Whoever edits
 * sees everything. Spread into every service filter that a member can reach.
 */
export function visibleTo({ canEdit, personId, usesPreaching }: Viewer, part?: keyof Parts) {
  if (canEdit) return {}
  const praise = personId && part !== 'preaching' ? [{ directorId: personId }, { assignments: { some: { personId } } }] : []
  const preaching = personId && usesPreaching && part !== 'praise' ? [{ preaching: { is: { preacherId: personId } } }] : []
  const sides = [...praise, ...preaching]
  // An account without a person takes part in no service. Prisma drops a nested empty OR, so it asks for no id.
  return { status: { not: 'DRAFT' as const }, OR: sides.length ? sides : [{ id: { in: [] as string[] } }] }
}

/** What a member may open, drafts included: every service for the worship group, otherwise those they take part in. What of it they read is up to `partsOf`. */
export const listedFor = (viewer: Viewer & { seesRoster: boolean }) => (viewer.canEdit || viewer.seesRoster ? {} : { OR: visibleTo(viewer).OR })

/** The viewer's own participations, selected with a service so `partsOf` can read them. */
export const ownAssignments = (personId: string | null) => ({ where: { personId: personId ?? '' }, take: 1, select: { id: true } })

/** The sides of one service the viewer may read. */
export function partsOf(viewer: Viewer, service: { directorId: string | null; assignments: unknown[]; preaching?: { preacherId: string | null } | null }): Parts {
  if (viewer.canEdit) return { praise: true, preaching: true }
  const { personId } = viewer
  if (!personId) return { praise: false, preaching: false }
  return {
    praise: service.directorId === personId || service.assignments.length > 0,
    preaching: viewer.usesPreaching && service.preaching?.preacherId === personId,
  }
}

/** What the viewer personally leads in a service; `undefined` when it is not their turn (or it was cancelled). */
export function turnOf(viewer: { personId: string | null; usesPreaching: boolean }, row: { status: string; directorId: string | null; preaching?: { preacherId: string | null } | null }) {
  if (!viewer.personId || row.status === 'CANCELLED') return undefined
  const directs = row.directorId === viewer.personId
  const preaches = viewer.usesPreaching && row.preaching?.preacherId === viewer.personId
  return directs || preaches ? { directs, preaches } : undefined
}
