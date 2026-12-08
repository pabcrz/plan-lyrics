import { apiUrl } from '../api-url'

export type ProposalSong = { id: string; title: string; author: string; status: 'AVAILABLE' | 'BLOCKED' | 'TOO_SOON'; lastUsed?: string; availableFrom?: string }
/** Lo que ve el director: el servicio, su propuesta enviada (ids en orden) y cada canto visible con su estado para esa fecha. */
export type ProposalView = {
  church: string; service: { title: string; date: string; slot: 'SINGLE' | 'MORNING' | 'AFTERNOON' }
  state: 'OPEN' | 'SENT' | 'ACCEPTED'; sent: string[]; songs: ProposalSong[]
}
/** Un canto que las reglas rechazaron al enviar; `UNKNOWN` es un canto que ya no está disponible. */
export type Blocked = { songId: string; reason: 'REPEAT' | 'TOO_SOON' | 'UNKNOWN'; date?: string }

export class ProposalError extends Error {
  constructor(readonly status: number, readonly blocked?: Blocked[]) { super(`Proposal ${status}`) }
}

const options = { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' } as const
const path = (token: string) => apiUrl(`/api/public/proposals/${encodeURIComponent(token)}`)

/** Sin sesión, sin cookies y sin caché: quien abre el enlace no tiene cuenta. */
export async function fetchProposal(token: string, signal?: AbortSignal): Promise<ProposalView> {
  const response = await fetch(path(token), { ...options, signal })
  if (!response.ok) throw new ProposalError(response.status)
  return (await response.json()) as ProposalView
}

/** Reemplaza la propuesta; el servidor vuelve a revisar todas las reglas y rechaza el envío completo si alguna falla. */
export async function sendProposal(token: string, songIds: string[]): Promise<ProposalView> {
  const response = await fetch(path(token), { ...options, method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ songIds }) })
  if (!response.ok) {
    const body = response.status === 409 ? ((await response.json().catch(() => ({}))) as { blocked?: Blocked[] }) : {}
    throw new ProposalError(response.status, body.blocked)
  }
  return (await response.json()) as ProposalView
}
