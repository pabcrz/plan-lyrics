import { useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useApiFetch } from './api'

export type Who = { id: string; name: string }
/** El equipo de un rol, cómo entra a cada servicio y la vista previa de los próximos. */
export type RoleParticipation = {
  roleId: string; name: string; takeTurns: boolean; onePerService: boolean; team: Who[]
  preview: { date: string; slot: string; people: Who[] }[]
}

export type Pending = 'COMBINATION' | 'ROLE_REMOVED' | 'PERSON_REMOVED'
export type Assignment = { id: string; roleId: string | null; roleName: string; source: 'HABITUAL' | 'ROTATION' | 'MANUAL'; pending: Pending | null; person: Who | null; proposed: Who | null }
export type ServiceAssignments = { service: { id: string; title: string; date: string; slot: string; director: Who | null }; assignments: Assignment[] }
export type Turn = { id: string; serviceId: string; date: string; slot: string; person: Who }

export function useParticipations() {
  const api = useApiFetch()
  return useQuery({ queryKey: ['participations'], queryFn: () => api<RoleParticipation[]>('/api/role-participations'), retry: false })
}

/** Guarda cómo entra el equipo del rol (completo, por turnos o una sola persona); la respuesta del servidor reemplaza al rol en caché. */
export function useSaveParticipation() {
  const api = useApiFetch()
  const client = useQueryClient()
  return useCallback(async (roleId: string, takeTurns: boolean, onePerService?: boolean) => {
    const saved = await api<RoleParticipation>(`/api/role-participations/${encodeURIComponent(roleId)}`, { method: 'PUT', body: { takeTurns, onePerService } })
    client.setQueryData<RoleParticipation[]>(['participations'], (list) => list?.map((role) => (role.roleId === roleId ? saved : role)))
    return saved
  }, [api, client])
}

export function useAssignments(serviceId: string) {
  const api = useApiFetch()
  return useQuery({ queryKey: ['assignments', serviceId], queryFn: () => api<ServiceAssignments>(`/api/services/${encodeURIComponent(serviceId)}/assignments`), retry: false })
}

/** Turnos próximos de un rol con persona, para elegir con quién intercambiar. */
export function useRoleTurns(roleId: string | null) {
  const api = useApiFetch()
  return useQuery({ queryKey: ['role-turns', roleId], queryFn: () => api<Turn[]>(`/api/role-turns?roleId=${encodeURIComponent(roleId ?? '')}`), enabled: roleId !== null, retry: false })
}

/** Cambios en un servicio: reemplazar, agregar, quitar e intercambiar. El servidor decide permisos y combinaciones. */
export function useAssignmentActions() {
  const api = useApiFetch()
  const client = useQueryClient()
  const run = useCallback(async <T,>(request: () => Promise<T>) => {
    try {
      return await request()
    } finally {
      // Éxito o rechazo: lo visible debe reflejar al servidor.
      await Promise.all([client.invalidateQueries({ queryKey: ['assignments'] }), client.invalidateQueries({ queryKey: ['role-turns'] })])
    }
  }, [client])
  return {
    replace: useCallback((id: string, personId: string) => run(() => api<Assignment>(`/api/assignments/${encodeURIComponent(id)}`, { method: 'PUT', body: { personId } })), [api, run]),
    add: useCallback((serviceId: string, roleId: string, personId: string) => run(() => api<Assignment>(`/api/services/${encodeURIComponent(serviceId)}/assignments`, { method: 'POST', body: { roleId, personId } })), [api, run]),
    remove: useCallback((id: string) => run(() => api<void>(`/api/assignments/${encodeURIComponent(id)}`, { method: 'DELETE' })), [api, run]),
    swap: useCallback((first: string, second: string) => run(() => api<{ swapped: string[] }>('/api/assignments/swap', { method: 'POST', body: { first, second } })), [api, run]),
  }
}
