import type { PrismaClient } from './generated/prisma/client.ts'
import type { Tx } from './participation-generation.js'
import { findSamePerson, lockPeople } from './people-rules.js'

type Row = { id: string; name: string; email: string | null; phone: string | null; userId: string | null; createdAt: Date }
type Named = { id: string; name: string; email: string | null }
export type MergeReport = {
  merged: Array<{ keep: Named; removed: Named[] }>
  /** `two-accounts`: more than one has a login; `ambiguous`: two of them have different e-mails, so a pair is not provably the same person. */
  skipped: Array<{ people: Named[]; reason: 'two-accounts' | 'ambiguous' }>
}

/** Thrown at the end of a dry run to undo everything it wrote. */
class DryRun extends Error {}

const related = (a: Row, b: Row) => findSamePerson([b], a) !== undefined

/** Groups of two or more people that the alta rule would have refused to create, found by chaining «same person» pairs. */
export function duplicateGroups(people: readonly Row[]): Row[][] {
  const parent = people.map((_, index) => index)
  const root = (index: number): number => (parent[index] === index ? index : (parent[index] = root(parent[index]!)))
  people.forEach((a, i) => people.forEach((b, j) => { if (i < j && related(a, b)) parent[root(j)] = root(i) }))
  const groups = new Map<number, Row[]>()
  people.forEach((person, index) => groups.set(root(index), [...(groups.get(root(index)) ?? []), person]))
  return [...groups.values()].filter(group => group.length > 1)
}

const swap = (ids: string[], from: string, to: string) => [...new Set(ids.map(id => (id === from ? to : id)))]

/** Moves everything the loser has into the keeper and deletes the loser. All of it runs inside the caller's transaction. */
async function absorb(tx: Tx, keeper: Row, loser: Row) {
  for (const link of await tx.churchPerson.findMany({ where: { personId: loser.id } })) {
    const at = { churchId: link.churchId }
    const kept = await tx.churchPerson.findUnique({ where: { churchId_personId: { ...at, personId: keeper.id } } })
    if (!kept) {
      // The keeper was never in this church: the link itself changes owner and the foreign keys follow (ON UPDATE CASCADE).
      await tx.churchPerson.update({ where: { churchId_personId: { ...at, personId: loser.id } }, data: { personId: keeper.id } })
      continue
    }
    await tx.service.updateMany({ where: { ...at, directorId: loser.id }, data: { directorId: keeper.id } })
    await tx.servicePreaching.updateMany({ where: { ...at, preacherId: loser.id }, data: { preacherId: keeper.id } })
    await tx.assignment.updateMany({ where: { ...at, proposedPersonId: loser.id }, data: { proposedPersonId: keeper.id } })
    // A role of a service held by both is the same assignment twice: the keeper's stays.
    const held = new Set((await tx.assignment.findMany({ where: { ...at, personId: keeper.id }, select: { serviceId: true, roleId: true } })).map(row => `${row.serviceId}:${row.roleId}`))
    for (const row of await tx.assignment.findMany({ where: { ...at, personId: loser.id }, select: { id: true, serviceId: true, roleId: true } })) {
      if (row.roleId && held.has(`${row.serviceId}:${row.roleId}`)) await tx.assignment.delete({ where: { id: row.id } })
      else await tx.assignment.update({ where: { id: row.id }, data: { personId: keeper.id } })
    }
    // Empty availability means «any day», so it wins over a list.
    const anyDay = kept.availableDays.length === 0 || link.availableDays.length === 0
    await tx.churchPerson.update({
      where: { churchId_personId: { ...at, personId: keeper.id } },
      data: {
        canDirect: kept.canDirect || link.canDirect, canPreach: kept.canPreach || link.canPreach, canPlay: kept.canPlay || link.canPlay,
        roleIds: [...new Set([...kept.roleIds, ...link.roleIds])],
        availableDays: anyDay ? [] : [...new Set([...kept.availableDays, ...link.availableDays])].sort((a, b) => a - b),
        removedAt: kept.removedAt && link.removedAt ? kept.removedAt : null,
      },
    })
    await tx.churchPerson.delete({ where: { churchId_personId: { ...at, personId: loser.id } } })
  }
  // Ids kept as plain text (not foreign keys) in the rotation and batch state.
  for (const plan of await tx.rolePlan.findMany({ where: { habitualIds: { has: loser.id } }, select: { roleId: true, habitualIds: true } })) {
    await tx.rolePlan.update({ where: { roleId: plan.roleId }, data: { habitualIds: swap(plan.habitualIds, loser.id, keeper.id) } })
  }
  for (const row of await tx.rotationSequence.findMany({ where: { OR: [{ memberIds: { has: loser.id } }, { nextPersonId: loser.id }] } })) {
    await tx.rotationSequence.update({ where: { roleId_weekday: { roleId: row.roleId, weekday: row.weekday } }, data: { memberIds: swap(row.memberIds, loser.id, keeper.id), nextPersonId: row.nextPersonId === loser.id ? keeper.id : row.nextPersonId } })
  }
  for (const row of await tx.batchDirectors.findMany({ where: { OR: [{ directorIds: { has: loser.id } }, { lastDirectorId: loser.id }] } })) {
    await tx.batchDirectors.update({ where: { churchId: row.churchId }, data: { directorIds: swap(row.directorIds, loser.id, keeper.id), lastDirectorId: row.lastDirectorId === loser.id ? keeper.id : row.lastDirectorId } })
  }
  await tx.person.delete({ where: { id: loser.id } })
}

/**
 * Merges the people that were created twice (same e-mail, or same name with no e-mail to tell them apart) into one: the one
 * with a login, else the oldest. Groups that cannot be merged safely are reported and left alone. Dry run by default.
 */
export async function mergePeople(db: PrismaClient, apply: boolean): Promise<MergeReport> {
  const report: MergeReport = { merged: [], skipped: [] }
  const named = ({ id, name, email }: Row): Named => ({ id, name, email })
  try {
    await db.$transaction(async tx => {
      await lockPeople(tx)
      const people = await tx.person.findMany({ select: { id: true, name: true, email: true, phone: true, userId: true, createdAt: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })
      for (const group of duplicateGroups(people)) {
        if (group.filter(person => person.userId).length > 1) { report.skipped.push({ people: group.map(named), reason: 'two-accounts' }); continue }
        if (group.some((a, i) => group.some((b, j) => i < j && !related(a, b)))) { report.skipped.push({ people: group.map(named), reason: 'ambiguous' }); continue }
        const keeper = group.find(person => person.userId) ?? group[0]!
        const losers = group.filter(person => person !== keeper)
        for (const loser of losers) await absorb(tx, keeper, loser)
        // Whatever the keeper lacked of the general data comes from the others.
        const phone = keeper.phone ?? losers.find(person => person.phone)?.phone ?? null
        const email = keeper.email ?? losers.find(person => person.email)?.email ?? null
        if (phone !== keeper.phone || email !== keeper.email) await tx.person.update({ where: { id: keeper.id }, data: { phone, email } })
        report.merged.push({ keep: named(keeper), removed: losers.map(named) })
      }
      if (!apply) throw new DryRun()
    }, { timeout: 120_000 })
  } catch (error) {
    if (!(error instanceof DryRun)) throw error
  }
  return report
}
