import { useRef, type TouchEvent } from 'react'

/** Pasar de página con el dedo: hacia la izquierda avanza, hacia la derecha regresa. */
export function useSwipe(forward?: () => void, back?: () => void) {
  const from = useRef<{ x: number; y: number } | null>(null)
  return {
    onTouchStart: (event: TouchEvent) => { from.current = { x: event.touches[0]!.clientX, y: event.touches[0]!.clientY } },
    onTouchEnd: (event: TouchEvent) => {
      if (!from.current) return
      const x = event.changedTouches[0]!.clientX - from.current.x
      const y = event.changedTouches[0]!.clientY - from.current.y
      from.current = null
      // Solo un gesto claramente horizontal pasa la página: al leer se desliza hacia arriba.
      if (Math.abs(x) < 80 || Math.abs(x) < Math.abs(y) * 2) return
      if (x < 0) forward?.()
      else back?.()
    },
  }
}
