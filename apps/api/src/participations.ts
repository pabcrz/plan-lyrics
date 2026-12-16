import { Hono, type Context } from 'hono'
import type { PrismaClient } from './generated/prisma/client.ts'
import { safeErrorCode } from './errors.js'
import { lockChurch, planOf, roleSelect, slotOrder, teamLinks, type Tx } from './participation-generation.js'
import { assignmentBody, canGo, newAssignmentBody, participationBody, personFits, previewTurns, swapBody } from './participation-rules.js'
import { ensureSeeded } from './roles.js'
import { isoDate, todayInZone, visibleTo, weekdayOf, ownAssignments, partsOf } from './service-rules.js'
import { activeChurch, type Active } from './services.js'
import { requireSession, type SessionConfig, type SessionEnvironment } from './session.js'

type Http = Context<SessionEnvironment>

const param = (c: Http, name: string) => c.req.param(name) ?? ''
const day = (date: Date) => date.toISOString().slice(0, 10)
const dateValue = (date: string) => new Date(`${date}T00:00:00Z`)

async function nameMap(db: Tx | PrismaClient, churchId: string, ids: readonly string[]) {
  const links = await db.churchPerson.findMany({ where: { churchId, personId: { in: [...new Set(ids)] } }, select: { person: { select: { id: true, name: true } } } })
  return new Map(links.map(link => [link.person.id, link.person.name]))
}
const person = (names: Map<string, string>, id: string | null) => id && names.has(id) ? { id, name: names.get(id)! } : null

/** The next service dates of the church's habitual days, as a preview of what generation would do. */
export function upcomingDates(days: readonly { weekday: number; slot: string }[], today: string, count = 6) {
  const out: { date: string; slot: string }[] = []
  for (let offset = 0; offset < 120 && out.length < count; offset++) {
    const date = new Date(dateValue(today).getTime() + offset * 86_400_000).toISOString().slice(0, 10)
    out.push(...days.filter(entry => entry.weekday === weekdayOf(date)).sort((a, b) => slotOrder[a.slot as keyof typeof slotOrder] - slotOrder[b.slot as keyof typeof slotOrder]).map(entry => ({ date, slot: entry.slot })))
  }
  return out.slice(0, count)
}

async function presentRole(db: Tx | PrismaClient, church: Active, roleId: string, today: string) {
  const role = await db.musicalRole.findFirst({ where: { id: roleId, churchId: church.churchId }, select: roleSelect })
  if (!role) return null
  const [links, days] = await Promise.all([teamLinks(db, church.churchId), db.serviceDay.findMany({ where: { churchId: church.churchId }, select: { weekday: true, slot: true } })])
  const plan = planOf(role, links)
  const members = plan.sequences[0].memberIds
  const names = await nameMap(db, church.churchId, members)
  const team = members.map(id => person(names, id)!)
  const dates = upcomingDates(days, today)
  const turns = previewTurns(plan, dates.map(entry => entry.date), new Set(members))
  return {
    roleId, name: role.name, takeTurns: plan.rotationOn, onePerService: role.onePerService, team,
    preview: dates.map((entry, index) => ({ ...entry, people: plan.rotationOn ? team.filter(who => who.id === turns[index].personId) : team.filter(who => canGo(plan, who.id, entry.date)) })),
  }
}

const presentAssignment = (row: { id: string; roleId: string | null; roleName: string; source: string; pending: string | null; personId: string | null; proposedPersonId: string | null }, names: Map<string, string>) => ({
  id: row.id, roleId: row.roleId, roleName: row.roleName, source: row.source, pending: row.pending,
  person: person(names, row.personId), proposed: person(names, row.proposedPersonId),
})
const assignmentSelect = { id: true, roleId: true, roleName: true, source: true, pending: true, personId: true, proposedPersonId: true } as const

