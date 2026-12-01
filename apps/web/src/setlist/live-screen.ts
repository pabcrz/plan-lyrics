import { useEffect, useRef, type RefObject } from 'react'

/** La pantalla no se apaga mientras se toca, si el dispositivo lo permite. */
export function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | undefined
    let gone = false
    const hold = () => {
      if (document.visibilityState !== 'visible') return
      void navigator.wakeLock?.request('screen').then((next) => { if (gone) void next.release(); else lock = next }).catch(() => undefined)
    }
    hold()
    document.addEventListener('visibilitychange', hold)
    return () => { gone = true; document.removeEventListener('visibilitychange', hold); void lock?.release().catch(() => undefined) }
  }, [])
}

const BELOW_TOP = 96

/**
 * Recuerda en qué canto iba la persona (cada `[data-entry]` de la lista) y vuelve a él al regresar.
 * `ready` indica que lo que cambia la altura de la página ya llegó.
 */
export function useKeptPosition(serviceId: string, list: RefObject<HTMLElement | null>, ready: boolean) {
  const restored = useRef(false)
  useEffect(() => {
    if (!ready) return
    const key = `plan-lyrics.live-at.${serviceId}`
    const entries = () => Array.from(list.current?.querySelectorAll<HTMLElement>('[data-entry]') ?? [])
    if (!restored.current) {
      restored.current = true
      const at = sessionStorage.getItem(key)
      const target = entries().find((item, index) => index > 0 && item.dataset.entry === at)
      // La pantalla anterior pudo quedar desplazada: sin un canto al cual volver, se empieza arriba.
      if (target) target.scrollIntoView()
      else document.documentElement.scrollTop = 0
    }
    const remember = () => {
      const all = entries()
      const current = all.filter((item) => item.getBoundingClientRect().top <= BELOW_TOP).at(-1) ?? all[0]
      if (current?.dataset.entry) sessionStorage.setItem(key, current.dataset.entry)
    }
    window.addEventListener('scroll', remember, { passive: true })
    return () => window.removeEventListener('scroll', remember)
  }, [serviceId, list, ready])
}
