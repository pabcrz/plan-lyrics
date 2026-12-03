import { useEffect } from 'react'

type Ask = (go: () => void) => void
let current: Ask | null = null

/**
 * Mientras haya cambios sin guardar (`ask` no nulo), salir por la navegación principal pregunta con `ask`, y cerrar o
 * recargar la pestaña muestra el aviso del navegador. La app usa `BrowserRouter`, que no permite bloquear la navegación.
 */
export function useLeaveGuard(ask: Ask | null) {
  useEffect(() => {
    if (!ask) return
    current = ask
    const hold = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', hold)
    return () => {
      if (current === ask) current = null
      window.removeEventListener('beforeunload', hold)
    }
  }, [ask])
}

/** Hay cambios sin guardar en pantalla. */
export const guarding = () => current !== null

/** Sale con `go`, o pregunta antes si hay cambios sin guardar. */
export function leave(go: () => void) {
  if (current) current(go)
  else go()
}
