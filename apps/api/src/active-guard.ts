import type { Context } from 'hono'
import type { PrismaClient } from './generated/prisma/client.ts'
import { safeErrorCode } from './errors.js'
import type { SessionEnvironment } from './session.js'

export type Active = { support?: boolean; churchId: string; name: string; sundayDouble: boolean; usesPreaching: boolean; usesRotation: boolean; songRepeat: { unit: 'WEEKS' | 'SERVICES'; amount: number } | null; congregationShowsPreacher: boolean; newSongLeadWeeks: number; canEdit: boolean; canConfigure: boolean; personId: string | null; seesPreaching: boolean; seesRoster: boolean }

/** The church's repetition rule, or `null` when it is off. */
const repeatRule = (church: { songRepeatUnit: 'WEEKS' | 'SERVICES' | null; songRepeatAmount: number | null }) =>
  church.songRepeatUnit && church.songRepeatAmount ? { unit: church.songRepeatUnit, amount: church.songRepeatAmount } : null

/**
 * The active church is one of the caller's memberships. With several, the client picks it with `X-Church-Id`; the
 * header only narrows, so a church the caller does not belong to simply does not exist (`none`). Without the header,
 * exactly one membership is active and several are `ambiguous`.
 */
export async function activeChurch(db: PrismaClient, subject: string, requestedId?: string): Promise<Active | 'none' | 'ambiguous'> {
  const memberships = await db.membership.findMany({
    where: { user: { clerkSubject: subject }, ...(requestedId ? { churchId: requestedId } : {}) },
    select: { role: true, church: { select: { id: true, name: true, sundayDouble: true, usesPreaching: true, usesRotation: true, songRepeatUnit: true, songRepeatAmount: true, congregationShowsPreacher: true, newSongLeadWeeks: true } } },
  })
  if (memberships.length === 0) return requestedId ? supportChurch(db, subject, requestedId) : 'none'
  if (memberships.length > 1) return 'ambiguous'
  const { role, church } = memberships[0]
  const canEdit = role === 'ADMIN' || role === 'EDITOR'
  // A member only reaches the services their person takes part in; whoever edits also needs theirs to learn it is their turn.
  const person = await db.person.findFirst({
    where: { user: { clerkSubject: subject }, churches: { some: { churchId: church.id, removedAt: null } } },
    select: { id: true, churches: { where: { churchId: church.id }, select: { canDirect: true, canPreach: true, canPlay: true } } },
  })
  const flags = person?.churches[0]
  // Holding a date counts as preaching even if the church later unmarked the person.
  const preaches = canEdit || Boolean(flags?.canPreach) || Boolean(person && await db.servicePreaching.findFirst({ where: { churchId: church.id, preacherId: person.id }, select: { serviceId: true } }))
  // Church settings: the church administrator or the platform owner (who still needs an active church).
  const owner = role === 'ADMIN' ? null : await db.platformOwner.findFirst({ where: { user: { clerkSubject: subject } }, select: { id: true } })
  return {
    churchId: church.id, name: church.name, sundayDouble: church.sundayDouble, usesPreaching: church.usesPreaching, usesRotation: church.usesRotation, songRepeat: repeatRule(church), congregationShowsPreacher: church.congregationShowsPreacher, newSongLeadWeeks: church.newSongLeadWeeks,
    canEdit, canConfigure: role === 'ADMIN' || Boolean(owner), personId: person?.id ?? null,
    // The preaching plan is for whoever preaches or edits; the roster, for the worship group or whoever edits.
    seesPreaching: preaches, seesRoster: canEdit || Boolean(flags?.canPlay || flags?.canDirect),
  }
}

/** Support mode: the platform owner enters a church they do not belong to, with the powers of its administrator. */
async function supportChurch(db: PrismaClient, subject: string, id: string): Promise<Active | 'none'> {
  const owner = await db.platformOwner.findFirst({ where: { user: { clerkSubject: subject } }, select: { id: true } })
  const church = owner ? await db.church.findUnique({ where: { id }, select: { id: true, name: true, sundayDouble: true, usesPreaching: true, usesRotation: true, songRepeatUnit: true, songRepeatAmount: true, congregationShowsPreacher: true, newSongLeadWeeks: true } }) : null
  if (!church) return 'none'
  return { support: true, churchId: church.id, name: church.name, sundayDouble: church.sundayDouble, usesPreaching: church.usesPreaching, usesRotation: church.usesRotation, songRepeat: repeatRule(church), congregationShowsPreacher: church.congregationShowsPreacher, newSongLeadWeeks: church.newSongLeadWeeks, canEdit: true, canConfigure: true, personId: null, seesPreaching: true, seesRoster: true }
}

/** Envelope of the church routes (database availability, active church and safe error logging): the church is always the caller's active one, never the request's. */
export const guarded = (db: PrismaClient | undefined, event: string, handler: (c: Context<SessionEnvironment>, db: PrismaClient, church: Active) => Promise<Response>) =>
  async (c: Context<SessionEnvironment>) => {
    if (!db) return c.json({ error: 'Access unavailable' }, 503)
    try {
      const church = await activeChurch(db, c.get('clerkSubject'), c.req.header('X-Church-Id'))
      if (church === 'none') return c.json({ error: 'Not found' }, 404)
      if (church === 'ambiguous') return c.json({ error: 'Active church required' }, 409)
      return await handler(c, db, church)
    } catch (error) {
      console.error(JSON.stringify({ event, code: safeErrorCode(error) }))
      return c.json({ error: 'Access unavailable' }, 503)
    }
  }
