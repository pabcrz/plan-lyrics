import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import { ApiError, useApiFetch } from '../calendar/api'

export type SongPreference = { key: string | null; note: string | null }
type Row = SongPreference & { songId: string; updatedAt: string }
type Api = <T>(path: string, init?: { method?: string; body?: unknown }) => Promise<T>

export const NOTE_MAX = 200
const PENDING = 'plan-lyrics.pending-preferences'
const QUERY = ['song-preferences'] as const
const listeners = new Set<() => void>()

function readPending(): Record<string, SongPreference> {
  try { return JSON.parse(localStorage.getItem(PENDING) ?? '{}') as Record<string, SongPreference> } catch { return {} }
}
function writePending(pending: Record<string, SongPreference>) {
  try {
    if (Object.keys(pending).length === 0) localStorage.removeItem(PENDING)
    else localStorage.setItem(PENDING, JSON.stringify(pending))
  } catch { /* sin almacenamiento: el cambio vive solo en esta pantalla */ }
  for (const listener of listeners) listener()
}

/** Un cambio que todavía no llega al servidor; se envía al volver la red o al iniciar sesión. */
export function keepPending(songId: string, value: SongPreference) {
  writePending({ ...readPending(), [songId]: value })
}
function dropPending(songId: string, sent?: SongPreference) {
  const pending = readPending()
  // Si la persona volvió a cambiarlo mientras se enviaba, se queda el cambio nuevo.
  if (sent && JSON.stringify(pending[songId]) !== JSON.stringify(sent)) return
  delete pending[songId]
  writePending(pending)
}

/** Al cerrar sesión: lo pendiente no se envía con la siguiente cuenta. */
export function forgetPendingPreferences() {
  writePending({})
}

/** El servidor no lo aceptará nunca (tono inválido, sin permiso o canto borrado): no vale la pena reintentarlo. */
const refused = (error: unknown) => error instanceof ApiError && [400, 403, 404].includes(error.status)

const send = (api: Api, songId: string, value: SongPreference) =>
  api<Row | undefined>(`/api/me/song-preferences/${encodeURIComponent(songId)}`, { method: 'PUT', body: value })

let flushing: Promise<void> | null = null

/** Envía cada pendiente y lo borra si el servidor lo guardó o lo rechazó; lo que falla por red se queda. */
export function flushPendingPreferences(api: Api) {
  flushing ??= (async () => {
    for (const [songId, value] of Object.entries(readPending())) {
      try {
        await send(api, songId, value)
        dropPending(songId, value)
      } catch (error) {
        if (refused(error)) dropPending(songId, value)
      }
    }
  })().finally(() => { flushing = null })
  return flushing
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
const snapshot = () => { try { return localStorage.getItem(PENDING) } catch { return null } }

/** Tu tono y tu nota por canto: lo de tu cuenta, con lo pendiente de este dispositivo encima. */
export function useSongPreferences() {
  const api = useApiFetch()
  const query = useQuery({ queryKey: QUERY, queryFn: () => api<Row[]>('/api/me/song-preferences') })
  const pending = useSyncExternalStore(subscribe, snapshot)
  return useMemo(() => {
    const map = new Map<string, SongPreference>((query.data ?? []).map(({ songId, key, note }) => [songId, { key, note }]))
    for (const [songId, value] of Object.entries(readPending())) map.set(songId, value)
    return map
  }, [query.data, pending]) // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * Guarda tu tono y tu nota. Se ve al instante; sin red, o si el envío falla por red, queda pendiente en el dispositivo.
 * Si el servidor lo rechaza, se deshace y la promesa falla para que la pantalla avise.
 */
export function useSetSongPreference() {
  const api = useApiFetch()
  const client = useQueryClient()
  return useCallback(async (songId: string, value: SongPreference) => {
    const previous = client.getQueryData<Row[]>(QUERY)
    const others = (previous ?? []).filter((row) => row.songId !== songId)
    const empty = value.key === null && value.note === null
    client.setQueryData<Row[]>(QUERY, empty ? others : [...others, { songId, ...value, updatedAt: new Date().toISOString() }])
    keepPending(songId, value)
    if (!navigator.onLine) return
    try {
      await send(api, songId, value)
      dropPending(songId, value)
    } catch (error) {
      if (!refused(error)) return
      dropPending(songId, value)
      client.setQueryData(QUERY, previous)
      throw error
    }
  }, [api, client])
}

/** Al iniciar sesión y cada vez que vuelve la red, se envía lo pendiente y se recarga lo de la cuenta. */
export function usePreferenceSync() {
  const api = useApiFetch()
  const client = useQueryClient()
  useEffect(() => {
    const flush = () => { if (snapshot()) void flushPendingPreferences(api).then(() => client.invalidateQueries({ queryKey: QUERY })) }
    flush()
    window.addEventListener('online', flush)
    return () => window.removeEventListener('online', flush)
  }, [api, client])
}
