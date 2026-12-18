import type { Tx } from './participation-generation.js'

/**
 * Person ids that live as plain text (not foreign keys) in the habitual people, the rotations and the batch state:
 * `from` becomes `to`, or disappears when `to` is null.
 */
export async function rewriteIds(tx: Tx, from: string, to: string | null) {
  const swap = (ids: string[]) => [...new Set(ids.flatMap(id => (id !== from ? [id] : to ? [to] : [])))]
  const one = (id: string | null) => (id === from ? to : id)
  for (const plan of await tx.rolePlan.findMany({ where: { habitualIds: { has: from } }, select: { roleId: true, habitualIds: true } })) {
    await tx.rolePlan.update({ where: { roleId: plan.roleId }, data: { habitualIds: swap(plan.habitualIds) } })
  }
  for (const row of await tx.rotationSequence.findMany({ where: { OR: [{ memberIds: { has: from } }, { nextPersonId: from }] } })) {
    await tx.rotationSequence.update({ where: { roleId_weekday: { roleId: row.roleId, weekday: row.weekday } }, data: { memberIds: swap(row.memberIds), nextPersonId: one(row.nextPersonId) } })
  }
  for (const row of await tx.batchDirectors.findMany({ where: { OR: [{ directorIds: { has: from } }, { lastDirectorId: from }] } })) {
    await tx.batchDirectors.update({ where: { churchId: row.churchId }, data: { directorIds: swap(row.directorIds), lastDirectorId: one(row.lastDirectorId) } })
  }
}
