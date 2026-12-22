import { useState } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'

/**
 * Para formularios, que copian los datos una sola vez: con `active`, lo que ya estaba en caché al abrir la pantalla no se
 * entrega (guardaría datos viejos). La consulta debe usar `refetchOnMount: 'always'`.
 */
export function useSinceOpened<T>(query: UseQueryResult<T>, active = true) {
  // Contra lo que había al abrir y no contra el reloj: una copia del mismo milisegundo no pasa por fresca.
  const [atOpen] = useState(query.dataUpdatedAt)
  if (!active || query.dataUpdatedAt > atOpen) return query
  return { ...query, data: undefined, isPending: !query.isError }
}

/** Sin conexión la consulta queda en pausa: hay que decirlo, no dejar «Cargando…» para siempre. */
export const waitingText = (paused: boolean, loading = 'Cargando…') => (paused ? 'Sin conexión. Conéctate para editar.' : loading)
