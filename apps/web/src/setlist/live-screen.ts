import { useEffect, useLayoutEffect, useState } from 'react'
import { flushSync } from 'react-dom'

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

/** Qué canto se ve: uno por pantalla, siempre desde arriba. Se recuerda para volver a él al regresar. */
export function useOpenSong(serviceId: string, ids: string[]) {
  const key = `plan-lyrics.live-at.${serviceId}`
  const [chosen, setChosen] = useState(() => sessionStorage.getItem(key))
  const current = chosen && ids.includes(chosen) ? chosen : ids[0]
  // La pantalla anterior pudo quedar desplazada.
  useLayoutEffect(() => { document.documentElement.scrollTop = 0 }, [current])

  const open = (id: string) => {
    sessionStorage.setItem(key, id)
    setChosen(id)
  }
  return [current, open] as const
}

/** Cambia la vista (acordes, versión, tamaño) dejando en su lugar la sección que se estaba leyendo. */
export function keepPlace(change: () => void) {
  const parts = () => Array.from(document.querySelectorAll<HTMLElement>('article[data-open] [data-part]'))
  const reading = window.scrollY > 0 ? parts().find((part) => part.getBoundingClientRect().bottom > 80) : undefined
  if (!reading) return change()
  const same = () => parts().filter((part) => part.dataset.part === reading.dataset.part)
  const nth = same().indexOf(reading)
  const top = reading.getBoundingClientRect().top
  flushSync(change)
  const after = same()
  const target = after[Math.min(nth, after.length - 1)]
  if (target) window.scrollBy(0, target.getBoundingClientRect().top - top)
}
