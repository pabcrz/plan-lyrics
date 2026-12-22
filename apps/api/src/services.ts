import { Hono } from 'hono'
import type { PrismaClient } from './generated/prisma/client.ts'
import { safeErrorCode } from './errors.js'
import { batchPeriod, createBatch } from './batches.js'
import { generateForServices, leaveAhead, servicesAhead } from './participation-generation.js'
import { checkSettings } from './settings-rules.js'
import { findSameAfterEdit, findSamePerson, lockPeople, newPersonBody, peopleRoleQuery, personPatch, personRolesBody } from './people-rules.js'
import { singleLine, TOPIC_MAX } from './preaching-rules.js'
import { closedDateBody, dateCapacity, isoDate, monthQuery, newServiceBody, planEdit, planSlot, servicePatch, todayInZone, visibleTo, listedFor, ownAssignments, partsOf, turnOf, type Parts, type Viewer } from './service-rules.js'
import { DIRECTOR_KEY, combinationAllowed } from './role-rules.js'
import { requireSession, type SessionConfig, type SessionEnvironment } from './session.js'

export const timeZone = 'America/Mexico_City'

export type Active = { support?: boolean; churchId: string; name: string; sundayDouble: boolean; usesPreaching: boolean; usesRotation: boolean; songRepeat: { unit: 'WEEKS' | 'SERVICES'; amount: number } | null; congregationShowsPreacher: boolean; newSongLeadWeeks: number; canEdit: boolean; canConfigure: boolean; personId: string | null; seesPreaching: boolean; seesRoster: boolean }

/**
 * The active church is one of the caller's memberships. With several, the client picks it with `X-Church-Id`; the
 * header only narrows, so a church the caller does not belong to simply does not exist (`none`). Without the header,
 * exactly one membership is active and several are `ambiguous`.
 */
/** The church's repetition rule, or `null` when it is off. */
const repeatRule = (church: { songRepeatUnit: 'WEEKS' | 'SERVICES' | null; songRepeatAmount: number | null }) =>
  church.songRepeatUnit && church.songRepeatAmount ? { unit: church.songRepeatUnit, amount: church.songRepeatAmount } : null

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

const serviceSelect = {
  id: true, title: true, date: true, slot: true, time: true, status: true,
  director: { select: { person: { select: { id: true, name: true } } } },
  // Songs only: the moments of the setlist («Ofrenda») are not counted.
  _count: { select: { setlist: { where: { songId: { not: null } } } } },
  // Who preaches and the topic: shown on the cards of whoever has to see them (never the notes or the passages).
  preaching: { select: { topic: true, preacherId: true, preacher: { select: { person: { select: { id: true, name: true } } } } } },
  directorId: true,
} as const
type Row = {
  id: string; title: string; date: Date; slot: string; time: string | null; status: string; director: { person: { id: string; name: string } } | null; _count: { setlist: number }
  preaching?: { topic: string; preacher: { person: { id: string; name: string } } | null } | null
}
/**
 * `preaching` only travels while the church uses preaching (switched off, nothing of it is shown even if it was stored).
 * `parts` is only given for a member: the side they do not take part in is left empty.
 */
const present = (row: Row, usesPreaching = false, parts?: Parts) => ({
  id: row.id, title: row.title, date: row.date.toISOString().slice(0, 10), slot: row.slot,
  time: row.time, status: row.status,
  director: parts?.praise === false ? null : row.director?.person ?? null,
  songCount: parts?.praise === false ? 0 : row._count.setlist,
  preaching: parts?.preaching !== false && usesPreaching && row.preaching ? { topic: row.preaching.topic, preacher: row.preaching.preacher?.person ?? null } : null,
  ...(parts ? { access: parts } : {}),
})
/** The list item of whoever is looking: a member also learns which sides of it are theirs. */
const presentFor = (viewer: Viewer, row: Row & { directorId: string | null; assignments: unknown[]; preaching?: { preacherId: string | null } | null }) => {
  const parts = viewer.canEdit ? undefined : partsOf(viewer, row)
  // Who directs is part of the calendar for whoever lists the service; a member's setlist waits until it is published.
  const songs = parts && (!parts.praise || row.status === 'DRAFT') ? 0 : row._count.setlist
  const listed = present(row, viewer.usesPreaching, parts)
  // Whoever directs needs to know whom to hand over to: the preacher's name, never the topic or anything else.
  const handover = parts && !parts.preaching && viewer.usesPreaching && viewer.personId !== null && row.directorId === viewer.personId && row.preaching
  return { ...listed, preaching: handover ? { topic: '', preacher: row.preaching!.preacher?.person ?? null } : listed.preaching, director: row.director?.person ?? null, songCount: songs, yours: turnOf(viewer, row) }
}