export function participationRoutes(config: SessionConfig, db?: PrismaClient, now: () => Date = () => new Date()) {
  const routes = new Hono<SessionEnvironment>()
  for (const path of ['/api/role-participations', '/api/role-participations/*', '/api/role-turns', '/api/assignments', '/api/assignments/*', '/api/services/:serviceId/assignments']) {
    routes.use(path, requireSession(config))
    routes.use(path, async (c, next) => { await next(); c.header('Cache-Control', 'no-store') })
  }
  const guarded = (event: string, handler: (c: Http, db: PrismaClient, church: Active) => Promise<Response>) => async (c: Http) => {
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
  const today = () => todayInZone(now())

  routes.get('/api/role-participations', guarded('participations_list_failed', async (c, db, church) => {
    // It says who plays on the coming dates, so a member does not read it.
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    await ensureSeeded(db, church.churchId)
    const roles = await db.musicalRole.findMany({ where: { churchId: church.churchId }, select: { id: true } })
    const presented = await Promise.all(roles.map(role => presentRole(db, church, role.id, today())))
    return c.json(presented.flatMap(role => role ? [role] : []).sort((a, b) => a.name.localeCompare(b.name, 'es')))
  }))

  // Whether the role's team goes complete or takes turns; the team itself is set on the people.
  routes.put('/api/role-participations/:roleId', guarded('participation_save_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const roleId = param(c, 'roleId')
    const body = participationBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const result = await db.$transaction(async tx => {
      await lockChurch(tx, church.churchId)
      if (!await tx.musicalRole.findFirst({ where: { id: roleId, churchId: church.churchId }, select: { id: true } })) return null
      const { takeTurns, onePerService } = body.data
      if (onePerService !== undefined) await tx.musicalRole.update({ where: { id: roleId }, data: { onePerService } })
      await tx.rolePlan.upsert({ where: { roleId }, update: { takeTurns }, create: { roleId, churchId: church.churchId, habitualIds: [], takeTurns } })
      return presentRole(tx, church, roleId, today())
    })
    return result ? c.json(result) : c.json({ error: 'Not found' }, 404)
  }))

  // Assignments of one service, with the role they belong to and who was proposed when a role is pending.
  routes.get('/api/services/:serviceId/assignments', guarded('assignments_list_failed', async (c, db, church) => {
    const service = await db.service.findFirst({ where: { id: param(c, 'serviceId'), churchId: church.churchId, ...visibleTo(church) }, select: { id: true, title: true, date: true, slot: true, directorId: true, assignments: ownAssignments(church.personId), preaching: { select: { preacherId: true } } } })
    if (!service) return c.json({ error: 'Not found' }, 404)
    // The team is the praise side: a member who only preaches gets it empty.
    const { praise } = partsOf(church, service)
    const rows = !praise ? [] : await db.assignment.findMany({ where: { serviceId: service.id, churchId: church.churchId }, orderBy: [{ roleName: 'asc' }, { createdAt: 'asc' }], select: assignmentSelect })
    const directorId = praise ? service.directorId : null
    const names = await nameMap(db, church.churchId, [...(directorId ? [directorId] : []), ...rows.flatMap(row => [row.personId, row.proposedPersonId].filter((id): id is string => id !== null))])
    return c.json({
      service: { id: service.id, title: service.title, date: day(service.date), slot: service.slot, director: person(names, directorId) },
      assignments: rows.map(row => presentAssignment(row, names)),
    })
  }))

  /** Checks that `personId` may hold `roleId` in the service and returns why not; `ignore` is the assignment being replaced. */
  const fit = async (tx: Tx, church: Active, service: { id: string; date: Date; directorId: string | null }, roleId: string, personId: string, ignore?: string) => {
    if (day(service.date) < today()) return 'Date in the past' as const
    const link = await tx.churchPerson.findFirst({ where: { churchId: church.churchId, personId, removedAt: null }, select: { roleIds: true } })
    if (!link) return 'Invalid request' as const
    // A person only holds the roles an administrator established for them.
    if (!link.roleIds.includes(roleId)) return 'Role not allowed' as const
    const held = await tx.assignment.findMany({ where: { serviceId: service.id, personId, id: ignore ? { not: ignore } : undefined }, select: { roleId: true } })
    const roles = held.flatMap(row => row.roleId ? [row.roleId] : [])
    if (roles.includes(roleId)) return 'Already assigned' as const
    const restrictions = await tx.roleRestriction.findMany({ where: { churchId: church.churchId }, select: { first: true, second: true } })
    return personFits(restrictions, roles, roleId, service.directorId === personId) ? null : 'Combination not allowed' as const
  }
  /** Whether a role limited to one person per service already has somebody else in this one. */
  const roleFull = async (tx: Tx, serviceId: string, roleId: string) =>
    Boolean(await tx.assignment.findFirst({ where: { serviceId, roleId, personId: { not: null }, role: { onePerService: true } }, select: { id: true } }))
  const failure = (c: Http, error = 'Invalid request') => c.json({ error }, error === 'Invalid request' || error === 'Date in the past' ? 400 : 409)

  routes.post('/api/services/:serviceId/assignments', guarded('assignment_creation_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const body = newAssignmentBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const result = await db.$transaction(async tx => {
      await lockChurch(tx, church.churchId)
      const service = await tx.service.findFirst({ where: { id: param(c, 'serviceId'), churchId: church.churchId }, select: { id: true, date: true, directorId: true } })
      const role = await tx.musicalRole.findFirst({ where: { id: body.data.roleId, churchId: church.churchId }, select: { id: true, name: true } })
      if (!service) return 'missing' as const
      if (!role) return { error: 'Invalid request' }
      const problem = await fit(tx, church, service, role.id, body.data.personId)
      if (problem) return { error: problem }
      if (await roleFull(tx, service.id, role.id)) return { error: 'Role full' }
      const row = await tx.assignment.create({ data: { churchId: church.churchId, serviceId: service.id, roleId: role.id, roleName: role.name, personId: body.data.personId, source: 'MANUAL' }, select: assignmentSelect })
      return { row }
    })
    if (result === 'missing') return c.json({ error: 'Not found' }, 404)
    if ('error' in result) return failure(c, result.error)
    return c.json(presentAssignment(result.row, await nameMap(db, church.churchId, [body.data.personId])), 201)
  }))

  // «Reemplazar solo en este servicio»: changes this assignment alone; the rotation cursor and other services stay.
  routes.put('/api/assignments/:assignmentId', guarded('assignment_replace_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const body = assignmentBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const result = await db.$transaction(async tx => {
      await lockChurch(tx, church.churchId)
      const current = await tx.assignment.findFirst({ where: { id: param(c, 'assignmentId'), churchId: church.churchId }, select: { id: true, roleId: true, personId: true, service: { select: { id: true, date: true, directorId: true } } } })
      if (!current) return 'missing' as const
      // A role that no longer exists has nobody to replace: the marker can only be removed.
      if (!current.roleId) return { error: 'Role removed' }
      const problem = await fit(tx, church, current.service, current.roleId, body.data.personId, current.id)
      if (problem) return { error: problem }
      // Changing who plays is fine; filling an empty marker would add a second person.
      if (!current.personId && await roleFull(tx, current.service.id, current.roleId)) return { error: 'Role full' }
      const row = await tx.assignment.update({ where: { id: current.id }, data: { personId: body.data.personId, source: 'MANUAL', pending: null, proposedPersonId: null }, select: assignmentSelect })
      return { row }
    })
    if (result === 'missing') return c.json({ error: 'Not found' }, 404)
    if ('error' in result) return failure(c, result.error)
    return c.json(presentAssignment(result.row, await nameMap(db, church.churchId, [body.data.personId])))
  }))

  routes.delete('/api/assignments/:assignmentId', guarded('assignment_removal_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const result = await db.$transaction(async tx => {
      await lockChurch(tx, church.churchId)
      const current = await tx.assignment.findFirst({ where: { id: param(c, 'assignmentId'), churchId: church.churchId }, select: { id: true, service: { select: { date: true } } } })
      if (!current) return 'missing' as const
      if (day(current.service.date) < today()) return 'past' as const
      await tx.assignment.delete({ where: { id: current.id } })
      return 'removed' as const
    })
    if (result === 'missing') return c.json({ error: 'Not found' }, 404)
    return result === 'past' ? c.json({ error: 'Date in the past' }, 400) : c.body(null, 204)
  }))

  // Swapping is its own explicit action between two turns of the same role; a replacement never does it on the side.
  routes.post('/api/assignments/swap', guarded('assignment_swap_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const body = swapBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success || body.data.first === body.data.second) return c.json({ error: 'Invalid request' }, 400)
    const result = await db.$transaction(async tx => {
      await lockChurch(tx, church.churchId)
      const select = { id: true, roleId: true, personId: true, service: { select: { id: true, date: true, directorId: true } } } as const
      const [first, second] = await Promise.all([body.data.first, body.data.second].map(id => tx.assignment.findFirst({ where: { id, churchId: church.churchId }, select })))
      if (!first || !second) return 'missing' as const
      if (!first.roleId || first.roleId !== second.roleId || !first.personId || !second.personId || first.service.id === second.service.id || first.personId === second.personId) return { error: 'Invalid request' }
      for (const [target, incoming] of [[first, second.personId], [second, first.personId]] as const) {
        const problem = await fit(tx, church, target.service, first.roleId, incoming, target.id)
        if (problem) return { error: problem }
      }
      // Each person lands in the other's service; neither holds the role there yet (checked above), so no unique clash.
      await tx.assignment.update({ where: { id: first.id }, data: { personId: second.personId, source: 'MANUAL' } })
      await tx.assignment.update({ where: { id: second.id }, data: { personId: first.personId, source: 'MANUAL' } })
      return { ok: true }
    })
    if (result === 'missing') return c.json({ error: 'Not found' }, 404)
    if ('error' in result) return failure(c, result.error)
    return c.json({ swapped: [body.data.first, body.data.second] })
  }))

  // Upcoming turns of one role with a person, to choose the counterpart of a swap.
  routes.get('/api/role-turns', guarded('role_turns_failed', async (c, db, church) => {
    const roleId = c.req.query('roleId') ?? ''
    const from = isoDate.safeParse(c.req.query('from') ?? today())
    if (!roleId || !from.success) return c.json({ error: 'Invalid request' }, 400)
    const rows = await db.assignment.findMany({
      where: { churchId: church.churchId, roleId, personId: { not: null }, service: { date: { gte: dateValue(from.data) }, ...visibleTo(church, 'praise') } },
      orderBy: [{ service: { date: 'asc' } }, { service: { slot: 'asc' } }], take: 40,
      select: { id: true, personId: true, service: { select: { id: true, date: true, slot: true } } },
    })
    const names = await nameMap(db, church.churchId, rows.flatMap(row => row.personId ? [row.personId] : []))
    return c.json(rows.map(row => ({ id: row.id, serviceId: row.service.id, date: day(row.service.date), slot: row.service.slot, person: person(names, row.personId) })))
  }))
  return routes
}
