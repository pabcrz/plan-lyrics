import { slotText, timeText } from './service-ui'
import { specialName } from './service-title'
import type { Service } from './model'

/** Qué mira cada quien: quien administra o edita ve todo; quien solo toca o dirige ve la alabanza; quien solo predica ve la predicación. */
export type Profile = 'full' | 'worship' | 'preacher'

const songsText = (count: number) => (count === 0 ? 'Setlist sin preparar' : `${count} ${count === 1 ? 'canción' : 'canciones'} en el setlist`)

export const NO_TOPIC = 'Sin tema'
export type Person = { role: 'Dirige' | 'Predica'; name: string }
export type Summary = { headline: string; topic: string; people: Person[]; when: string; songs: string | null }

/**
 * Los datos de la tarjeta de un servicio, según el perfil de quien mira (`songs` es null cuando el setlist no le toca):
 * - `headline`: el nombre especial o, sin él, el tema (o «Sin tema») para quien ve la predicación. Nunca la fecha, que la tarjeta ya
 *   muestra, ni una persona; vacío si no hay nada que encabezar.
 * - `topic`: el tema cuando el nombre especial ocupa el encabezado.
 * - `people`: quién hace qué, solo del lado que le toca.
 * `usesPreaching` es de la iglesia: con él, un servicio sin nada de predicación guardado también muestra que falta.
 */
export function serviceSummary(service: Service, viewer: Profile, usesPreaching = false): Summary {
  // Para un integrante manda lo que hace en este servicio, no su perfil de costumbre.
  const { access } = service
  const profile: Profile = !access ? viewer : access.praise && access.preaching ? 'full' : access.praise ? 'worship' : 'preacher'
  const praise = profile !== 'preacher'
  const preaching = profile === 'preacher' || (profile === 'full' && (usesPreaching || Boolean(service.preaching)))
  const name = specialName(service.title)
  const topic = preaching ? service.preaching?.topic?.trim() || NO_TOPIC : ''
  const people: Person[] = [
    ...(praise ? [{ role: 'Dirige' as const, name: service.director?.name ?? 'Sin asignar' }] : []),
    ...(preaching ? [{ role: 'Predica' as const, name: service.preaching?.preacher?.name ?? 'Sin asignar' }] : []),
  ]
  return {
    headline: name || topic, topic: name ? topic : '', people,
    when: `${timeText(service.time)}${slotText[service.slot]}`, songs: praise ? songsText(service.songCount) : null,
  }
}