const personSelect = { id: true, name: true, phone: true, email: true, userId: true } as const
// `roleIds` are the musical roles the person may hold; `canDirect`/`canPreach` say who the director and preacher pickers offer.
type Link = { roleIds: string[]; canDirect: boolean; canPreach: boolean; canPlay: boolean; availableDays: number[] }
const linkSelect = { roleIds: true, canDirect: true, canPreach: true, canPlay: true, availableDays: true } as const
const presentPerson = (person: { id: string; name: string; phone: string | null; email: string | null; userId: string | null }, link: Link) =>
  ({ id: person.id, name: person.name, phone: person.phone, email: person.email, hasAccount: person.userId !== null, roleIds: link.roleIds, canDirect: link.canDirect, canPreach: link.canPreach, canPlay: link.canPlay, availableDays: link.availableDays })
// A removed link stays for past services but is invisible everywhere else.
const activeLink = (churchId: string) => ({ churchId, removedAt: null })

// Where the person that an edit or an alta collides with lives: here (the editor may open them) or in another church (only the name is told).
const clash = async (tx: Pick<PrismaClient, 'churchPerson'>, churchId: string, same: { id: string; name: string }) =>
  await tx.churchPerson.findFirst({ where: { ...activeLink(churchId), personId: same.id }, select: { personId: true } })
    ? { here: { id: same.id, name: same.name } }
    : { elsewhere: { name: same.name } }

const presentClosed = (row: { date: Date; reason: string | null }) => ({ date: row.date.toISOString().slice(0, 10), reason: row.reason })

