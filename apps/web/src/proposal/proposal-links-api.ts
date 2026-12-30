import { useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useApiFetch } from '../calendar/api'

/** Un enlace de quien dirige como lo ve quien edita: la dirección solo mientras funciona, cuándo envió su lista y si falta verla. */
export type ProposalLink = {
  id: string; serviceId: string; date: string; status: 'ACTIVE' | 'EXPIRED' | 'REVOKED'; path: string | null
  sentAt: string | null; unseen: boolean
}

const linksKey = (serviceId: string) => ['proposal-links', serviceId]

export function useProposalLinks(serviceId: string) {
  const api = useApiFetch()
  return useQuery({ queryKey: linksKey(serviceId), queryFn: () => api<ProposalLink[]>(`/api/proposal-links?serviceId=${encodeURIComponent(serviceId)}`), retry: false })
}

/** Crear, revocar y marcar como vista; el servidor decide permisos, y la lista siempre se vuelve a leer. */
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
  /** La lista ya se vio: el aviso se quita aquí y en Inicio. */
  const seen = useCallback(async (sentAt: string) => {
    try { await api<void>('/api/proposal-links/seen', { method: 'POST', body: { serviceId, sentAt } }) } finally {
      await Promise.all([refresh(), client.invalidateQueries({ queryKey: ['services'] }), client.invalidateQueries({ queryKey: ['agenda'] })])
    }
  }, [api, client, refresh, serviceId])
  return { create, revoke, seen }
}
