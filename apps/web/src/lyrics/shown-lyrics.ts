import { useMemo } from 'react'
import { useOnline } from '../pwa'
import { semitonesBetween } from './chords'
import { useLyrics } from './lyrics-api'
import type { Lyrics } from './lyrics-model'
import { sameMode, transposeBy, transposeLyrics } from './transpose'

const mod12 = (value: number) => ((value % 12) + 12) % 12

/**
 * Los acordes como se muestran: el tono del servicio (solo si es del mismo modo que la base) más lo que la persona mueva a
 * mano. Se calcula en el teléfono, así que funciona igual con o sin red y no hace peticiones.
 */
function shown(lyrics: Lyrics, serviceKey: string | undefined, offset: number): { lyrics: Lyrics; service: boolean } {
  const distance = lyrics.key && serviceKey ? semitonesBetween(lyrics.key, serviceKey) : null
  const service = distance !== null && distance !== 0
  if (!lyrics.sections.some((section) => section.chordPro)) return { lyrics, service: false }
  if (offset === 0) return { lyrics: service ? transposeLyrics(lyrics, serviceKey!) ?? lyrics : lyrics, service }
  if (lyrics.key === null) return { lyrics: transposeBy(lyrics, offset), service: false }
  const total = mod12((distance ?? 0) + offset)
  return { lyrics: total === 0 ? lyrics : transposeBy(lyrics, total), service }
}

/**
 * En qué tono suena el canto y en cuál lo toca cada quien. Suena el del servicio (si es del mismo modo que el base) y, si no,
 * el base: manda la biblioteca y después el servicio. Tu tono es solo cómo lo tocas (formas de acordes, capo…): no cambia
 * cómo suena; `capo` es el traste que lleva lo que tocas al tono en que suena.
 */
export function playingKeys(baseKey: string | null | undefined, serviceKey?: string | null, personalKey?: string | null) {
  const sounds = baseKey && serviceKey && sameMode(baseKey, serviceKey) ? serviceKey : baseKey ?? null
  const plays = personalKey && baseKey && sameMode(baseKey, personalKey) ? personalKey : sounds
  const capo = plays && sounds ? (semitonesBetween(plays, sounds)! + 12) % 12 : 0
  return { sounds, plays, capo }
}

/**
 * La letra de un canto tal como se muestra: en tu tono (si es del mismo modo que el base), si no en el del servicio, y con
 * lo que la persona mueva a mano encima.
 */
export function useShownLyrics(songId: string, serviceKey?: string, offset = 0, preferredKey?: string) {
  const query = useLyrics(songId)
  const stored = query.data
  const online = useOnline()
  const preferred = Boolean(preferredKey && stored?.key && sameMode(stored.key, preferredKey))
  const target = preferred ? preferredKey : serviceKey
  const result = useMemo(() => (stored ? shown(stored, target, offset) : { lyrics: undefined, service: false }), [stored, target, offset])
  const hasChords = Boolean(stored?.sections.some((section) => section.chordPro))
  const unusable = hasChords && serviceKey && stored && !preferred ? (stored.key === null ? 'La canción no tiene tonalidad guardada, así que los acordes se ven como están guardados.' : semitonesBetween(stored.key, serviceKey) === null ? `El tono de este servicio (${serviceKey}) no es del mismo modo que el de la canción; se muestra el tono base.` : undefined) : undefined
  return { query, stored, lyrics: result.lyrics, service: result.service && !preferred, preferred, hasChords, online, unusable }
}