export function serviceRoutes(config: SessionConfig, db?: PrismaClient, now: () => Date = () => new Date()) {
  const routes = new Hono<SessionEnvironment>()
  routes.use('/api/active-church', requireSession(config))
  routes.use('/api/people', requireSession(config))
  routes.use('/api/people/*', requireSession(config))
  routes.use('/api/services', requireSession(config))
  routes.use('/api/services/:serviceId', requireSession(config))
  routes.use('/api/service-batches', requireSession(config))
  routes.use('/api/service-batches/*', requireSession(config))
  routes.use('/api/closed-dates', requireSession(config))
  routes.use('/api/closed-dates/*', requireSession(config))
  routes.use('/api/*', async (c, next) => { await next(); c.header('Cache-Control', 'no-store') })

  // Shared envelope: database availability, active-church resolution and safe error logging.
  const guarded = (event: string, handler: (c: import('hono').Context<SessionEnvironment>, db: PrismaClient, church: Active) => Promise<Response>) =>
    async (c: import('hono').Context<SessionEnvironment>) => {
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

  const presentChurch = async (db: PrismaClient, church: Active) => {
    const days = await db.serviceDay.findMany({
      where: { churchId: church.churchId }, orderBy: [{ weekday: 'asc' }, { slot: 'asc' }],
      select: { weekday: true, slot: true, time: true, title: true },
    })
    return {
      id: church.churchId, name: church.name, sundayDouble: church.sundayDouble, usesPreaching: church.usesPreaching, usesRotation: church.usesRotation, songRepeat: church.songRepeat, congregationShowsPreacher: church.congregationShowsPreacher, newSongLeadWeeks: church.newSongLeadWeeks,
      canEdit: church.canEdit, canConfigure: church.canConfigure, seesPreaching: church.seesPreaching, ...(church.support ? { support: true } : {}), timeZone, days,
    }
  }

  routes.get('/api/active-church', guarded('active_church_failed', async (c, db, church) => c.json(await presentChurch(db, church))))

  // Saving changes only what is prefilled from now on; services already created are never touched.
  routes.put('/api/active-church', guarded('church_settings_failed', async (c, db, church) => {
    if (!church.canConfigure) return c.json({ error: 'Forbidden' }, 403)
    const body = checkSettings(await c.req.json().catch(() => undefined))
    if ('issues' in body) return c.json({ error: 'Invalid request', issues: body.issues }, 400)
    const { days, songRepeat, ...rest } = body.data
    const fields = { ...rest, ...(songRepeat !== undefined ? { songRepeatUnit: songRepeat?.unit ?? null, songRepeatAmount: songRepeat?.amount ?? null } : {}) }
    await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Church" WHERE id = ${church.churchId} FOR UPDATE`
      await tx.church.update({ where: { id: church.churchId }, data: fields })
      await tx.serviceDay.deleteMany({ where: { churchId: church.churchId } })
      await tx.serviceDay.createMany({ data: days.map(day => ({ ...day, churchId: church.churchId })) })
    })
    return c.json(await presentChurch(db, await activeChurch(db, c.get('clerkSubject'), c.req.header('X-Church-Id')) as Active))
  }))

  routes.get('/api/people', guarded('people_failed', async (c, db, church) => {
    const asked = c.req.query('role')
    const role = asked === undefined ? undefined : peopleRoleQuery.safeParse(asked)
    if (role && !role.success) return c.json({ error: 'Invalid request' }, 400)
    const only = role?.data === 'direct' ? { canDirect: true } : role?.data === 'preach' ? { canPreach: true } : role?.data === 'play' ? { canPlay: true } : {}
    const [links, me] = await Promise.all([
      db.churchPerson.findMany({ where: { ...activeLink(church.churchId), ...only }, select: { ...linkSelect, person: { select: personSelect } } }),
      db.user.findUnique({ where: { clerkSubject: c.get('clerkSubject') }, select: { id: true } }),
    ])
    return c.json(links.map(link => ({ id: link.person.id, name: link.person.name, hasAccount: link.person.userId !== null, isYou: me !== null && link.person.userId === me.id, roleIds: link.roleIds, canDirect: link.canDirect, canPreach: link.canPreach, canPlay: link.canPlay }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es')))
  }))

  // The person is always looked up through the active church's link: another church's people do not exist here.
  routes.get('/api/people/:personId', guarded('person_read_failed', async (c, db, church) => {
    const personId = c.req.param('personId')
    const link = await db.churchPerson.findFirst({ where: { ...activeLink(church.churchId), personId }, select: { ...linkSelect, person: { select: personSelect } } })
    if (!link) return c.json({ error: 'Not found' }, 404)
    const today = new Date(`${todayInZone(now())}T00:00:00Z`)
    const [me, elsewhere, upcoming, ahead] = await Promise.all([
      db.user.findUnique({ where: { clerkSubject: c.get('clerkSubject') }, select: { id: true } }),
      db.churchPerson.count({ where: { personId, removedAt: null, churchId: { not: church.churchId } } }),
      db.service.count({ where: { churchId: church.churchId, directorId: personId, status: { not: 'CANCELLED' }, date: { gte: today } } }),
      servicesAhead(db, church.churchId, personId ?? '', today),
    ])
    const isYou = me !== null && link.person.userId === me.id
    // Contact data is for whoever edits services and for the person themselves; what is ahead, only for who edits.
    return c.json({
      ...presentPerson(link.person, link), ...(church.canEdit || isYou ? {} : { phone: null, email: null }),
      isYou, sharedWithOtherChurches: elsewhere > 0, upcomingServices: church.canEdit ? upcoming : 0, upcomingAssignments: church.canEdit ? ahead.size : 0,
    })
  }))

  // A person is never created twice on the platform: the same e-mail, or the same full name (ignoring case and accents) when
  // the e-mails do not tell them apart. One who is already in another church is offered, and added with `reuse`.
  routes.post('/api/people', guarded('person_creation_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const body = newPersonBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const flags = { canDirect: body.data.canDirect ?? false, canPreach: body.data.canPreach ?? false, canPlay: body.data.canPlay ?? false }
    const result = await db.$transaction(async tx => {
      await lockPeople(tx)
      await tx.$queryRaw`SELECT id FROM "Church" WHERE id = ${church.churchId} FOR UPDATE`
      const same = findSamePerson(await tx.person.findMany({ select: { id: true, name: true, email: true } }), body.data)
      if (same) {
        const found = await clash(tx, church.churchId, same)
        if ('here' in found || !body.data.reuse) return found
        const link = await tx.churchPerson.upsert({
          where: { churchId_personId: { churchId: church.churchId, personId: same.id } },
          update: { removedAt: null, roleIds: [], availableDays: [], ...flags }, create: { churchId: church.churchId, personId: same.id, ...flags }, select: linkSelect,
        })
        return { link, person: await tx.person.findUniqueOrThrow({ where: { id: same.id }, select: personSelect }), status: 200 as const }
      }
      const link = { roleIds: [] as string[], availableDays: [] as number[], ...flags }
      return { link, status: 201 as const, person: await tx.person.create({
        data: { name: body.data.name, phone: body.data.phone ?? null, email: body.data.email ?? null, churches: { create: { churchId: church.churchId, ...flags } } }, select: personSelect,
      }) }
    })
    if ('here' in result) return c.json({ error: 'Name exists', existing: result.here }, 409)
    if ('elsewhere' in result) return c.json({ error: 'Name exists', elsewhere: result.elsewhere }, 409)
    return c.json(presentPerson(result.person, result.link), result.status)
  }))

  // Personal data is general, so it changes for every church of the person; nothing church-specific is touched.
  routes.patch('/api/people/:personId', guarded('person_update_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const personId = c.req.param('personId')!
    const body = personPatch.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const result = await db.$transaction(async tx => {
      // Same order as the creation (people, then church), so two edits and a creation never wait on each other.
      if (body.data.name !== undefined || body.data.email !== undefined) await lockPeople(tx)
      await tx.$queryRaw`SELECT id FROM "Church" WHERE id = ${church.churchId} FOR UPDATE`
      if (!await tx.churchPerson.findFirst({ where: { ...activeLink(church.churchId), personId }, select: { personId: true } })) return 'missing' as const
      const { canDirect, canPreach, canPlay, availableDays, ...personal } = body.data
      if (personal.name !== undefined || personal.email !== undefined) {
        const [everyone, current] = await Promise.all([tx.person.findMany({ select: { id: true, name: true, email: true } }), tx.person.findUniqueOrThrow({ where: { id: personId }, select: { id: true, name: true, email: true } })])
        const same = findSameAfterEdit(everyone, current, personal)
        if (same) return await clash(tx, church.churchId, same)
      }
      // Days are the church's service weekdays; all of them is the same as no restriction.
      let days: number[] | undefined
      if (availableDays !== undefined) {
        const serviceWeekdays = new Set((await tx.serviceDay.findMany({ where: { churchId: church.churchId }, select: { weekday: true } })).map(day => day.weekday))
        if (availableDays.some(day => !serviceWeekdays.has(day))) return 'invalid-days' as const
        days = [...serviceWeekdays].every(day => availableDays.includes(day)) ? [] : [...availableDays].sort((a, b) => a - b)
      }
      // Roles belong to this church's link; personal data is shared by every church of the person.
      // Leaving the worship group takes the musical roles away.
      const link = await tx.churchPerson.update({ where: { churchId_personId: { churchId: church.churchId, personId } }, data: { canDirect, canPreach, canPlay, availableDays: days, ...(canPlay === false ? { roleIds: [] } : {}) }, select: linkSelect })
      const person = Object.keys(personal).length > 0
        ? await tx.person.update({ where: { id: personId }, data: personal, select: personSelect })
        : await tx.person.findUniqueOrThrow({ where: { id: personId }, select: personSelect })
      return { person, link }
    })
    if (result === 'missing') return c.json({ error: 'Not found' }, 404)
    if (result === 'invalid-days') return c.json({ error: 'Invalid request' }, 400)
    if ('here' in result) return c.json({ error: 'Name exists', existing: result.here }, 409)
    if ('elsewhere' in result) return c.json({ error: 'Name exists', elsewhere: result.elsewhere }, 409)
    return c.json(presentPerson(result.person, result.link))
  }))

  // Which musical roles the person may hold in THIS church. Only an administrator sets them (a role is church data, never
  // personal data), and every id must be a role of this church.
  routes.put('/api/people/:personId/roles', guarded('person_roles_failed', async (c, db, church) => {
    if (!church.canConfigure) return c.json({ error: 'Forbidden' }, 403)
    const personId = c.req.param('personId')
    const body = personRolesBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const result = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Church" WHERE id = ${church.churchId} FOR UPDATE`
      if (await tx.musicalRole.count({ where: { churchId: church.churchId, id: { in: body.data.roleIds } } }) !== body.data.roleIds.length) return 'invalid' as const
      // Only the worship group holds musical roles; taking all of them away is always allowed.
      if (body.data.roleIds.length > 0 && !await tx.churchPerson.findFirst({ where: { ...activeLink(church.churchId), personId }, select: { canPlay: true } }).then(row => row?.canPlay ?? true)) return 'not-in-group' as const
      const changed = await tx.churchPerson.updateMany({ where: { ...activeLink(church.churchId), personId }, data: { roleIds: body.data.roleIds } })
      return changed.count > 0 ? 'ok' as const : 'missing' as const
    })
    if (result === 'missing') return c.json({ error: 'Not found' }, 404)
    if (result === 'invalid') return c.json({ error: 'Invalid request' }, 400)
    if (result === 'not-in-group') return c.json({ error: 'Not in worship group' }, 409)
    return c.json({ roleIds: body.data.roleIds })
  }))

  // Removing ends the person's membership of this directory; the person and past services stay, and in services ahead their roles turn pending and they stop directing or preaching.
  routes.delete('/api/people/:personId', guarded('person_removal_failed', async (c, db, church) => {
    if (!church.canConfigure) return c.json({ error: 'Forbidden' }, 403)
    const personId = c.req.param('personId')
    const today = new Date(`${todayInZone(now())}T00:00:00Z`)
    const removed = await db.$transaction(async tx => {
      const link = await tx.churchPerson.updateMany({ where: { ...activeLink(church.churchId), personId }, data: { removedAt: new Date() } })
      if (link.count > 0) await leaveAhead(tx, church.churchId, personId ?? '', today)
      return link.count
    })
    return removed > 0 ? c.body(null, 204) : c.json({ error: 'Not found' }, 404)
  }))

  // The next services of every church the caller belongs to (never support-mode churches): the home of people with several churches.
  routes.use('/api/me/agenda', requireSession(config))
  routes.get('/api/me/agenda', async (c) => {
    if (!db) return c.json({ error: 'Access unavailable' }, 503)
    try {
      const subject = c.get('clerkSubject')
      const memberships = await db.membership.findMany({ where: { user: { clerkSubject: subject } }, select: { role: true, church: { select: { id: true, name: true, usesPreaching: true } } } })
      const person = await db.person.findFirst({ where: { user: { clerkSubject: subject } }, select: { id: true, churches: { where: { removedAt: null }, select: { churchId: true } } } })
      const mine = new Map(memberships.map(({ role, church }) => [church.id, {
        name: church.name, usesPreaching: church.usesPreaching, canEdit: role !== 'MEMBER',
        personId: person?.churches.some(link => link.churchId === church.id) ? person.id : null,
      }]))
      const rows = await db.service.findMany({
        where: { date: { gte: new Date(`${todayInZone(now())}T00:00:00Z`) }, OR: [...mine].map(([churchId, viewer]) => ({ churchId, ...visibleTo(viewer) })) },
        orderBy: [{ date: 'asc' }, { slot: 'asc' }], take: 60, select: { ...serviceSelect, assignments: ownAssignments(person?.id ?? null), churchId: true },
      })
      return c.json(rows.map(row => ({ ...presentFor(mine.get(row.churchId)!, row), churchId: row.churchId, churchName: mine.get(row.churchId)!.name })))
    } catch (error) {
      console.error(JSON.stringify({ event: 'agenda_failed', code: safeErrorCode(error) }))
      return c.json({ error: 'Access unavailable' }, 503)
    }
  })

  routes.get('/api/services', guarded('services_list_failed', async (c, db, church) => {
    const month = monthQuery.safeParse(c.req.query('month'))
    if (!month.success) return c.json({ error: 'Invalid request' }, 400)
    const [year, number] = month.data.split('-').map(Number)
    const rows = await db.service.findMany({
      where: { churchId: church.churchId, date: { gte: new Date(Date.UTC(year, number - 1, 1)), lt: new Date(Date.UTC(year, number, 1)) }, ...listedFor(church) },
      orderBy: [{ date: 'asc' }, { slot: 'asc' }], select: { ...serviceSelect, assignments: { where: { personId: { not: null } }, select: { personId: true, roleName: true } } },
    })
    const ids = [...new Set(rows.flatMap(row => row.assignments.map(item => item.personId!)))]
    const links = await db.churchPerson.findMany({ where: { churchId: church.churchId, personId: { in: ids } }, select: { person: { select: { id: true, name: true } } } })
    const names = new Map(links.map(link => [link.person.id, link.person.name]))
    const isYou = (id: string) => id === church.personId
    return c.json(rows.map(row => {
      const roles = [...new Set(row.assignments.map(item => item.roleName))].sort((a, b) => a.localeCompare(b, 'es'))
      return {
        ...presentFor(church, { ...row, assignments: row.assignments.filter(item => isYou(item.personId!)) }),
        team: roles.map(role => ({ role, people: row.assignments.filter(item => item.roleName === role)
          .map(item => ({ name: names.get(item.personId!) ?? '', isYou: isYou(item.personId!) }))
          .sort((a, b) => a.name.localeCompare(b.name, 'es')) })),
      }
    }))
  }))

  routes.post('/api/services', guarded('service_creation_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const body = newServiceBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const { directorId, preacher, date, ...fields } = body.data
    if (date < todayInZone(now())) return c.json({ error: 'Date in the past' }, 400)
    const topic = singleLine(preacher?.topic ?? '')
    if (topic.length > TOPIC_MAX) return c.json({ error: 'Invalid request' }, 400)
    // Nothing of preaching can be stored while the church has it switched off.
    if (preacher && !church.usesPreaching) return c.json({ error: 'Preaching disabled' }, 409)
    if (directorId && preacher?.personId === directorId) return c.json({ error: 'Directs and preaches' }, 400)
    const plan = planSlot({ date, sundayDouble: church.sundayDouble, slot: fields.slot, time: fields.time })
    if ('error' in plan) return c.json({ error: plan.error }, 400)
    const dateValue = new Date(`${date}T00:00:00Z`)
    // The unique (church, date, slot) index rejects a repeated slot even if the count allows another service.
    const result = await db.$transaction(async tx => {
      // Serialize creations per church so the capacity check cannot race another request.
      await tx.$queryRaw`SELECT id FROM "Church" WHERE id = ${church.churchId} FOR UPDATE`
      if (await tx.closedDate.findUnique({ where: { churchId_date: { churchId: church.churchId, date: dateValue } }, select: { date: true } })) return 'closed' as const
      // The switch is read again under the lock: an administrator may have turned preaching off since the first check.
      if (preacher && !(await tx.church.findUniqueOrThrow({ where: { id: church.churchId }, select: { usesPreaching: true } })).usesPreaching) return 'off' as const
      // Each job only accepts people the church marked for it.
      if (directorId && !await tx.churchPerson.findFirst({ where: { ...activeLink(church.churchId), personId: directorId, canDirect: true }, select: { personId: true } })) return 'person' as const
      if (preacher?.personId && !await tx.churchPerson.findFirst({ where: { ...activeLink(church.churchId), personId: preacher.personId, canPreach: true }, select: { personId: true } })) return 'person' as const
      const taken = await tx.service.count({ where: { churchId: church.churchId, date: dateValue } })
      if (taken >= dateCapacity(date, church.sundayDouble)) return 'full' as const
      const created = await tx.service.create({
        data: { churchId: church.churchId, directorId: directorId ?? null, date: dateValue, slot: plan.slot, title: fields.title, time: fields.time ?? null, status: fields.status },
        select: { ...serviceSelect, id: true },
      })
      if (preacher?.personId || topic) await tx.servicePreaching.create({ data: { serviceId: created.id, churchId: church.churchId, preacherId: preacher?.personId ?? null, topic } })
      // Habitual people and the rotation's next turns, under the same church lock as the creation. Without a
      // director the musical side is still to plan: nothing is generated until one is chosen.
      if (directorId) await generateForServices(tx, church.churchId, [{ id: created.id, date, slot: plan.slot, directorId }])
      return created
    }).catch(error => { if (safeErrorCode(error) === 'P2002') return 'full' as const; throw error })
    if (result === 'off') return c.json({ error: 'Preaching disabled' }, 409)
    if (result === 'person') return c.json({ error: 'Invalid request' }, 400)
    if (result === 'full') return c.json({ error: 'Date full' }, 409)
    if (result === 'closed') return c.json({ error: 'Date closed' }, 409)
    return c.json(present(result, church.usesPreaching), 201)
  }))

  // Correcting a service: title, date, hour, status and director. Dates are checked like a creation (not in the past,
  // not closed, not full), and a new director must not break a role combination the church forbids in this service.
  routes.patch('/api/services/:serviceId', guarded('service_update_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const body = servicePatch.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const id = c.req.param('serviceId')!
    const result = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Church" WHERE id = ${church.churchId} FOR UPDATE`
      const current = await tx.service.findFirst({ where: { id, churchId: church.churchId }, select: { date: true, slot: true, time: true, directorId: true, preaching: { select: { preacherId: true } } } })
      if (!current) return 'missing' as const
      const currentDate = current.date.toISOString().slice(0, 10)
      // Title, status and director never re-plan the slot: a service created before the church enabled a double Sunday stays editable.
      const touchesWhen = body.data.date !== undefined || body.data.slot !== undefined || body.data.time !== undefined
      const plan = touchesWhen ? planEdit({ date: currentDate, slot: current.slot, time: current.time }, body.data, church.sundayDouble) : { date: currentDate, slot: current.slot, time: current.time }
      if ('error' in plan) return 'invalid' as const
      const dateValue = new Date(`${plan.date}T00:00:00Z`)
      if (plan.date !== currentDate || plan.slot !== current.slot) {
        if (plan.date !== currentDate) {
          if (plan.date < todayInZone(now())) return 'past' as const
          if (await tx.closedDate.findUnique({ where: { churchId_date: { churchId: church.churchId, date: dateValue } }, select: { date: true } })) return 'closed' as const
        }
        if (await tx.service.count({ where: { churchId: church.churchId, date: dateValue, id: { not: id } } }) >= dateCapacity(plan.date, church.sundayDouble)) return 'full' as const
      }
      const { directorId } = body.data
      if (directorId && directorId !== current.directorId) {
        if (current.preaching?.preacherId === directorId) return 'both' as const
        if (!await tx.churchPerson.findFirst({ where: { ...activeLink(church.churchId), personId: directorId, canDirect: true }, select: { personId: true } })) return 'invalid' as const
        const [held, restrictions] = await Promise.all([
          tx.assignment.findMany({ where: { serviceId: id, personId: directorId }, select: { roleId: true } }),
          tx.roleRestriction.findMany({ where: { churchId: church.churchId }, select: { first: true, second: true } }),
        ])
        if (!combinationAllowed(restrictions, [...held.flatMap(row => row.roleId ? [row.roleId] : []), DIRECTOR_KEY])) return 'combination' as const
      }
      const updated = await tx.service.update({
        where: { id },
        data: { ...(body.data.title !== undefined ? { title: body.data.title } : {}), ...(body.data.status ? { status: body.data.status } : {}), ...(directorId ? { directorId } : {}), date: dateValue, slot: plan.slot, time: plan.time },
        select: serviceSelect,
      })
      // A service that had no director has no musical assignments yet: they are generated now (manual ones, if any, stay).
      if (directorId && !current.directorId && await tx.assignment.count({ where: { serviceId: id } }) === 0) {
        await generateForServices(tx, church.churchId, [{ id, date: plan.date, slot: plan.slot, directorId }])
      }
      // A link of this single service follows its date.
      if (plan.date !== currentDate) await tx.shareLink.updateMany({ where: { serviceId: id, churchId: church.churchId }, data: { fromDate: dateValue, toDate: dateValue } })
      return updated
    }).catch(error => { if (safeErrorCode(error) === 'P2002') return 'full' as const; throw error })
    if (result === 'both') return c.json({ error: 'Directs and preaches' }, 400)
    if (result === 'missing') return c.json({ error: 'Not found' }, 404)
    if (result === 'invalid') return c.json({ error: 'Invalid request' }, 400)
    if (result === 'past') return c.json({ error: 'Date in the past' }, 400)
    if (result === 'closed') return c.json({ error: 'Date closed' }, 409)
    if (result === 'full') return c.json({ error: 'Date full' }, 409)
    if (result === 'combination') return c.json({ error: 'Combination not allowed' }, 409)
    return c.json(present(result, church.usesPreaching))
  }))

  // Deleting a service removes what hangs from it (setlist, assignments, preaching, its share links); people and songs stay.
  routes.delete('/api/services/:serviceId', guarded('service_deletion_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const removed = await db.service.deleteMany({ where: { id: c.req.param('serviceId')!, churchId: church.churchId } })
    return removed.count > 0 ? c.body(null, 204) : c.json({ error: 'Not found' }, 404)
  }))

  // Monthly batch: the reviewed assignment is validated again and created atomically (see batches.ts).
  routes.get('/api/service-batches/period', guarded('batch_period_failed', (c, db, church) => batchPeriod(c, db, church, now())))
  routes.post('/api/service-batches', guarded('batch_creation_failed', (c, db, church) => createBatch(c, db, church, now())))

  // «No hay culto»: the date is a path parameter, the church always the caller's active one.
  routes.get('/api/closed-dates', guarded('closed_dates_list_failed', async (c, db, church) => {
    const month = monthQuery.safeParse(c.req.query('month'))
    if (!month.success) return c.json({ error: 'Invalid request' }, 400)
    const [year, number] = month.data.split('-').map(Number)
    const rows = await db.closedDate.findMany({
      where: { churchId: church.churchId, date: { gte: new Date(Date.UTC(year, number - 1, 1)), lt: new Date(Date.UTC(year, number, 1)) } },
      orderBy: { date: 'asc' }, select: { date: true, reason: true },
    })
    return c.json(rows.map(presentClosed))
  }))

  routes.put('/api/closed-dates/:date', guarded('closed_date_mark_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const date = isoDate.safeParse(c.req.param('date'))
    const body = closedDateBody.safeParse(await c.req.json().catch(() => ({})))
    if (!date.success || !body.success) return c.json({ error: 'Invalid request' }, 400)
    if (date.data < todayInZone(now())) return c.json({ error: 'Date in the past' }, 400)
    const dateValue = new Date(`${date.data}T00:00:00Z`)
    const reason = body.data.reason ?? null
    const result = await db.$transaction(async tx => {
      // Same per-church lock as service creation: a service and a mark cannot both claim the date.
      await tx.$queryRaw`SELECT id FROM "Church" WHERE id = ${church.churchId} FOR UPDATE`
      if (await tx.service.count({ where: { churchId: church.churchId, date: dateValue } }) > 0) return 'service' as const
      const key = { churchId_date: { churchId: church.churchId, date: dateValue } }
      const existed = Boolean(await tx.closedDate.findUnique({ where: key, select: { date: true } }))
      const row = await tx.closedDate.upsert({ where: key, update: { reason }, create: { churchId: church.churchId, date: dateValue, reason }, select: { date: true, reason: true } })
      return { row, existed }
    })
    if (result === 'service') return c.json({ error: 'Date has service' }, 409)
    return c.json(presentClosed(result.row), result.existed ? 200 : 201)
  }))

  routes.delete('/api/closed-dates/:date', guarded('closed_date_unmark_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const date = isoDate.safeParse(c.req.param('date'))
    if (!date.success) return c.json({ error: 'Invalid request' }, 400)
    const removed = await db.closedDate.deleteMany({ where: { churchId: church.churchId, date: new Date(`${date.data}T00:00:00Z`) } })
    return removed.count > 0 ? c.body(null, 204) : c.json({ error: 'Not found' }, 404)
  }))
  return routes
}
