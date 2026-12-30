import { Hono, type Context } from 'hono'
import type { PrismaClient } from './generated/prisma/client.ts'
import { safeErrorCode } from './errors.js'
import { findSameAfterEdit, findSamePerson, lockPeople, platformLinkBody, rolesAfter, rolesGiven, platformPersonBody, platformPersonPatch } from './people-rules.js'
import { leaveAhead, lockChurch } from './participation-generation.js'
import { rewriteIds } from './person-ids.js'
import { todayInZone } from './service-rules.js'
import { requireSession, type SessionConfig, type SessionEnvironment } from './session.js'
import { userCapability } from './users.js'

const personSelect = { id: true, name: true, phone: true, email: true, userId: true } as const
type PersonRow = { id: string; name: string; phone: string | null; email: string | null; userId: string | null }
const present = (person: PersonRow) => ({ id: person.id, name: person.name, phone: person.phone, email: person.email, hasAccount: person.userId !== null })
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'es')

/** Envelope of the platform routes: only the platform owner gets in; anyone else receives the generic 404. */
export const platformOwned = (db: PrismaClient | undefined, event: string, handler: (c: Context<SessionEnvironment>, db: PrismaClient) => Promise<Response>) =>
  async (c: Context<SessionEnvironment>) => {
    if (!db) return c.json({ error: 'Access unavailable' }, 503)
    try {
      if (!(await userCapability(db, c.get('clerkSubject')))?.owner) return c.json({ error: 'Not found' }, 404)
      return await handler(c, db)
    } catch (error) {
      console.error(JSON.stringify({ event, code: safeErrorCode(error) }))
      return c.json({ error: 'Access unavailable' }, 503)
    }
  }

