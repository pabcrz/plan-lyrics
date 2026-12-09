import { useState } from 'react'

const PREFIX = 'plan-lyrics.live.'
/** Un canto que la persona agregó a su setlist: solo existe en este dispositivo. */
export type AddedSong = { id: string; songId: string; title: string; author: string }
/** Mi orden, el orden del servicio que había al moverlo (para avisar si este cambia) y mis cantos agregados. */
type Saved = { mine: string[]; official: string[]; added?: AddedSong[] }

const read = (serviceId: string): Saved | null => {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFIX + serviceId) ?? 'null') as Saved | null
    return Array.isArray(saved?.mine) && Array.isArray(saved.official) ? saved : null
  } catch { return null }
}

/**
 * El orden de los cantos de un servicio solo para esta persona, con los cantos que agregó: vive en el dispositivo y nunca se
 * envía. Un canto agregado se oculta si el setlist oficial ya lo tiene (`officialSongs`), para que no salga dos veces.
 */
export function useMyOrder(serviceId: string, official: string[], officialSongs: string[] = []) {
  const [saved, setSaved] = useState(() => read(serviceId))
  const added = (saved?.added ?? []).filter((song) => !officialSongs.includes(song.songId))
  // Sin mover nada: el del servicio y al final lo agregado.
  const plain = [...official, ...added.map((song) => song.id)]
  // Lo agregado al servicio aparece al final; lo quitado desaparece.
  const ids = saved ? [...saved.mine.filter((id) => plain.includes(id)), ...plain.filter((id) => !saved.mine.includes(id))] : plain
  const own = ids.some((id, index) => id !== plain[index])

  function store(next: Saved) {
    const empty = next.mine.length === 0 && !next.added?.length
    setSaved(empty ? null : next)
    try {
      if (empty) localStorage.removeItem(PREFIX + serviceId)
      else localStorage.setItem(PREFIX + serviceId, JSON.stringify(next))
    } catch { /* sin espacio: vale hasta salir */ }
  }
  /** `null` vuelve al orden del servicio; los cantos agregados se conservan. */
  function set(mine: string[] | null) {
    const moved = mine !== null && mine.some((id, index) => id !== plain[index])
    store({ mine: moved ? mine : [], official, added: saved?.added })
  }
  function add(song: Omit<AddedSong, 'id'>) {
    store({ mine: saved?.mine ?? [], official: saved?.official ?? official, added: [...(saved?.added ?? []), { id: `mine:${crypto.randomUUID()}`, ...song }] })
  }
  function removeAdded(id: string) {
    store({ mine: (saved?.mine ?? []).filter((item) => item !== id), official: saved?.official ?? official, added: saved?.added?.filter((song) => song.id !== id) })
  }
  return { ids, own, outdated: own && saved!.official.join() !== official.join(), set, added, add, removeAdded }
}

/** Al cerrar sesión. */
export function forgetMyOrders() {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) localStorage.removeItem(key)
  } catch { /* sin almacenamiento */ }
}
