import { useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useApiFetch } from '../calendar/api'
import type { NewLink, ShareLink, Version } from './share-model'
import { apiUrl } from '../api-url'

export function useShareLinks(enabled: boolean) {
  const api = useApiFetch()
  return useQuery({ queryKey: ['share-links'], queryFn: () => api<ShareLink[]>('/api/share-links'), enabled, retry: false })
}

/** Crear, revocar y reactivar; el servidor decide permisos, vigencia y reglas, y la lista se vuelve a leer siempre. */
export function useShareLinkActions() {
  const api = useApiFetch()
  const client = useQueryClient()
  const refresh = useCallback(() => client.invalidateQueries({ queryKey: ['share-links'] }), [client])
  const create = useCallback(async (link: NewLink) => {
    try {
      return await api<ShareLink>('/api/share-links', { method: 'POST', body: link })
    } finally { await refresh() }
  }, [api, refresh])
  const revoke = useCallback(async (id: string) => {
    try {
      return await api<ShareLink>(`/api/share-links/${encodeURIComponent(id)}/revoke`, { method: 'POST' })
    } finally { await refresh() }
  }, [api, refresh])
  const reactivate = useCallback(async (id: string) => {
    try {
      return await api<ShareLink>(`/api/share-links/${encodeURIComponent(id)}/reactivate`, { method: 'POST' })
    } finally { await refresh() }
  }, [api, refresh])
  return { create, revoke, reactivate }
}

/** Lo que muestra la vista pública: solo lo que la versión y los bloques del enlace incluyen. */
/** Una sección pública: su nombre ya compuesto (tipo y numeración), sin nada interno. */
export type PublicSection = { name: string; text: string; repeat: number }
/** `inMoment`: el canto pertenece al momento que lo precede; si no, el campo no viene. */
export type PublicSong = { kind: 'SONG'; title: string; author: string; key?: string | null; bpm?: number; lyrics?: PublicSection[]; inMoment?: boolean }
export type PublicMoment = { kind: 'MOMENT'; name: string | null }
export type PublicService = {
  date: string; slot: 'SINGLE' | 'MORNING' | 'AFTERNOON'; name?: string; time?: string | null; director?: string
  setlist?: Array<PublicSong | PublicMoment>
  // La vista de congregantes solo trae predicador y tema; la de predicación, también citas y (si el enlace las lleva) notas.
  preaching?: { topic?: string; passages?: string[]; preacher?: string; notes?: string } | null
}
export type PublicView = {
  version: Version; church: string; activeUntil: string
  blocks: { keys: boolean; notes: boolean; people: boolean }
  services: PublicService[]; closedDates: Array<{ date: string; reason: string | null }>
}

export class PublicLinkError extends Error {
  constructor(readonly status: number) { super(`Public link ${status}`) }
}

/** Sin sesión, sin cookies y sin caché: quien abre el enlace no tiene cuenta. */
export async function fetchPublicLink(token: string, signal?: AbortSignal): Promise<PublicView> {
  const response = await fetch(apiUrl(`/api/public/links/${encodeURIComponent(token)}`), { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal })
  if (!response.ok) throw new PublicLinkError(response.status)
  return (await response.json()) as PublicView
}

/** Sección de predicación de una fecha en el documento imprimible (con notas: solo lo pide quien edita). */
export type PreachingDocument = {
  church: string; from: string; to: string
  services: Array<{ date: string; slot: 'SINGLE' | 'MORNING' | 'AFTERNOON'; preacher: string | null; topic: string; passages: string[]; notes: string }>
  closedDates: Array<{ date: string; reason: string | null }>
}

export function usePreachingDocument(from: string, to: string, enabled: boolean) {
  const api = useApiFetch()
  return useQuery({
    queryKey: ['preaching-document', from, to],
    queryFn: () => api<PreachingDocument>(`/api/preaching-document?from=${from}&to=${to}`),
    enabled: enabled && /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to, retry: false,
  })
}

/** El enlace público con los cantos de la iglesia: su dirección (`null` = apagado) y qué ve la congregación de «Mi iglesia». */
export type SongPage = { address: string | null; songs: Array<{ id: string; title: string; author: string; visible: boolean; pending?: boolean }> }
/** Bajo `songs`: lo que cambia en la biblioteca también lo deja viejo. */
export const SONG_PAGE = ['songs', 'page']
export function useSongPage() {
  const api = useApiFetch()
  return useQuery({ queryKey: SONG_PAGE, queryFn: () => api<SongPage>('/api/song-page'), retry: false, refetchOnMount: 'always' })
}
export function useSaveSongPage() {
  const api = useApiFetch()
  const client = useQueryClient()
  return useCallback(async (address: string | null) => {
    await api('/api/song-page', { method: 'PUT', body: { address } })
    client.setQueryData<SongPage>(SONG_PAGE, (now) => now && { ...now, address })
  }, [api, client])
}
export function useShowSong() {
  const api = useApiFetch()
  return useCallback((songId: string, visible: boolean) => api(`/api/songs/${encodeURIComponent(songId)}/church`, { method: 'PUT', body: { visible } }), [api])
}
