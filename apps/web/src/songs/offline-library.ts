import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useApiFetch } from '../calendar/api'
import { key as lyricsKey } from '../lyrics/lyrics-api'
import type { Lyrics } from '../lyrics/lyrics-model'

export type LibrarySong = { id: string; title: string; author: string; lyrics: Pick<Lyrics, 'key' | 'order' | 'sections'> | null }
type Api = <T>(path: string) => Promise<T>

/** El navegador no tiene Cache Storage (o lo bloquea): la biblioteca no se puede guardar. */
export class LibraryStorageUnavailable extends Error {}

// En Cache Storage y no en localStorage: unos 500 cantos con acordes no caben en el límite de localStorage.
const CACHE = 'plan-lyrics-library'
const ENTRY = '/offline/library'
export const LIBRARY_QUERY = ['offline-library'] as const

/**
 * Baja toda la biblioteca en una petición y la guarda. Solo se escribe cuando la respuesta llegó completa, así que si la
 * petición o el guardado fallan queda la copia anterior.
 */
export async function downloadLibrary(api: Api) {
  if (typeof caches === 'undefined' || !caches) throw new LibraryStorageUnavailable()
  const songs = await api<LibrarySong[]>('/api/songs/library')
  const savedAt = Date.now()
  const cache = await caches.open(CACHE)
  await cache.put(ENTRY, new Response(JSON.stringify(songs), { headers: { 'Content-Type': 'application/json', 'x-saved-at': String(savedAt) } }))
  return { count: songs.length, savedAt }
}

export async function readLibrary(): Promise<{ songs: LibrarySong[]; savedAt: number } | null> {
  if (typeof caches === 'undefined' || !caches) return null
  try {
    const response = await (await caches.open(CACHE)).match(ENTRY)
    if (!response) return null
    return { songs: (await response.json()) as LibrarySong[], savedAt: Number(response.headers.get('x-saved-at')) }
  } catch {
    return null
  }
}

/** Al cerrar sesión. */
export async function forgetLibrary() {
  if (typeof caches === 'undefined' || !caches) return
  await caches.delete(CACHE).catch(() => false)
}

/** La biblioteca guardada en el dispositivo; se lee aunque no haya red. No se copia a localStorage (ver `persistCache`). */
export function useOfflineLibrary() {
  return useQuery({ queryKey: LIBRARY_QUERY, queryFn: readLibrary, networkMode: 'always', staleTime: Infinity })
}

/** Descargar la biblioteca a petición de la persona; de paso trae tus tonos y notas, que se guardan con la caché. */
export function useDownloadLibrary() {
  const api = useApiFetch()
  const client = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      const saved = await downloadLibrary(api)
      await client.fetchQuery({ queryKey: ['song-preferences'], queryFn: () => api('/api/me/song-preferences'), staleTime: 0 }).catch(() => undefined)
      return saved
    },
    onSuccess: () => client.invalidateQueries({ queryKey: LIBRARY_QUERY }),
  })
}

/**
 * Pone la letra de un canto de la biblioteca descargada en la caché de letras, si todavía no está: así se lee sin red.
 * Con red se vuelve a pedir (la fecha es la de la descarga), y lo del servidor reemplaza la copia.
 */
export function seedLyrics(client: QueryClient, library: { songs: LibrarySong[]; savedAt: number } | null | undefined, songId: string) {
  const song = library?.songs.find((item) => item.id === songId)
  if (!song?.lyrics || client.getQueryData(lyricsKey(songId))) return
  client.setQueryData<Lyrics>(lyricsKey(songId), { version: 0, published: false, canEdit: false, title: song.title, author: song.author, ...song.lyrics }, { updatedAt: library!.savedAt })
}
