import { useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useApiFetch } from '../calendar/api'
import type { OrderEntry, Section } from '../lyrics/lyrics-model'

/** Un canto nuevo, la versión que una iglesia hizo al editar uno de General, o un arreglo aparte. */
export type ProposalKind = 'new' | 'version' | 'arrangement'
export type SongProposal = { id: string; kind: ProposalKind; title: string; author: string; church: string; sentAt: string }
/** `differs`: en qué cambia la sección respecto al canto de General con el que se compara. */
export type ReviewedSection = Section & { differs?: 'new' | 'text' | 'chords' }
export type ReviewedSong = { title: string; author: string; bpm: number | null; links: string[]; published: boolean; key: string | null; sections: ReviewedSection[]; order?: OrderEntry[] }
/** `seen` identifica lo que se está viendo: si algo cambia antes de aceptar, el servidor lo rechaza. */
export type SongReview = { kind: ProposalKind; church: string; sentAt: string; seen: string; originalChanged: boolean; song: ReviewedSong; original: ReviewedSong | null }
export type Decision = { decision: 'reject' } | { decision: 'replace'; seen: string } | { decision: 'add'; seen: string; title: string }

const base = '/api/platform/song-proposals'

export function useSongProposals(enabled: boolean) {
  const api = useApiFetch()
  return useQuery({ queryKey: ['platform', 'song-proposals'], queryFn: () => api<SongProposal[]>(base), enabled, retry: false })
}

export function useSongReview(id: string, enabled: boolean) {
  const api = useApiFetch()
  return useQuery({ queryKey: ['platform', 'song-proposals', id], queryFn: () => api<SongReview>(`${base}/${encodeURIComponent(id)}`), enabled, retry: false, gcTime: 0 })
}

export function useDecideProposal(id: string) {
  const api = useApiFetch()
  const client = useQueryClient()
  return useCallback(async (decision: Decision) => {
    await api<{ ok: true }>(`${base}/${encodeURIComponent(id)}/decision`, { method: 'POST', body: decision })
    // Aceptar cambia cantos, letras y setlists: todo lo guardado en caché queda viejo, menos la propuesta que ya se resolvió.
    void client.invalidateQueries({ predicate: ({ queryKey }) => queryKey[2] !== id })
  }, [api, client, id])
}
