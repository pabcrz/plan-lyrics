import { z } from 'zod'
import { combinationAllowed, DIRECTOR_KEY, type Restriction } from './role-rules.js'
import { weekdayOf } from './service-rules.js'

/** Clave de la única secuencia de la modalidad «entre todos los servicios». */
export const SHARED_WEEKDAY = -1

const personId = z.string().trim().min(1).max(64)

// La iglesia nunca forma parte del cuerpo: siempre es la iglesia activa de quien llama.
export const participationBody = z.strictObject({ takeTurns: z.boolean(), onePerService: z.boolean().optional() })

export type Sequence = { weekday: number; memberIds: string[]; nextPersonId: string | null }
export type RolePlan = {
  roleId: string; roleName: string; habitualIds: string[]
  rotationOn: boolean; mode: 'BY_DAY' | 'SHARED'; startsOn: string | null; sequences: Sequence[]
  /** Weekdays (0 = Sunday) each person can go; nobody listed, or an empty list, can go any day. */
  availability?: Readonly<Record<string, readonly number[]>>
}
export type Generated = {
  roleId: string; roleName: string; personId: string | null; source: 'HABITUAL' | 'ROTATION'
  pending: 'COMBINATION' | null; proposedPersonId: string | null
}

export const canGo = (plan: RolePlan, id: string, date: string) => {
  const days = plan.availability?.[id]
  return !days || days.length === 0 || days.includes(weekdayOf(date))
}

/**
 * Who takes the next turn of the role on `date`, advancing that sequence's cursor. Nobody takes it before the
 * reference date or when the sequence has no active person. Removed people are skipped by never being a member here.
 * Whoever cannot go that weekday is passed over, and the cursor moves on from the person who took the turn.
 */
export function takeTurn(plan: RolePlan, date: string, active: ReadonlySet<string>): string | null {
  if (!plan.rotationOn || !plan.startsOn || date < plan.startsOn) return null
  const key = plan.mode === 'SHARED' ? SHARED_WEEKDAY : weekdayOf(date)
  const sequence = plan.sequences.find(candidate => candidate.weekday === key)
  const members = sequence?.memberIds.filter(id => active.has(id)) ?? []
  if (!sequence || members.length === 0) return null
  const start = Math.max(0, members.indexOf(sequence.nextPersonId ?? ''))
  const offset = members.findIndex((_, step) => canGo(plan, members[(start + step) % members.length], date))
  if (offset < 0) return null
  const at = (start + offset) % members.length
  sequence.nextPersonId = members[(at + 1) % members.length]
  return members[at]
}

type Proposal = { roleId: string; roleName: string; personId: string; source: 'HABITUAL' | 'ROTATION' }

/**
 * Generates the assignments of the given services, in order, from each role's habitual people and its rotation.
 * A proposal that forms a combination the church forbids with another proposal of the same person, or with the
 * director's own role, is not assigned to anybody: it stays pending and nobody wins by priority.
 * The plans' cursors advance in place, so the next call continues the sequences.
 */
export function generateAssignments(
  services: readonly { date: string; directorId: string }[],
  plans: readonly RolePlan[], restrictions: readonly Restriction[], active: ReadonlySet<string>,
): Generated[][] {
  return services.map(service => {
    const proposals: Proposal[] = []
    for (const plan of plans) {
      const turn = takeTurn(plan, service.date, active)
      const people = [...plan.habitualIds.filter(id => active.has(id) && canGo(plan, id, service.date)).map(id => [id, 'HABITUAL'] as const), ...(turn ? [[turn, 'ROTATION'] as const] : [])]
      for (const [id, source] of people) {
        if (!proposals.some(other => other.roleId === plan.roleId && other.personId === id)) proposals.push({ roleId: plan.roleId, roleName: plan.roleName, personId: id, source })
      }
    }
    const rolesOf = (id: string) => [...proposals.filter(p => p.personId === id).map(p => p.roleId), ...(id === service.directorId ? [DIRECTOR_KEY] : [])]
    return proposals.map(proposal => {
      const others = rolesOf(proposal.personId).filter(role => role !== proposal.roleId)
      const collides = others.some(role => !combinationAllowed(restrictions, [proposal.roleId, role]))
      return {
        roleId: proposal.roleId, roleName: proposal.roleName, source: proposal.source,
        personId: collides ? null : proposal.personId, pending: collides ? 'COMBINATION' as const : null, proposedPersonId: collides ? proposal.personId : null,
      }
    })
  })
}

/** Turnos que recibirían los próximos servicios sin tocar los cursores guardados. */
export function previewTurns(plan: RolePlan, dates: readonly string[], active: ReadonlySet<string>) {
  const copy: RolePlan = { ...plan, sequences: plan.sequences.map(sequence => ({ ...sequence })) }
  return dates.map(date => ({ date, personId: takeTurn(copy, date, active) }))
}

/**
 * The plan of a role, built from its team: everybody goes to every service, or one person per service in turn
 * following the team's order.
 */
export function teamPlan(roleId: string, roleName: string, team: string[], takeTurns: boolean, nextPersonId: string | null, availability: RolePlan['availability'] = {}): RolePlan {
  return {
    roleId, roleName, habitualIds: takeTurns ? [] : team, rotationOn: takeTurns, mode: 'SHARED', startsOn: '0001-01-01',
    sequences: [{ weekday: SHARED_WEEKDAY, memberIds: team, nextPersonId }], availability,
  }
}

/** ¿Puede esta persona tener este rol además de los que ya tiene en el servicio (y de dirigirlo)? */
export function personFits(restrictions: readonly Restriction[], held: readonly string[], roleId: string, isDirector: boolean) {
  return combinationAllowed(restrictions, [...held, roleId, ...(isDirector ? [DIRECTOR_KEY] : [])])
}

export const assignmentBody = z.strictObject({ personId })
export const newAssignmentBody = z.strictObject({ roleId: z.string().trim().min(1).max(64), personId })
export const swapBody = z.strictObject({ first: z.string().trim().min(1).max(64), second: z.string().trim().min(1).max(64) })
