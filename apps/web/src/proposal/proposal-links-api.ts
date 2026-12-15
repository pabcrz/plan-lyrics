import { useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useApiFetch } from '../calendar/api'
import { refreshSongs } from '../songs/songs-api'
import { key as setlistKey, type Setlist } from '../setlist/setlist-api'

/** Un enlace de propuesta como lo ve quien edita: la dirección solo mientras funciona, y lo que envió el director. */
export type ProposalLink = {
  id: string; serviceId: string; date: string; status: 'ACTIVE' | 'EXPIRED' | 'REVOKED'; path: string | null
  proposal: null | { state: 'SENT' | 'ACCEPTED'; sentAt: string; songs: Array<{ id: string; title: string; author: string }>; missing: number }
}

const linksKey = (serviceId: string) => ['proposal-links', serviceId]

export function useProposalLinks(serviceId: string) {
  const api = useApiFetch()
  return useQuery({ queryKey: linksKey(serviceId), queryFn: () => api<ProposalLink[]>(`/api/proposal-links?serviceId=${encodeURIComponent(serviceId)}`), retry: false })
}

/** Crear, revocar y aceptar; el servidor decide permisos y reglas, y la lista siempre se vuelve a leer. */
export function useProposalActions(serviceId: string) {
  const api = useApiFetch()
  const client = useQueryClient()
  const refresh = useCallback(() => client.invalidateQueries({ queryKey: linksKey(serviceId) }), [client, serviceId])
  const create = useCallback(async () => {
    try { return await api<ProposalLink>('/api/proposal-links', { method: 'POST', body: { serviceId } }) } finally { await refresh() }
  }, [api, refresh, serviceId])
  const revoke = useCallback(async (id: string) => {
    try { return await api<ProposalLink>(`/api/proposal-links/${encodeURIComponent(id)}/revoke`, { method: 'POST' }) } finally { await refresh() }
  }, [api, refresh])
  const accept = useCallback(async (id: string, songIds: string[], sentAt: string) => {
    try {
      const setlist = await api<Setlist>(`/api/proposal-links/${encodeURIComponent(id)}/accept`, { method: 'POST', body: { songIds, sentAt } })
      client.setQueryData(setlistKey(serviceId), setlist)
      // Aceptar agrega los cantos a Mi iglesia en el servidor.
      void refreshSongs(client)
      return setlist
    } finally { await refresh() }
  }, [api, client, refresh, serviceId])
  return { create, revoke, accept }
}
