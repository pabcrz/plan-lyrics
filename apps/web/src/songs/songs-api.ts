import { useCallback } from 'react'
import { useInfiniteQuery, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { ApiError, useApiFetch } from '../calendar/api'
import { useSinceOpened } from '../calendar/since-opened'
import { key as lyricsKey } from '../lyrics/lyrics-api'
import type { Lyrics } from '../lyrics/lyrics-model'
import type { Song } from '../setlist/setlist-api'
import type { NewSong } from './SongForm'

/** Quién puede crear canciones y quién elige si van a General o a su iglesia; el servidor vuelve a comprobarlo al crear. */
export function useLibraryAccess() {
  const api = useApiFetch()
  return useQuery({ queryKey: ['songs', 'access'], queryFn: () => api<{ canCreate: boolean; canChoose?: boolean }>('/api/songs/access'), retry: false })
}

/**
 * Lo que cambia en Mi iglesia o en la biblioteca deja viejas las listas de cantos. La que se está viendo se vuelve a pedir; las
 * demás (otra pestaña, búsquedas anteriores) se descartan: al abrirlas cargan de cero y nunca enseñan datos viejos. No se
 * piden todas a la vez, porque la caché guarda cada búsqueda hecha y pedirlas juntas satura y deja avisos falsos de falla.
 */
export function refreshSongs(client: QueryClient) {
  client.removeQueries({ queryKey: ['songs', 'library'], type: 'inactive' })
  client.removeQueries({ queryKey: ['songs', 'church'], type: 'inactive' })
  return client.invalidateQueries({ queryKey: ['songs'] })
}

export function useCreateSong() {
  const api = useApiFetch()
  const client = useQueryClient()
  return useCallback(async (song: NewSong) => {
    const created = await api<Song>('/api/songs', { method: 'POST', body: song })
    await refreshSongs(client)
    return created
  }, [api, client])
}

export const lyricsPath = (songId: string) => `/canciones/${encodeURIComponent(songId)}/letra`

/** Lo que esta iglesia dice de un canto: si está en Mi iglesia, si lo marcó como nuevo, si lo ve su congregación y si quien mira puede marcarlo. */
export type ChurchSongMark = { inChurch: boolean; isNew: boolean; visible?: boolean; canEdit: boolean }
export function useChurchSong(songId: string) {
  const api = useApiFetch()
  return useSinceOpened(useQuery({ queryKey: ['songs', 'church', songId], queryFn: () => api<ChurchSongMark>(`/api/songs/${encodeURIComponent(songId)}/church`), retry: false, refetchOnMount: 'always' }))
}

/** Agrega cantos de General a Mi iglesia, todos en una sola petición. */
export function useAddToChurch() {
  const api = useApiFetch()
  const client = useQueryClient()
  return useCallback(async (songIds: string[]) => {
    const result = await api<{ added: number }>('/api/songs/church', { method: 'POST', body: { songIds } })
    await refreshSongs(client)
    return result
  }, [api, client])
}

export function useUpdateSong() {
  const api = useApiFetch()
  const client = useQueryClient()
  // `key` es la tonalidad base de la letra: sin ella no cambia; con null se quita. `isNew` y `visible` son de la iglesia, no
  // del canto: van aparte y solo cuando cambian.
  return useCallback(async (songId: string, { isNew, visible, ...song }: { title: string; author: string; bpm?: number | null; links?: string[]; key?: string | null; visibleToCongregation?: boolean; isNew?: boolean; visible?: boolean }) => {
    // Primero las marcas: si guardar el canto crea la versión de la iglesia, se van con ella, y un fallo a medias se puede reintentar.
    if (isNew !== undefined || visible !== undefined) await api(`/api/songs/${encodeURIComponent(songId)}/church`, { method: 'PUT', body: { isNew, visible } })
    const saved = await api<Song>(`/api/songs/${encodeURIComponent(songId)}`, { method: 'PATCH', body: song })
    // La letra trae los datos de la canción: queda vieja pero no se vuelve a pedir ya, para no reiniciar un editor abierto.
    await Promise.all([refreshSongs(client), client.invalidateQueries({ queryKey: ['lyrics', songId], refetchType: 'none' })])
    return saved
  }, [api, client])
}

/** Pasa a General un canto de la iglesia. */
export function usePromoteSong() {
  const api = useApiFetch()
  const client = useQueryClient()
  return useCallback(async (songId: string) => {
    await api<{ id: string }>(`/api/songs/${encodeURIComponent(songId)}/general`, { method: 'POST' })
    // La letra abierta conserva su fecha: con una nueva, el editor empezaría de cero y perdería lo que se está escribiendo.
    const cached = lyricsKey(songId)
    client.setQueryData<Lyrics>(cached, (lyrics) => lyrics && { ...lyrics, ofChurch: undefined, toGeneral: undefined }, { updatedAt: client.getQueryState(cached)?.dataUpdatedAt })
    await Promise.all([refreshSongs(client), client.invalidateQueries({ queryKey: cached, refetchType: 'none' })])
  }, [api, client])
}

/** Propone a General un canto de la iglesia; quien administra la plataforma decide. */
export function useProposeSong() {
  const api = useApiFetch()
  const client = useQueryClient()
  return useCallback(async (songId: string) => {
    // Si el original dejó de estar en General, la pantalla lo explica en lugar de ofrecer el envío.
    const propose = await api<{ status: 'sent' }>(`/api/songs/${encodeURIComponent(songId)}/proposal`, { method: 'POST' }).then(() => 'sent' as const, (error: unknown) => {
      if (error instanceof ApiError && error.code === 'Original in church') return 'original' as const
      throw error
    })
    // Como al pasar a General: la letra abierta conserva su fecha para no reiniciar lo que se está escribiendo.
    const cached = lyricsKey(songId)
    client.setQueryData<Lyrics>(cached, (lyrics) => lyrics && { ...lyrics, propose }, { updatedAt: client.getQueryState(cached)?.dataUpdatedAt })
    return propose
  }, [api, client])
}

export function useDeleteSong() {
  const api = useApiFetch()
  const client = useQueryClient()
  return useCallback(async (songId: string) => {
    await api<void>(`/api/songs/${encodeURIComponent(songId)}`, { method: 'DELETE' })
    await refreshSongs(client)
  }, [api, client])
}

/** Orden de la lista: alfabético, lo más usado o lo menos usado por esta iglesia; `inverted` lo voltea. */
export type LibraryOrder = 'title' | 'most' | 'least'
/** Canciones por página; una página llena indica que puede haber más. */
export const PAGE = 50

/** Qué lista se ve: los cantos de esta iglesia, toda la biblioteca general o lo que de ella aún no está en Mi iglesia. */
export type LibraryScope = 'church' | 'general' | 'missing'

/** La biblioteca por páginas, con búsqueda y orden; conserva la lista anterior mientras llega la nueva. */
export function useLibrary(term: string, order: LibraryOrder, inverted: boolean, scope: LibraryScope = 'church') {
  const api = useApiFetch()
  const query = useInfiniteQuery({
    queryKey: ['songs', 'library', term, order, inverted, scope],
    queryFn: ({ pageParam }) => {
      // «Más usadas» baja por número de usos; «Menos usadas» sube; invertir voltea cualquiera de los tres.
      const base = order === 'most' ? 'desc' : 'asc'
      const dir = inverted ? (base === 'asc' ? 'desc' : 'asc') : base
      return api<Song[]>(`/api/songs?q=${encodeURIComponent(term)}&sort=${order === 'title' ? 'title' : 'uses'}&dir=${dir}&offset=${pageParam}&scope=${scope}`)
    },
    initialPageParam: 0,
    getNextPageParam: (last, all) => (last.length === PAGE ? all.length * PAGE : undefined),
    retry: false,
    // Buscar u ordenar conserva la lista anterior mientras llega la nueva; cambiar entre Mi iglesia y General, no: esas filas son de otra lista.
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[5] === scope ? previous : undefined),
    refetchOnMount: 'always',
  })
  return { ...query, rows: query.data?.pages.flat() ?? [] }
}
