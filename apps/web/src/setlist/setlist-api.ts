import { useCallback, useRef } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useApiFetch } from '../calendar/api'
import { refreshSongs } from '../songs/songs-api'
import type { Slot, Status, Access } from '../calendar/model'
import type { RefEntry } from '../lyrics/lyrics-model'

/** `hasLyrics` y `hasChords` solo vienen en la lista de la biblioteca. */
/** `lastUsed` y `uses`: último servicio cumplido de esta iglesia con la canción (YYYY-MM-DD) y cuántas veces. `blockedBy`: con la regla de repetición, la fecha del uso que impide ponerla en el servicio que se arma. */
export type Song = { id: string; title: string; author: string; bpm?: number | null; links?: string[]; visibleToCongregation?: boolean; isNew?: boolean; inChurch?: boolean; /** Lo escribió quien dirige y falta completar sus datos. */ pending?: boolean; key?: string | null; hasLyrics?: boolean; hasChords?: boolean; lastUsed?: string | null; uses?: number; blockedBy?: string | null
  /** Al editar: otra canción con el mismo título y autor. Es un aviso; la identidad de la canción es su id. */
  sameAs?: { id: string; title: string; author: string } | null }
/** `order` es el orden propio de la canción en este servicio; sin él vale el de la biblioteca. `momentId`: el momento al que pertenece el canto (solo cantos). */
export type Entry = { id: string; kind: 'SONG' | 'MOMENT'; song: Song | null; moment: string | null; key: string | null; link: string | null; order?: RefEntry[] | null; momentId: string | null }
export type Setlist = {
  service: { id: string; title: string; date: string; slot: Slot; time: string | null; status: Status }
  /** La versión que debe acompañar a un reordenamiento; cualquier cambio de la lista la incrementa. */
  version: number
  canEdit: boolean
  /** Solo para un integrante: qué parte del servicio es suya. Sin esto, ve las dos. */
  access?: Access
  /** Solo quien edita la biblioteca puede dar de alta una canción nueva. */
  canCreateSongs: boolean
  entries: Entry[]
}

/** «Título, autor»; sin autor, solo el título. */
export const songLabel = (song: Pick<Song, 'title' | 'author'>) => (song.author ? `${song.title}, ${song.author}` : song.title)

export const entryLabel = (entry: Entry) => entry.song?.title ?? entry.moment ?? ''

/** «Sin cantos», «1 canto», «3 cantos». */
export const songCount = (count: number) => (count === 0 ? 'Sin cantos' : `${count} ${count === 1 ? 'canto' : 'cantos'}`)

export type Block<T> = { head: T; songs: T[] }

/**
 * Agrupa el orden plano en elementos sueltos y bloques de momento: cada canto que `inside` reconoce como del momento
 * que lo precede va dentro de su bloque; cualquier otro elemento queda suelto (y cierra el bloque anterior).
 */
export function groupBlocks<T>(items: readonly T[], isMoment: (item: T) => boolean, inside: (item: T, moment: T) => boolean): Block<T>[] {
  const blocks: Block<T>[] = []
  for (const item of items) {
    const last = blocks.at(-1)
    if (last && isMoment(last.head) && !isMoment(item) && inside(item, last.head)) last.songs.push(item)
    else blocks.push({ head: item, songs: [] })
  }
  return blocks
}

/** Los bloques de un setlist del equipo: un canto pertenece al momento que lo precede si apunta a él. */
export const entryBlocks = (entries: readonly Entry[]) => groupBlocks(entries, (entry) => entry.kind === 'MOMENT', (entry, moment) => entry.momentId === moment.id)


/** Origen de un enlace de referencia manual; el servidor vuelve a validarlo. */
export function referenceOrigin(value: string): 'YouTube' | 'YouTube Music' | 'Spotify' | null {
  if (value.length > 500) return null
  try {
    const url = new URL(value)
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return null
    const within = (host: string) => url.hostname === host || url.hostname.endsWith(`.${host}`)
    if (within('music.youtube.com')) return 'YouTube Music'
    if (within('youtube.com') || within('youtu.be')) return 'YouTube'
    if (within('spotify.com') || within('spotify.link') || within('spotify.app.link')) return 'Spotify'
    return null
  } catch {
    return null
  }
}

/** El video de un enlace de YouTube o YouTube Music; `null` si es una lista, un canal u otro sitio. */
export function youtubeId(value: string) {
  if (!referenceOrigin(value)?.startsWith('YouTube')) return null
  const url = new URL(value)
  const [first, second] = url.pathname.split('/').filter(Boolean)
  const id = url.searchParams.get('v') ?? (url.hostname.endsWith('youtu.be') ? first : ['shorts', 'live', 'embed'].includes(first ?? '') ? second : null)
  return id && /^[\w-]{11}$/.test(id) ? id : null
}

export type Origin = NonNullable<ReturnType<typeof referenceOrigin>>
export type ReferenceLink = { url: string; origin: Origin }

