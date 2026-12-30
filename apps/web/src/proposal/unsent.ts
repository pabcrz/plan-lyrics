import { fold } from '../ui'
import type { ListSong } from './proposal-api'

/** Lo elegido y aún sin enviar: la lista que había al empezar (`base`, solo claves) y cómo quedó. */
export type Unsent = { base: string[]; picked: ListSong[] }

/** Lo que identifica a un canto en la lista: su id o, si solo se escribió, su título. */
export const songKey = (song: Pick<ListSong, 'id' | 'title'>) => song.id ?? `titulo:${fold(song.title.trim())}`
export const keysOf = (list: ListSong[]) => list.map(songKey)
export const sameKeys = (a: string[], b: string[]) => a.length === b.length && a.every((key, index) => key === b[index])

/** Junta lo que falta enviar con la lista de hoy: respeta lo que agregó, quitó y ordenó quien dirige, y suma o quita lo que cambió el equipo. */
export function withCurrent({ base, picked: chosen }: Unsent, current: ListSong[]): ListSong[] {
  // Un título escrito que ya llegó a la lista es ese canto (por ejemplo, si se envió y la respuesta se perdió).
  const arrived = new Map(current.map((song) => [songKey({ title: song.title }), song]))
  const picked = chosen.flatMap((song) => {
    const same = song.id ? undefined : arrived.get(songKey(song))
    return same && chosen.some((other) => other.id === same.id) ? [] : [same ?? song]
  })
  const [was, now, mine] = [new Set(base), new Set(keysOf(current)), new Set(keysOf(picked))]
  const list = picked.filter((song) => now.has(songKey(song)) || !was.has(songKey(song)))
  current.forEach((song, index) => {
    if (was.has(songKey(song)) || mine.has(songKey(song))) return
    const before = index === 0 ? -1 : list.findIndex((other) => songKey(other) === songKey(current[index - 1]!))
    list.splice(index === 0 ? 0 : before < 0 ? list.length : before + 1, 0, song)
  })
  return list
}

const place = (token: string) => `plan-lyrics.propuesta.${token}`
export function readUnsent(token: string): Unsent | null {
  try {
    const saved = JSON.parse(localStorage.getItem(place(token)) ?? 'null') as Unsent | null
    return saved && Array.isArray(saved.base) && Array.isArray(saved.picked) ? saved : null
  } catch { return null }
}
export function saveUnsent(token: string, unsent: Unsent | null) {
  try {
    if (unsent) localStorage.setItem(place(token), JSON.stringify(unsent))
    else localStorage.removeItem(place(token))
  } catch { /* sin almacenamiento: lo elegido queda solo mientras la página siga abierta */ }
}
