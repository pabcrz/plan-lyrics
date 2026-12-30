import type { PrismaClient } from './generated/prisma/client.ts'
import { generateAssignments, SHARED_WEEKDAY, teamPlan, type RolePlan } from './participation-rules.js'

export type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0]
export const slotOrder = { SINGLE: 0, MORNING: 1, AFTERNOON: 2 } as const
export const lockChurch = (tx: Tx, churchId: string) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Church" WHERE id = ${churchId} FOR UPDATE`

export const roleSelect = { id: true, name: true, onePerService: true, plan: { select: { takeTurns: true, sequences: { where: { weekday: SHARED_WEEKDAY }, select: { nextPersonId: true } } } } } as const
type Role = { id: string; name: string; onePerService: boolean; plan: { takeTurns: boolean; sequences: { nextPersonId: string | null }[] } | null }

/** Who is in the church and which roles each one holds, by name: that is the order of the turns. */
export const teamLinks = (db: Tx | PrismaClient, churchId: string) =>
  db.churchPerson.findMany({ where: { churchId, removedAt: null }, orderBy: [{ person: { name: 'asc' } }, { personId: 'asc' }], select: { personId: true, roleIds: true, availableDays: true } })

export const planOf = (role: Role, links: readonly { personId: string; roleIds: string[]; availableDays: number[] }[]): RolePlan => teamPlan(
  role.id, role.name, links.filter(link => link.roleIds.includes(role.id)).map(link => link.personId),
  role.onePerService || (role.plan?.takeTurns ?? false), role.plan?.sequences[0]?.nextPersonId ?? null,
  Object.fromEntries(links.filter(link => link.availableDays.length > 0).map(link => [link.personId, link.availableDays])),
)

async function loadPlans(tx: Tx, churchId: string): Promise<RolePlan[]> {
  const roles = await tx.musicalRole.findMany({ where: { churchId }, orderBy: { name: 'asc' }, select: roleSelect })
  const links = await teamLinks(tx, churchId)
  return roles.map(role => planOf(role, links))
}

/** Services of today onward where the person still holds a role: what removing them from the church affects. */
export const aheadOf = (churchId: string, personId: string, today: Date) => ({ churchId, personId, service: { date: { gte: today } } })

/** Ids of the services from today on where the person holds a role, directs or preaches. */
export async function servicesAhead(db: Tx | PrismaClient, churchId: string, personId: string, today: Date) {
  const ahead = { date: { gte: today } }
  const [roles, directed, preached] = await Promise.all([
    db.assignment.findMany({ where: aheadOf(churchId, personId, today), select: { serviceId: true } }),
    db.service.findMany({ where: { churchId, directorId: personId, ...ahead }, select: { id: true } }),
    db.servicePreaching.findMany({ where: { churchId, preacherId: personId, service: ahead }, select: { serviceId: true } }),
  ])
  return new Set([...roles.map(row => row.serviceId), ...directed.map(row => row.id), ...preached.map(row => row.serviceId)])
}

/**
 * Past services keep the person's name as a record. In the ones ahead their roles keep a pending marker instead of them,
 * and they stop directing or preaching (both fields may be empty).
 */
export async function leaveAhead(tx: Tx, churchId: string, personId: string, today: Date) {
  await tx.assignment.updateMany({ where: aheadOf(churchId, personId, today), data: { personId: null, pending: 'PERSON_REMOVED', proposedPersonId: null } })
  await tx.service.updateMany({ where: { churchId, directorId: personId, date: { gte: today } }, data: { directorId: null } })
  await tx.servicePreaching.updateMany({ where: { churchId, preacherId: personId, service: { date: { gte: today } } }, data: { preacherId: null } })
}

export const activePeople = async (tx: Tx | PrismaClient, churchId: string) =>
  new Set((await tx.churchPerson.findMany({ where: { churchId, removedAt: null }, select: { personId: true } })).map(link => link.personId))

/**
 * Loads the team of every role and creates the assignments of the given new services,
 * in date order, continuing each rotation where the last services left it. Runs inside the creation transaction
 * of the individual service and of the monthly batch, under the same church lock.
 */
export async function generateForServices(tx: Tx, churchId: string, services: readonly { id: string; date: string; slot: string; directorId: string }[]) {
  // One at a time: a transaction has a single connection, and pg 9 refuses overlapping queries on it.
  const plans = await loadPlans(tx, churchId)
  const restrictions = await tx.roleRestriction.findMany({ where: { churchId }, select: { first: true, second: true } })
  const active = await activePeople(tx, churchId)
  if (plans.length === 0 || services.length === 0) return
  const ordered = [...services].sort((a, b) => a.date.localeCompare(b.date) || slotOrder[a.slot as keyof typeof slotOrder] - slotOrder[b.slot as keyof typeof slotOrder])
  const before = new Map(plans.flatMap(plan => plan.sequences.map(sequence => [`${plan.roleId}:${sequence.weekday}`, sequence.nextPersonId] as const)))
  const generated = generateAssignments(ordered, plans, restrictions, active)
  await tx.assignment.createMany({
    data: ordered.flatMap((service, index) => generated[index].map(item => ({
      churchId, serviceId: service.id, roleId: item.roleId, roleName: item.roleName, personId: item.personId, source: item.source,
      pending: item.pending, proposedPersonId: item.proposedPersonId,
    }))),
  })
  for (const plan of plans.filter(plan => plan.rotationOn)) {
    const [{ weekday, memberIds, nextPersonId }] = plan.sequences
    if (before.get(`${plan.roleId}:${weekday}`) === nextPersonId) continue
    // A one-per-service role takes turns without anyone having saved its plan, and the sequence hangs from the plan.
    await tx.rolePlan.upsert({ where: { roleId: plan.roleId }, update: {}, create: { roleId: plan.roleId, churchId } })
    await tx.rotationSequence.upsert({ where: { roleId_weekday: { roleId: plan.roleId, weekday } }, update: { memberIds, nextPersonId }, create: { roleId: plan.roleId, weekday, memberIds, nextPersonId } })
  }
}

