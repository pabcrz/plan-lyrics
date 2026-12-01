import { useOnline } from '../pwa'
import { semitonesBetween } from './chords'
import { useLyrics, useTransposedLyrics, type Transposition } from './lyrics-api'
import type { Lyrics } from './lyrics-model'

const mod12 = (value: number) => ((value % 12) + 12) % 12

/**
 * Qué pedir al servidor para mostrar los acordes: el tono del servicio (solo si es del mismo modo que la base) más lo que
 * la persona mueva a mano. Sin nada que mover, se muestran los acordes guardados.
 */
function requestFor(lyrics: Lyrics | undefined, serviceKey: string | undefined, offset: number): { request: Transposition | null; service: boolean } {
  const distance = lyrics?.key && serviceKey ? semitonesBetween(lyrics.key, serviceKey) : null
  if (!lyrics || !lyrics.sections.some((section) => section.chordPro)) return { request: null, service: false }
  const service = distance !== null && distance !== 0
  if (offset === 0) return { request: service ? { toKey: serviceKey! } : null, service }
  if (lyrics.key === null) return { request: { semitones: offset }, service: false }
  const total = mod12((distance ?? 0) + offset)
  return { request: total === 0 ? null : { semitones: total }, service }
}

/** La letra de un canto tal como se muestra: en el tono del servicio y con lo que la persona mueva a mano. */
export function useShownLyrics(songId: string, serviceKey?: string, offset = 0) {
  const query = useLyrics(songId)
  const stored = query.data
  const { request, service } = requestFor(stored, serviceKey, offset)
  const moved = useTransposedLyrics(songId, request)
  const hasChords = Boolean(stored?.sections.some((section) => section.chordPro))
  const online = useOnline()
  // Sin red solo hay lo que se guardó antes (el tono del servicio); lo demás no se puede calcular.
  const unavailable = request !== null && !online && (!moved.data || moved.isPlaceholderData)
  const failed = request !== null && !unavailable && moved.isError && !moved.data
  const waiting = request !== null && !unavailable && moved.isPending
  // Si no se pudo mover, se ven los acordes guardados y se dice cuál es la tonalidad.
  const lyrics = request !== null && moved.data && !failed && !unavailable ? moved.data : stored
  const unusable = hasChords && serviceKey && stored ? (stored.key === null ? 'La canción no tiene tonalidad guardada, así que los acordes se ven como están guardados.' : semitonesBetween(stored.key, serviceKey) === null ? `El tono de este servicio (${serviceKey}) no es del mismo modo que el de la canción; se muestra el tono base.` : undefined) : undefined
  return { query, stored, lyrics, service, hasChords, online, unavailable, failed, waiting, unusable }
}
