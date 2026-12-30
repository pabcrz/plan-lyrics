import { useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useApiFetch } from './api'
import type { Service } from './model'
import type { Who } from './participations-api'

/** Sección de predicación de un servicio; `notes` solo llega a quien puede leerlas (`canSeeNotes`). */
export type Preaching = { serviceId: string; preacher: Who | null; topic: string; passages: string[]; canSeeNotes: boolean; notes?: string }
/** Solo viaja lo que cambió, para no devolver con su valor anterior lo que otra persona guardó mientras tanto. */
export type PreachingBody = Partial<{ preacherId: string | null; topic: string; passages: string[]; notes: string }>
export type PreachingTurn = { serviceId: string; date: string; slot: string; title: string; person: Who }

export function usePreaching(serviceId: string, enabled: boolean) {
  const api = useApiFetch()
  return useQuery({ queryKey: ['preaching', serviceId], queryFn: () => api<Preaching>(`/api/services/${encodeURIComponent(serviceId)}/preaching`), enabled, retry: false })
}

/** Un servicio del mes con lo que se sabe de su predicación (`null`: aún no hay sección). */
export type PreachingPlanItem = {
  service: Pick<Service, 'id' | 'title' | 'date' | 'slot' | 'time' | 'status'>
  preaching: Omit<Preaching, 'serviceId'> | null
}

/** Plan del mes: la predicación completa de cada servicio; las notas solo llegan a quien puede leerlas. */
export function usePreachingPlan(month: string, enabled: boolean) {
  const api = useApiFetch()
  return useQuery({ queryKey: ['preaching', 'plan', month], queryFn: () => api<PreachingPlanItem[]>(`/api/preaching?month=${month}`), enabled, retry: false })
}

/** Próximas fechas con predicador, para elegir con cuál intercambiar. */
export function usePreachingTurns(enabled: boolean) {
  const api = useApiFetch()
  return useQuery({ queryKey: ['preaching-turns'], queryFn: () => api<PreachingTurn[]>('/api/preaching-turns'), enabled, retry: false })
}

/** Guardar la sección e intercambiar predicadores; éxito o rechazo, lo visible vuelve a pedirse al servidor. */
export function usePreachingActions() {
  const api = useApiFetch()
  const client = useQueryClient()
  const run = useCallback(async <T,>(request: () => Promise<T>) => {
    try {
      return await request()
    } finally {
      // Las listas de servicios y la agenda llevan el tema y quién predica (inicio y encabezado del servicio).
      await Promise.all(['preaching', 'preaching-turns', 'services', 'agenda'].map((key) => client.invalidateQueries({ queryKey: [key] })))
    }
  }, [client])
  return {
    save: useCallback((serviceId: string, body: PreachingBody) => run(() => api<Preaching>(`/api/services/${encodeURIComponent(serviceId)}/preaching`, { method: 'PUT', body })), [api, run]),
    swap: useCallback((first: string, second: string) => run(() => api<{ swapped: string[] }>('/api/preaching/swap', { method: 'POST', body: { first, second } })), [api, run]),
  }
}
