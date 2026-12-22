import { slotText, timeText } from './service-ui'
import { todayIn } from './dates'
import { specialName } from './service-title'
import type { Service } from './model'

const songsText = (count: number) => (count === 0 ? 'Setlist sin preparar' : `${count} ${count === 1 ? 'canción' : 'canciones'} en el setlist`)

export const NO_TOPIC = 'Sin tema'
export type Person = { role: 'Dirige' | 'Predica'; name: string }
export type Summary = { headline: string; topic: string; people: Person[]; turn?: string; when: string; songs: string | null }

/**
 * Los datos de la tarjeta de un servicio; `access` (solo de un integrante) dice en qué participa:
 * - `headline`: el nombre especial o, sin él, el tema (o «Sin tema») para quien ve la predicación. Nunca la fecha, que la tarjeta ya
 *   muestra, ni una persona; vacío si no hay nada que encabezar.
 * - `topic`: el tema cuando el nombre especial ocupa el encabezado.
 * - `people`: quién dirige, para cualquiera que vea el servicio, y quién predica: a quien edita también le dice que falta; a un integrante, solo si hay alguien y puede saberlo.
 * - `songs`: el setlist de un borrador está pendiente para un integrante; publicado, solo lo ve quien participa (`null`).
 * `usesPreaching` es de la iglesia: con él, un servicio sin nada de predicación guardado también muestra que falta.
 */
export function serviceSummary(service: Service, usesPreaching = false): Summary {
  const { access } = service
  const preaching = access ? access.preaching : usesPreaching || Boolean(service.preaching)
  const pending = access && service.status === 'DRAFT'
  const songs = pending ? 'Setlist pendiente' : !access || access.praise ? songsText(service.songCount) : null
  const name = specialName(service.title)
  const topic = preaching ? service.preaching?.topic?.trim() || NO_TOPIC : ''
  const people: Person[] = [
    { role: 'Dirige' as const, name: service.director?.name ?? 'Sin asignar' },
    // Quien edita (sin `access`) ve que falta asignarlo; a un integrante solo le sale si hay alguien y la API se lo manda.
    ...(service.preaching?.preacher || (preaching && !access) ? [{ role: 'Predica' as const, name: service.preaching?.preacher?.name ?? 'Sin asignar' }] : []),
  ]
  // Un turno que ya pasó no está pendiente.
  const yours = service.date >= todayIn() ? service.yours : undefined
  const mine = [...(yours?.directs ? ['dirigir'] : []), ...(yours?.preaches ? ['predicar'] : [])].join(' y ')
  return {
    ...(mine ? { turn: `Te toca ${mine}` } : {}),
    headline: name || topic, topic: name ? topic : '', people,
    when: `${timeText(service.time)}${slotText[service.slot]}`, songs,
  }
}
