import type { Context } from 'hono'

/**
 * Chat apps (WhatsApp, Telegram...) build a link's preview from its HTML and never run the web app, so for them
 * `vercel.json` sends the shared addresses here. People keep getting the app.
 */
const escape = (text: string) => text.replace(/[&<>"]/g, char => `&#${char.charCodeAt(0)};`)
const longDay = new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

/** `2026-11-22` → «domingo 22 de noviembre», with the slot when the day has two services. */
export const previewDay = (date: string, slot = 'SINGLE') =>
  `${longDay.format(new Date(`${date}T00:00:00Z`)).replace(',', '')}${slot === 'MORNING' ? ' (mañana)' : slot === 'AFTERNOON' ? ' (tarde)' : ''}`

type Shown = {
  date: string; slot: string; name?: string; director?: string
  setlist?: Array<{ kind: string; title?: string }>
  preaching?: { topic?: string; passages?: string[]; preacher?: string } | null
}
const KINDS: Record<string, string> = { PRAISE: 'Alabanza', PREACHING: 'Predicación', FULL: 'Servicio', CONGREGATION: 'Alabanza', MINISTRY: 'Ministerio', CUSTOM: 'Servicio' }
const monthName = new Intl.DateTimeFormat('es-MX', { month: 'long', timeZone: 'UTC' })
const shortDay = new Intl.DateTimeFormat('es-MX', { weekday: 'short', timeZone: 'UTC' })
const at = (date: string) => new Date(`${date}T00:00:00Z`)
// Chat apps cut a long description: only the first songs or dates are named.
const SONGS = 3
const DATES = 4

const songsOf = (service: Shown) => (service.setlist ?? []).flatMap(entry => entry.kind === 'SONG' && entry.title ? [entry.title] : [])
const sermon = ({ preaching }: Shown) => {
  const passages = preaching?.passages?.join(', ') ?? ''
  return preaching?.topic ? `${preaching.topic}${passages ? ` (${passages})` : ''}` : passages
}
/** One service: the topic, who preaches or directs and the first songs. */
function oneService(service: Shown) {
  const songs = songsOf(service)
  const more = songs.length > SONGS ? ` y ${songs.length - SONGS} más` : ''
  return [
    sermon(service),
    service.preaching?.preacher && `Predica ${service.preaching.preacher}`,
    service.director && `Dirige ${service.director}`,
    songs.slice(0, SONGS).join(', ') + more,
  ]
}
/** One date of a roster: «dom 13: Gálatas 1, Arely». */
function rosterLine(service: Shown, both: boolean) {
  const songs = songsOf(service).length
  // A roster of the ministry names both; the other links, whoever the date is about.
  const who = both
    ? [service.director && `dirige ${service.director}`, service.preaching?.preacher && `predica ${service.preaching.preacher}`].filter(Boolean).join(', ')
    : service.preaching?.preacher ?? (service.director && `dirige ${service.director}`)
  const detail = [service.name, sermon(service), who].filter(Boolean).join(', ') || (songs ? `${songs} ${songs === 1 ? 'canto' : 'cantos'}` : 'por confirmar')
  return `${shortDay.format(at(service.date))} ${at(service.date).getUTCDate()}: ${detail}`
}

/** What a shared link says about itself, made only of what the link shows. `today` is the church's calendar day. */
export function linkPreview({ version, church, services }: { version: string; church: string; services: Shown[] }, today: string) {
  const kind = KINDS[version] ?? 'Servicio'
  const [first, last] = [services[0], services.at(-1)]
  if (!first || !last) return { title: kind, description: church }
  if (services.length === 1) return { title: kind === 'Alabanza' && /^alabanza/i.test(first.name ?? '') ? first.name! : `${kind} · ${first.name || previewDay(first.date, first.slot)}`, description: [first.name && previewDay(first.date, first.slot), ...oneService(first), church].filter(Boolean).join(' · ') }
  const [from, to] = [first, last].map(service => monthName.format(at(service.date)))
  // A range usually starts on the first of the month: only the dates ahead are news, unless it is all over.
  const ahead = services.filter(service => service.date >= today)
  const named = ahead.length ? ahead : services
  const rest = named.length > DATES ? [`y ${named.length - DATES} más`] : []
  return { title: `${kind} · ${from === to ? from : `${from} a ${to}`}`, description: [...named.slice(0, DATES).map(service => rosterLine(service, version === 'MINISTRY')), ...rest, church].join(' · ') }
}

export function previewPage(c: Context, title: string, description: string, status: 200 | 404 = 200) {
  const host = c.req.header('x-forwarded-host') ?? c.req.header('host') ?? new URL(c.req.url).host
  const tags = { title, description, image: `https://${host}/icons/icon-512.png`, type: 'website', site_name: 'Plan & Lyrics' }
  return c.html(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${escape(title)}</title>${Object.entries(tags).map(([name, value]) => `<meta property="og:${name}" content="${escape(value)}">`).join('')}</head><body></body></html>`, status)
}

export const unavailablePreview = (c: Context) => previewPage(c, 'Plan & Lyrics', 'Este enlace no está disponible.', 404)