/** Personas y sus iglesias vistas desde arriba: solo el superadministrador. Cualquier otra persona recibe el 404 genérico. */
export function platformPeopleRoutes(config: SessionConfig, db?: PrismaClient, now: () => Date = () => new Date()) {
  const routes = new Hono<SessionEnvironment>()
  routes.use('/api/platform/*', requireSession(config))
  routes.use('/api/platform/*', async (c, next) => { await next(); c.header('Cache-Control', 'no-store') })

  const owned = (event: string, handler: Parameters<typeof platformOwned>[2]) => platformOwned(db, event, handler)

  routes.get('/api/platform/people', owned('platform_people_failed', async (c, db) => {
    const people = await db.person.findMany({ select: { ...personSelect, churches: { where: { removedAt: null }, select: { churchId: true, canPlay: true, canDirect: true, canPreach: true, roleIds: true } } } })
    return c.json(people.sort(byName).map(({ churches, ...person }) => ({
      ...present(person), churches: churches.map(({ churchId, ...link }) => ({ id: churchId, ...link })),
    })))
  }))

  routes.get('/api/platform/churches', owned('platform_churches_failed', async (c, db) => {
    const churches = await db.church.findMany({ select: { id: true, name: true, usesPreaching: true, musicalRoles: { select: { id: true, name: true } } } })
    return c.json(churches.sort(byName).map(({ musicalRoles, ...church }) => ({ ...church, roles: musicalRoles.sort(byName) })))
  }))

  routes.post('/api/platform/people', owned('platform_person_creation_failed', async (c, db) => {
    const body = platformPersonBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const result = await db.$transaction(async tx => {
      await lockPeople(tx)
      const same = findSamePerson(await tx.person.findMany({ select: { id: true, name: true, email: true } }), body.data)
      if (same) return { same: { id: same.id, name: same.name } }
      return { person: await tx.person.create({ data: { name: body.data.name, phone: body.data.phone ?? null, email: body.data.email ?? null }, select: personSelect }) }
    })
    if ('same' in result) return c.json({ error: 'Name exists', existing: result.same }, 409)
    return c.json({ ...present(result.person), churches: [] }, 201)
  }))

  routes.patch('/api/platform/people/:personId', owned('platform_person_update_failed', async (c, db) => {
    const personId = c.req.param('personId')!
    const body = platformPersonPatch.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const result = await db.$transaction(async tx => {
      await lockPeople(tx)
      const current = await tx.person.findUnique({ where: { id: personId }, select: { id: true, name: true, email: true } })
      if (!current) return 'missing' as const
      const same = findSameAfterEdit(await tx.person.findMany({ select: { id: true, name: true, email: true } }), current, body.data)
      if (same) return { same: { id: same.id, name: same.name } }
      return { person: await tx.person.update({ where: { id: personId }, data: body.data, select: personSelect }) }
    })
    if (result === 'missing') return c.json({ error: 'Not found' }, 404)
    if ('same' in result) return c.json({ error: 'Name exists', existing: result.same }, 409)
    return c.json(present(result.person))
  }))

  // Lo que dejaría sin persona eliminarla: se muestra antes de confirmar.
  routes.get('/api/platform/people/:personId/impact', owned('platform_person_impact_failed', async (c, db) => {
    const personId = c.req.param('personId')!
    const person = await db.person.findUnique({ where: { id: personId }, select: { userId: true } })
    if (!person) return c.json({ error: 'Not found' }, 404)
    const [directed, preached, assigned] = await Promise.all([
      db.service.findMany({ where: { directorId: personId }, select: { id: true } }),
      db.servicePreaching.findMany({ where: { preacherId: personId }, select: { serviceId: true } }),
      db.assignment.findMany({ where: { personId }, select: { serviceId: true } }),
    ])
    const services = new Set([...directed.map(row => row.id), ...preached.map(row => row.serviceId), ...assigned.map(row => row.serviceId)])
    return c.json({ services: services.size, assignments: assigned.length, hasAccount: person.userId !== null })
  }))

  // Elimina a la persona de la plataforma. Sus servicios quedan sin director o predicador y sus asignaciones sin persona
  // (con el aviso de «persona eliminada»), pasados incluidos. Con cuenta de acceso no se elimina: quedaría un acceso huérfano.
  routes.delete('/api/platform/people/:personId', owned('platform_person_removal_failed', async (c, db) => {
    const personId = c.req.param('personId')!
    const result = await db.$transaction(async tx => {
      await lockPeople(tx)
      const person = await tx.person.findUnique({ where: { id: personId }, select: { userId: true } })
      if (!person) return 'missing' as const
      if (person.userId) return 'account' as const
      // En orden de id, para que dos eliminaciones no se esperen entre sí; así no se escapa un servicio que se está creando.
      await tx.$queryRaw`SELECT id FROM "Church" WHERE id IN (SELECT "churchId" FROM "ChurchPerson" WHERE "personId" = ${personId}) ORDER BY id FOR UPDATE`
      await tx.assignment.updateMany({ where: { personId }, data: { personId: null, pending: 'PERSON_REMOVED', proposedPersonId: null } })
      await tx.assignment.updateMany({ where: { proposedPersonId: personId }, data: { proposedPersonId: null } })
      await tx.service.updateMany({ where: { directorId: personId }, data: { directorId: null } })
      await tx.servicePreaching.updateMany({ where: { preacherId: personId }, data: { preacherId: null } })
      await rewriteIds(tx, personId, null)
      await tx.person.delete({ where: { id: personId } })
      return 'removed' as const
    })
    if (result === 'missing') return c.json({ error: 'Not found' }, 404)
    if (result === 'account') return c.json({ error: 'Has account' }, 409)
    return c.body(null, 204)
  }))

  // Crea o reactiva el enlace de la persona con la iglesia, con sus grupos y roles musicales.
  routes.put('/api/platform/people/:personId/churches/:churchId', owned('platform_link_failed', async (c, db) => {
    const personId = c.req.param('personId')!
    const churchId = c.req.param('churchId')!
    const body = platformLinkBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const given = rolesGiven(body.data)
    const result = await db.$transaction(async tx => {
      if (!await tx.person.findUnique({ where: { id: personId }, select: { id: true } })) return 'missing' as const
      if ((await lockChurch(tx, churchId)).length === 0) return 'missing' as const
      if (await tx.musicalRole.count({ where: { churchId, id: { in: given } } }) !== given.length) return 'invalid' as const
      const link = await tx.churchPerson.findFirst({ where: { churchId, personId, removedAt: null }, select: { canPlay: true, canDirect: true, canPreach: true, roleIds: true } })
      const { canPlay = link?.canPlay ?? false, canDirect = link?.canDirect ?? false, canPreach = link?.canPreach ?? false } = body.data
      if (given.length > 0 && !canPlay) return 'invalid' as const
      const data = { canPlay, canDirect, canPreach, roleIds: canPlay ? rolesAfter(link?.roleIds ?? [], body.data) : [], removedAt: null }
      return tx.churchPerson.upsert({ where: { churchId_personId: { churchId, personId } }, update: data, create: { churchId, personId, ...data }, select: { canPlay: true, canDirect: true, canPreach: true, roleIds: true } })
    })
    if (result === 'missing') return c.json({ error: 'Not found' }, 404)
    if (result === 'invalid') return c.json({ error: 'Invalid request' }, 400)
    return c.json({ id: churchId, ...result })
  }))

  routes.delete('/api/platform/people/:personId/churches/:churchId', owned('platform_unlink_failed', async (c, db) => {
    const personId = c.req.param('personId')!, churchId = c.req.param('churchId')!
    const today = new Date(`${todayInZone(now())}T00:00:00Z`)
    const removed = await db.$transaction(async tx => {
      await lockChurch(tx, churchId)
      const link = await tx.churchPerson.updateMany({ where: { personId, churchId, removedAt: null }, data: { removedAt: new Date() } })
      if (link.count > 0) await leaveAhead(tx, churchId, personId, today)
      return link.count
    })
    return removed > 0 ? c.body(null, 204) : c.json({ error: 'Not found' }, 404)
  }))

  return routes
}