/** Solo los enlaces de sitios conocidos, cada uno con su sitio. */
export const referenceLinks = (urls: string[]): ReferenceLink[] => urls.flatMap((url) => {
  const origin = referenceOrigin(url)
  return origin ? [{ url, origin }] : []
})

/** Los enlaces que se ofrecen en un canto del setlist: el del servicio reemplaza a los de la canción. */
export const entryLinks = (entry: Entry) => referenceLinks(entry.link ? [entry.link] : entry.song?.links ?? [])

export const key = (serviceId: string) => ['setlist', serviceId]

/** Guarda el tono de un canto solo en ese servicio (no toca la canción ni sus acordes). */
export function useSaveEntryKey() {
  const api = useApiFetch()
  const client = useQueryClient()
  return useCallback(async (serviceId: string, entryId: string, toKey: string) => {
    await api<Setlist>(`/api/services/${encodeURIComponent(serviceId)}/setlist/entries/${encodeURIComponent(entryId)}`, { method: 'PATCH', body: { key: toKey } })
    await client.invalidateQueries({ queryKey: key(serviceId) })
  }, [api, client])
}

export function useSetlist(serviceId: string) {
  const api = useApiFetch()
  return useQuery({ queryKey: key(serviceId), queryFn: () => api<Setlist>(`/api/services/${encodeURIComponent(serviceId)}/setlist`), retry: false })
}

/** Búsqueda en la biblioteca compartida (sin distinguir mayúsculas ni acentos); conserva la lista anterior mientras llega la nueva. */
export function useSongs(query: string, enabled: boolean, serviceId?: string) {
  const api = useApiFetch()
  return useQuery({
    queryKey: ['songs', query, serviceId ?? null], queryFn: () => api<Song[]>(`/api/songs?q=${encodeURIComponent(query)}${serviceId ? `&serviceId=${encodeURIComponent(serviceId)}` : ''}`),
    enabled, retry: false, placeholderData: keepPreviousData,
  })
}

export type EntryPatch = { key?: string | null; link?: string | null; order?: RefEntry[] | null; moment?: string; momentId?: string | null }
export type NewEntry = { songId: string; key?: string | null; link?: string | null; order?: RefEntry[] | null; position?: number; momentId?: string } | { moment: string; position?: number }

/**
 * Cambios del setlist. El servidor decide permisos y orden; cada respuesta trae la lista completa y
 * reemplaza la caché. Los reordenamientos se aplican al instante y se envían de uno en uno, cada uno
 * con la versión que dejó el anterior: si el servidor rechaza uno, se recarga la lista real.
 */
export function useSetlistActions(serviceId: string) {
  const api = useApiFetch()
  const client = useQueryClient()
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const base = `/api/services/${encodeURIComponent(serviceId)}/setlist`
  const accept = useCallback((saved: Setlist) => { client.setQueryData(key(serviceId), saved); return saved }, [client, serviceId])
  const reload = useCallback(() => client.invalidateQueries({ queryKey: key(serviceId) }), [client, serviceId])

  // Un canto puesto en el setlist entra a Mi iglesia en el servidor: las listas de la biblioteca se renuevan.
  const add = useCallback((entry: NewEntry) => api<Setlist>(`${base}/entries`, { method: 'POST', body: entry }).then((saved) => { void refreshSongs(client); return accept(saved) }), [api, base, accept, client])
  const edit = useCallback((entryId: string, patch: EntryPatch) =>
    api<Setlist>(`${base}/entries/${encodeURIComponent(entryId)}`, { method: 'PATCH', body: patch }).then(accept), [api, base, accept])
  const remove = useCallback((entryId: string) => api<Setlist>(`${base}/entries/${encodeURIComponent(entryId)}`, { method: 'DELETE' }).then(accept), [api, base, accept])
  const createSong = useCallback(async (song: { title: string; author?: string; bpm?: number; forChurch?: boolean }) => {
    const created = await api<Song>('/api/songs', { method: 'POST', body: song })
    await refreshSongs(client)
    return created
  }, [api, client])

  const reorder = useCallback((entryIds: string[]) => {
    const current = client.getQueryData<Setlist>(key(serviceId))
    if (!current) return Promise.resolve()
    const byId = new Map(current.entries.map((entry) => [entry.id, entry]))
    client.setQueryData<Setlist>(key(serviceId), { ...current, entries: entryIds.flatMap((id) => byId.get(id) ?? []) })
    const send = async () => {
      const latest = client.getQueryData<Setlist>(key(serviceId))
      if (!latest) return
      try {
        accept(await api<Setlist>(`${base}/order`, { method: 'PUT', body: { version: latest.version, entryIds } }))
      } catch (error) {
        await reload()
        throw error
      }
    }
    // Cada envío espera al anterior para usar la versión que este dejó; un fallo no detiene los siguientes.
    const next = queue.current.then(send, send)
    queue.current = next.catch(() => undefined)
    return next
  }, [accept, api, base, client, reload, serviceId])

  return { add, edit, remove, reorder, createSong, reload }
}
