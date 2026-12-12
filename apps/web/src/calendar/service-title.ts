import { formatLongDay } from './dates'
import type { Slot } from './model'

/**
 * Sin nombre especial, el de un servicio se genera solo con la fecha: «Viernes 27» (con dos servicios el domingo, «Domingo 29 mañana»). No lleva a nadie:
 * quién dirige, quién predica y el tema se muestran aparte y según quién mira (ver `service-summary.ts`), así que el nombre nunca queda viejo.
 */
export function serviceTitle({ date, slot = 'SINGLE' }: { date: string; slot?: Slot }): string {
  const day = new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`))
  const label = day.charAt(0).toUpperCase() + day.slice(1)
  return `${label}${slot === 'MORNING' ? ' mañana' : slot === 'AFTERNOON' ? ' tarde' : ''}`
}

// shortcut: «Viernes 27 - Jairo» es un formato generado anterior, así que un nombre escrito con esa forma también se oculta; si estorba, guardar el nombre especial en su propio campo.
const GENERATED = /^(domingo|lunes|martes|miércoles|jueves|viernes|sábado) \d{1,2}( mañana| tarde)?( - \S+)?$/i

/** El nombre que alguien escribió para un servicio («Santa Cena»); vacío si el título es uno generado. */
export const specialName = (title: string) => (GENERATED.test(title) ? '' : title)

/** «Domingo 13 de diciembre»: el título de una pantalla cuando no hay nombre especial ni tema que mostrar. */
export function longDayTitle(date: string) {
  const day = formatLongDay(date).replace(',', '')
  return day.charAt(0).toUpperCase() + day.slice(1)
}
