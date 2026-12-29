import { z } from 'zod'
import type { PrismaClient } from './generated/prisma/client.ts'

/** Clave de comparación de nombres: sin mayúsculas, acentos ni espacios repetidos. */
export function nameKey(name: string) {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

/**
 * La persona de la plataforma que ya es la misma: el mismo correo, o el mismo nombre completo cuando los correos no los
 * distinguen (si los dos tienen correo y son distintos, son personas distintas).
 */
export function findSamePerson<T extends { id: string; name: string; email: string | null }>(people: readonly T[], candidate: { name: string; email?: string | null }, exceptId?: string) {
  const others = people.filter(person => person.id !== exceptId)
  const mail = candidate.email?.trim().toLowerCase()
  const byMail = mail ? others.find(person => person.email?.trim().toLowerCase() === mail) : undefined
  const key = nameKey(candidate.name)
  return byMail ?? others.find(person => nameKey(person.name) === key && !(mail && person.email))
}

/** La persona con la que chocaría editar el nombre o el correo de `current`; no compara nada si ninguno de los dos cambia. */
export function findSameAfterEdit<T extends { id: string; name: string; email: string | null }>(people: readonly T[], current: { id: string; name: string; email: string | null }, patch: { name?: string; email?: string | null }) {
  const lower = (value: string | null | undefined) => value?.trim().toLowerCase() ?? null
  const changed = (patch.name !== undefined && nameKey(patch.name) !== nameKey(current.name)) || (patch.email !== undefined && lower(patch.email) !== lower(current.email))
  return changed ? findSamePerson(people, { name: patch.name ?? current.name, email: patch.email === undefined ? current.email : patch.email }, current.id) : undefined
}

/** El nombre y el correo son únicos en toda la plataforma: las altas se serializan con este candado. */
export const lockPeople = (tx: Pick<PrismaClient, '$executeRaw'>) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('platform-people-names'))`

const name = z.string().transform(value => value.trim().replace(/\s+/g, ' ')).pipe(z.string().min(1).max(120))
// Vacío significa «sin teléfono»; el resto es un número mexicano de 10 dígitos guardado como +52XXXXXXXXXX.
const phone = z.string().trim().transform(value => value || null).pipe(z.string().regex(/^\+52\d{10}$/).nullable())

// Vacío significa «sin correo».
const email = z.string().trim().transform(value => value.toLowerCase() || null).pipe(z.email().max(254).nullable())

const roleIds = z.array(z.string().trim().min(1).max(64)).max(60).refine(ids => new Set(ids).size === ids.length)
// `add` and `remove` keep what someone else changed meanwhile; `roleIds` replaces the whole list (installed apps of earlier versions send it).
const roleChange = { roleIds: roleIds.optional(), add: roleIds.optional(), remove: roleIds.optional() }
const something = (body: object) => Object.values(body).some(value => value !== undefined)
export const personRolesBody = z.strictObject(roleChange).refine(something)
type RoleChange = z.infer<typeof personRolesBody>

/** Roles that must belong to the church: the ones being given, never the ones being taken away. */
export const rolesGiven = ({ roleIds = [], add = [] }: RoleChange) => [...new Set([...roleIds, ...add])]
export const rolesAfter = (current: readonly string[], { roleIds = [...current], add = [], remove = [] }: RoleChange) =>
  [...new Set([...roleIds, ...add])].filter(id => !remove.includes(id))

// La iglesia nunca forma parte del cuerpo: siempre es la iglesia activa de quien llama.
// `canDirect` and `canPreach` say which jobs the pickers offer this person for; both are off unless asked for.
const roles = { canDirect: z.boolean().optional(), canPreach: z.boolean().optional(), canPlay: z.boolean().optional() }
// `reuse`: la persona ya existe en otra iglesia y se quiere agregar a esta en vez de crear otra.
export const newPersonBody = z.strictObject({ name, phone: phone.optional(), email: email.optional(), ...roles, reuse: z.boolean().optional() })
// Información personal general y los dos roles de esta iglesia; roles musicales, turnos y cuentas no se editan por aquí.
export const personPatch = z.strictObject({ name: name.optional(), phone: phone.nullable().optional(), email: email.nullable().optional(), ...roles, availableDays: z.array(z.number().int().min(0).max(6)).max(7).refine(days => new Set(days).size === days.length).optional() })
  .refine(body => Object.values(body).some(value => value !== undefined))
export const peopleRoleQuery = z.enum(['direct', 'preach', 'play'])

// Superadministrador: datos generales de una persona (sin iglesia) y su enlace con una iglesia.
export const platformPersonBody = z.strictObject({ name, phone: phone.optional(), email: email.optional() })
export const platformPersonPatch = z.strictObject({ name: name.optional(), phone: phone.nullable().optional(), email: email.nullable().optional() }).refine(body => Object.values(body).some(value => value !== undefined))
// Los roles musicales solo existen para quien está en el grupo de alabanza.
// Lo que no viene se queda como está.
export const platformLinkBody = z.strictObject({ ...roles, ...roleChange }).refine(something)
