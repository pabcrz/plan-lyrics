import { useState } from 'react'
import { usePeople } from '../calendar/api'
import { useRoles } from '../calendar/roles-api'
import { orderOf, type Lyrics, type RefEntry, type Section } from './lyrics-model'

const KEY = 'plan-lyrics.view'
export type ViewPrefs = { full: boolean; chords: boolean }
type Stored = Partial<ViewPrefs>

const read = (): Stored => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Stored } catch { return {} }
}

// Los roles que no leen acordes. Van por nombre: un rol llamado de otra forma sí los ve.
const WITHOUT_CHORDS = ['voces', 'bateria', 'proyeccion']
const plain = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()

/** Quien en la iglesia activa solo tiene roles que no leen acordes empieza sin ellos. */
function useNoChordRoles() {
  const me = usePeople(true).data?.find((person) => person.isYou)
  const roles = useRoles().data
  const names = (me?.roleIds ?? []).map((id) => plain(roles?.find((role) => role.id === id)?.name ?? ''))
  return names.length > 0 && names.every((name) => WITHOUT_CHORDS.includes(name))
}

/** Cómo prefiere ver los cantos esta persona; se recuerda en el dispositivo. */
export function useViewPrefs() {
  const [stored, setStored] = useState(read)
  const noChordRoles = useNoChordRoles()
  const prefs = { full: stored.full ?? false, chords: stored.chords ?? !noChordRoles }
  const set = (change: Stored) => setStored((current) => {
    const next = { ...current, ...change }
    try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* sin espacio: vale hasta salir */ }
    return next
  })
  return [prefs, set] as const
}

/**
 * El canto en su orden. Comprimida: cada entrada una vez con sus veces (las seguidas de la misma sección se juntan).
 * Extendida: cada repetición escrita completa.
 */
export function arrange(lyrics: Pick<Lyrics, 'sections' | 'order'>, full: boolean): Array<{ section: Section; times: number }> {
  const joined: Array<{ section: number; times: number }> = []
  for (const entry of orderOf(lyrics)) {
    const last = joined.at(-1)
    if (last?.section === entry.section) last.times += entry.times
    else joined.push({ ...entry })
  }
  return joined.flatMap(({ section, times }) => {
    const found = lyrics.sections[section]
    if (!found) return []
    return full ? Array.from({ length: times }, () => ({ section: found, times: 1 })) : [{ section: found, times }]
  })
}

/** La letra en el orden propio de un servicio: lo que ya no existe se omite; si no queda nada, vale el de la biblioteca. */
export function withOrder<T extends Pick<Lyrics, 'sections' | 'order'>>(lyrics: T, own?: RefEntry[] | null): T {
  const order = (own ?? []).flatMap(({ ref, times }) => {
    const section = lyrics.sections.findIndex((item) => item.ref === ref)
    return section < 0 ? [] : [{ section, times }]
  })
  return order.length > 0 ? { ...lyrics, order } : lyrics
}

/** El texto para quien no ve acordes: sin las líneas de barras o espacios que ellos dejan. */
export const wordsOnly = ({ text }: Pick<Section, 'text'>) => text.split('\n').filter((line) => line === '' || !/^[\s|:-]+$/.test(line)).join('\n').replace(/^\n+|\n+$/g, '')
