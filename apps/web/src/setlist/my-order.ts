import { useState } from 'react'

const PREFIX = 'plan-lyrics.live.'
/** Mi orden y el orden del servicio que había al moverlo, para avisar si este cambia. */
type Saved = { mine: string[]; official: string[] }

const read = (serviceId: string): Saved | null => {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFIX + serviceId) ?? 'null') as Saved | null
    return Array.isArray(saved?.mine) && Array.isArray(saved.official) ? saved : null
  } catch { return null }
}

/** El orden de los cantos de un servicio solo para esta persona: vive en el dispositivo y nunca se envía. */
export function useMyOrder(serviceId: string, official: string[]) {
  const [saved, setSaved] = useState(() => read(serviceId))
  // Lo agregado al servicio aparece al final; lo quitado desaparece.
  const ids = saved ? [...saved.mine.filter((id) => official.includes(id)), ...official.filter((id) => !saved.mine.includes(id))] : official
  const own = ids.some((id, index) => id !== official[index])
  function set(mine: string[] | null) {
    const next = mine && mine.some((id, index) => id !== official[index]) ? { mine, official } : null
    setSaved(next)
    try {
      if (next) localStorage.setItem(PREFIX + serviceId, JSON.stringify(next))
      else localStorage.removeItem(PREFIX + serviceId)
    } catch { /* sin espacio: vale hasta salir */ }
  }
  return { ids, own, outdated: own && saved!.official.join() !== official.join(), set }
}

/** Al cerrar sesión. */
export function forgetMyOrders() {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) localStorage.removeItem(key)
  } catch { /* sin almacenamiento */ }
}
