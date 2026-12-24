import type { QueryClient } from '@tanstack/react-query'
import { getActiveChurch } from './calendar/active-church'
import { ApiError } from './calendar/api'
import { key as lyricsKey, path as lyricsPath } from './lyrics/lyrics-api'
import type { Lyrics } from './lyrics/lyrics-model'
import { key as setlistKey } from './setlist/setlist-api'
import type { Setlist } from './setlist/setlist-api'
import { forgetMyOrders } from './setlist/my-order'
import { forgetPendingPreferences } from './lyrics/song-preferences'
import { forgetLibrary, LIBRARY_QUERY } from './songs/offline-library'

/**
 * Lo último que la persona vio, guardado en el dispositivo para leerlo sin conexión (solo lectura).
 * Se restaura solo si es de la misma iglesia activa; la cuenta se comprueba al iniciar sesión y se borra al cerrarla.
 */
const KEY = 'plan-lyrics.cache'
const LIMIT = 2_500_000 // caracteres: localStorage ronda los 5 MB; pasado esto se conserva lo guardado antes
// v2: las secciones llevan tipo del catálogo (`type`, `typeName`); lo guardado con `kind` se descarta.
type Snapshot = { v: 2; owner: string | null; church: string | null; queries: Array<{ key: readonly unknown[]; data: unknown; at?: number }> }

const read = (): Snapshot | null => {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Snapshot | null
    return parsed?.v === 2 && Array.isArray(parsed.queries) ? parsed : null
  } catch { return null }
}
/** Sin esto la aplicación no abre sin conexión: nunca se recorta. */
const ESSENTIAL: ReadonlyArray<unknown> = ['church', 'my-churches', 'agenda', 'section-types']
/** Ya vive en otro almacenamiento del dispositivo (Cache Storage): copiarlo aquí reventaría el límite. */
// La propuesta del director lleva un enlace que escribe y un enlace público se puede revocar: no se guardan sin que la persona lo pida.
const NOT_PERSISTED: ReadonlyArray<unknown> = [LIBRARY_QUERY[0], 'proposal', 'public-link', 'church-songs', 'youtube-list']
let restored = false
let owner: string | null = null

/** Hay una iglesia guardada (solo se guarda con sesión): la aplicación puede abrir sin esperar a Clerk. */
export const hasOfflineData = () => restored

/** Devuelve la caché guardada a la consulta, antes de pintar nada. */
export function restoreCache(client: QueryClient) {
  const snapshot = read()
  // Versiones anteriores sí guardaban los enlaces públicos: se borran del dispositivo.
  const kept = snapshot?.queries.filter((query) => !NOT_PERSISTED.includes(query.key[0]))
  if (snapshot && kept && kept.length < snapshot.queries.length) {
    snapshot.queries = kept
    try { localStorage.setItem(KEY, JSON.stringify(snapshot)) } catch { /* ídem */ }
  }
  if (!snapshot || snapshot.church !== (getActiveChurch() ?? null)) return
  owner = snapshot.owner
  for (const query of snapshot.queries) client.setQueryData(query.key, query.data, { updatedAt: query.at })
  restored = snapshot.queries.some((query) => query.key[0] === 'church')
}

/** Guarda la caché cuando cambia (con una pausa para no escribir en cada consulta). */
export function persistCache(client: QueryClient) {
  let timer: ReturnType<typeof setTimeout> | undefined
  client.getQueryCache().subscribe((event) => {
    // Lo que el servidor ya niega o ya no existe no se sigue mostrando ni se conserva.
    if (event.type === 'updated' && event.action.type === 'error') {
      const { error } = event.action
      if (error instanceof ApiError && (error.status === 403 || error.status === 404) && event.query.state.data !== undefined) event.query.setState({ data: undefined })
    }
    clearTimeout(timer)
    timer = setTimeout(() => {
      let size = 0
      // Cuenta lo que tiene datos aunque el último intento fallara (sin red). Si no cabe todo, se descarta lo más viejo.
      const queries = client.getQueryCache().getAll().filter((query) => query.state.data !== undefined && !NOT_PERSISTED.includes(query.queryKey[0]))
        .map((query) => ({ key: query.queryKey, data: query.state.data, at: query.state.dataUpdatedAt }))
        .sort((a, b) => Number(ESSENTIAL.includes(b.key[0])) - Number(ESSENTIAL.includes(a.key[0])) || b.at - a.at)
        .filter((query) => {
          const next = size + JSON.stringify(query).length + 1
          if (next > LIMIT) return false
          size = next
          return true
        })
      if (queries.length === 0) return
      const text = JSON.stringify({ v: 2, owner, church: getActiveChurch() ?? null, queries } satisfies Snapshot)
      try { localStorage.setItem(KEY, text) } catch { /* sin espacio: queda lo guardado antes */ }
    }, 1500)
  })
}

/** Al iniciar sesión: si la caché es de otra cuenta se descarta; si no, se reclama para esta. */
export function claimCache(client: QueryClient, userId: string) {
  // `resetQueries` y no `clear`: las pantallas ya abiertas con lo guardado vuelven a pedirlo.
  if (owner !== null && owner !== userId) { void client.resetQueries(); forgetCache() }
  owner = userId
}

/** Al cerrar sesión: nada de la cuenta se queda en el dispositivo. */
export function forgetCache() {
  forgetMyOrders()
  forgetPendingPreferences()
  void forgetLibrary()
  try { localStorage.removeItem(KEY) } catch { /* ídem */ }
  restored = false
  owner = null
}

/**
 * Deja un servicio listo para leerlo sin conexión, a petición de la persona: setlist, participaciones, predicación (si la
 * hay), la letra de cada canto y tus tonos preferidos. Siempre vuelve a pedirlo. Los acordes en el tono del servicio se
 * calculan en el teléfono, así que no se piden. Devuelve `false` si faltó algo.
 */
export async function saveService(client: QueryClient, api: <T>(path: string, init?: { church?: string }) => Promise<T>, { id, church, preaching }: { id: string; church?: string; preaching?: boolean }) {
  let complete = true
  const missed = () => { complete = false; return null }
  const save = <T,>(queryKey: readonly unknown[], path: string) => client.fetchQuery({ queryKey, queryFn: () => api<T>(path, { church }), staleTime: 0 }).catch(missed)
  const base = `/api/services/${encodeURIComponent(id)}`
  const setlist = await save<Setlist>(setlistKey(id), `${base}/setlist`)
  await save(['assignments', id], `${base}/assignments`)
  if (preaching) await save(['preaching', id], `${base}/preaching`)
  await save(['song-preferences'], '/api/me/song-preferences')
  for (const entry of setlist?.entries ?? []) if (entry.song) await save<Lyrics>(lyricsKey(entry.song.id), lyricsPath(entry.song.id))
  return complete && setlist !== null
}
