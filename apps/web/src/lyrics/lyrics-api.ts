import { useCallback, useMemo } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useApiFetch } from '../calendar/api'
import { useSinceOpened } from '../calendar/since-opened'
import { transposedBody, type Lyrics, type OrderEntry, type Section, type SectionType } from './lyrics-model'

export const key = (songId: string) => ['lyrics', songId]
export const path = (songId: string) => `/api/songs/${encodeURIComponent(songId)}/lyrics`

/**
 * La letra de una canción. Al editar (`stable`) no se vuelve a pedir sola al volver a la ventana: lo que alguien
 * escribe no se reemplaza a escondidas; el servidor rechaza con 409 un guardado sobre una versión vieja. Por lo mismo,
 * al editar no entrega lo que ya estaba en caché: el formulario se llena una sola vez y guardaría datos viejos.
 */
export function useLyrics(songId: string, stable = false, enabled = true) {
  const api = useApiFetch()
  const query = useQuery({
    queryKey: key(songId), queryFn: () => api<Lyrics>(path(songId)), retry: false, enabled,
    ...(stable ? { refetchOnMount: 'always', refetchOnWindowFocus: false, refetchOnReconnect: false } : {}),
  })
  return useSinceOpened(query, stable)
}

/** Una sección al guardar: con acordes basta `chordPro` (el texto sale de él); sin ellos va el `text` y `chordPro: null`. */
export type SectionBody = Omit<Section, 'text' | 'typeName'> & { text?: string }
export type LyricsBody = { version: number; published: boolean; key?: string | null; sections: SectionBody[]; order?: OrderEntry[] }

/** Cómo se pide la letra movida de tono: a una tonalidad (del mismo modo que la guardada) o por medios tonos. Solo se calcula, no se guarda. */
export type Transposition = { toKey: string } | { semitones: number }

export const transpositionQuery = (transposition: Transposition) =>
  'toKey' in transposition ? `toKey=${encodeURIComponent(transposition.toKey)}` : `semitones=${transposition.semitones}`

/** La letra con los acordes transpuestos solo para esta lectura; sin `transposition` no pide nada. */
export function useTransposedLyrics(songId: string, transposition: Transposition | null) {
  const api = useApiFetch()
  const query = transposition === null ? '' : transpositionQuery(transposition)
  return useQuery({
    queryKey: [...key(songId), 'view', query], queryFn: () => api<Lyrics>(`${path(songId)}?${query}`),
    enabled: transposition !== null, retry: false, placeholderData: keepPreviousData,
  })
}

/**
 * Reemplazo completo de la letra; la respuesta (con la versión nueva) reemplaza la caché. `id` cambia cuando el guardado
 * de los datos ya creó la versión de la iglesia; si la crea este, la respuesta trae su `songId`.
 */
export function useSaveLyrics(songId: string) {
  const api = useApiFetch()
  const client = useQueryClient()
  return useCallback(async (body: LyricsBody, id = songId) => {
    const saved = await api<Lyrics>(path(id), { method: 'PUT', body })
    const target = saved.songId ?? id
    client.setQueryData(key(target), saved)
    // Las lecturas transpuestas se hicieron sobre la letra anterior.
    client.removeQueries({ queryKey: [...key(target), 'view'] })
    // La letra de General queda vieja para esta iglesia: se vuelve a pedir al abrirla y ahí dice cuál es su versión.
    if (target !== songId) await Promise.all([client.invalidateQueries({ queryKey: key(songId), refetchType: 'none' }), client.invalidateQueries({ queryKey: ['songs'] })])
    return saved
  }, [api, client, songId])
}

/** Mueve los acordes guardados a `toKey`, que queda como tono base. Lee lo último justo antes de escribir. */
export function useTransposeSong(songId: string) {
  const api = useApiFetch()
  const save = useSaveLyrics(songId)
  return useCallback(async (toKey: string, id = songId) => {
    const body = transposedBody(await api<Lyrics>(path(id)), toKey)
    if (!body) throw new Error('Cannot transpose')
    return save(body, id)
  }, [api, save, songId])
}

/** Vuelve a pedir la letra al servidor (tras un conflicto de versión). */
export function useReloadLyrics(songId: string) {
  const client = useQueryClient()
  return useCallback(() => client.refetchQueries({ queryKey: key(songId) }), [client, songId])
}

const suffixes = '/api/chord-suffixes'

/** Los sufijos de acordes que la biblioteca ya aceptó; sin respuesta, solo valen los integrados. */
export function useChordSuffixes() {
  const api = useApiFetch()
  const query = useQuery({ queryKey: ['chord-suffixes'], queryFn: () => api<{ suffixes: string[] }>(suffixes), retry: false })
  return useMemo(() => new Set(query.data?.suffixes), [query.data])
}

export function useAcceptChordSuffix() {
  const api = useApiFetch()
  const client = useQueryClient()
  return useCallback(async (suffix: string) => {
    await api(suffixes, { method: 'POST', body: { suffix } })
    await client.invalidateQueries({ queryKey: ['chord-suffixes'] })
  }, [api, client])
}

/** El catálogo de tipos de sección de la biblioteca, en su orden. */
export function useSectionTypes() {
  const api = useApiFetch()
  return useQuery({ queryKey: ['section-types'], queryFn: () => api<SectionType[]>('/api/section-types'), retry: false })
}

const sectionTypes = '/api/section-types'
export type SectionTypeBody = { name: string; keywords: string[] }

/** Cambios al catálogo de tipos (solo quien edita la biblioteca). Al terminar, bien o mal, se vuelve a pedir el catálogo. */
export function useSectionTypeActions() {
  const api = useApiFetch()
  const client = useQueryClient()
  return useMemo(() => {
    const refresh = <T,>(request: Promise<T>) => request.finally(() => client.invalidateQueries({ queryKey: ['section-types'] }))
    return {
      create: (body: SectionTypeBody) => refresh(api<SectionType>(sectionTypes, { method: 'POST', body })),
      update: (id: string, body: SectionTypeBody) => refresh(api<SectionType>(`${sectionTypes}/${encodeURIComponent(id)}`, { method: 'PATCH', body })),
      remove: (id: string) => refresh(api<void>(`${sectionTypes}/${encodeURIComponent(id)}`, { method: 'DELETE' })),
    }
  }, [api, client])
}
