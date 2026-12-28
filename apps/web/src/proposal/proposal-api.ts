import { apiUrl } from '../api-url'

/** Un canto del servicio; sin `id` es un título escrito que aún no se envía. */
export type ListSong = { id?: string; title: string; author: string; pending?: boolean }
export type ProposalSong = { id: string; title: string; author: string; inChurch: boolean; status: 'AVAILABLE' | 'BLOCKED' | 'TOO_SOON'; lastUsed?: string; freeFrom?: string; availableFrom?: string }
/** Lo que ve quien dirige: el servicio, los cantos que tiene hoy su borrador (en orden, con la versión que se leyó) y los que se pueden elegir para esa fecha. */
export type ProposalView = {
  church: string; service: { title: string; date: string; slot: 'SINGLE' | 'MORNING' | 'AFTERNOON' }
  state: 'OPEN' | 'SENT' | 'CLOSED'; version: number; list: ListSong[]; songs: ProposalSong[]
}
/** Un canto que las reglas rechazaron al enviar; `UNKNOWN` es un canto que ya no está disponible; `title` llega si se envió escrito. */
export type Blocked = { songId: string; title?: string; reason: 'REPEAT' | 'TOO_SOON' | 'UNKNOWN'; date?: string }

const MONTHS = ['ene.', 'feb.', 'mar.', 'abr.', 'may.', 'jun.', 'jul.', 'ago.', 'sep.', 'oct.', 'nov.', 'dic.']
/** «30 de nov.» */
export const shortDate = (date: string) => `${Number(date.slice(8, 10))} de ${MONTHS[Number(date.slice(5, 7)) - 1]}`

export class ProposalError extends Error {
  constructor(readonly status: number, readonly blocked?: Blocked[], readonly code = '') { super(`Proposal ${status}`) }
}

const options = { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' } as const
const path = (token: string) => apiUrl(`/api/public/proposals/${encodeURIComponent(token)}`)

/** Sin sesión, sin cookies y sin caché: quien abre el enlace no tiene cuenta. */
export async function fetchProposal(token: string, signal?: AbortSignal): Promise<ProposalView> {
  const response = await fetch(path(token), { ...options, signal })
  if (!response.ok) throw new ProposalError(response.status)
  return (await response.json()) as ProposalView
}

/** Cambia el setlist del borrador; el servidor revisa las reglas de los cantos nuevos y rechaza el envío completo si alguna falla o si la lista cambió desde `version`. */
export async function sendProposal(token: string, version: number, list: ListSong[]): Promise<ProposalView> {
  const songs = list.map(({ id, title }) => (id ? { songId: id } : { title }))
  const response = await fetch(path(token), { ...options, method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version, songs }) })
  if (!response.ok) {
    const body = response.status === 409 || response.status === 429 ? ((await response.json().catch(() => ({}))) as { blocked?: Blocked[]; error?: string }) : {}
    throw new ProposalError(response.status, body.blocked, typeof body.error === 'string' ? body.error : '')
  }
  return (await response.json()) as ProposalView
}
