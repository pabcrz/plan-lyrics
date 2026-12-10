import type { Context } from 'hono'

/**
 * Chat apps (WhatsApp, Telegram...) build a link's preview from its HTML and never run the web app, so for them
 * `vercel.json` sends `/p/:token` and `/m/:token` here. People keep getting the app.
 */
const escape = (text: string) => text.replace(/[&<>"]/g, char => `&#${char.charCodeAt(0)};`)
const longDay = new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

/** `2026-11-22` → «domingo 22 de noviembre», with the slot when the day has two services. */
export const previewDay = (date: string, slot = 'SINGLE') =>
  `${longDay.format(new Date(`${date}T00:00:00Z`)).replace(',', '')}${slot === 'MORNING' ? ' (mañana)' : slot === 'AFTERNOON' ? ' (tarde)' : ''}`

export function previewPage(c: Context, title: string, description: string, status: 200 | 404 = 200) {
  const host = c.req.header('x-forwarded-host') ?? c.req.header('host') ?? new URL(c.req.url).host
  const tags = { title, description, image: `https://${host}/icons/icon-512.png`, type: 'website', site_name: 'Plan & Lyrics' }
  return c.html(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${escape(title)}</title>${Object.entries(tags).map(([name, value]) => `<meta property="og:${name}" content="${escape(value)}">`).join('')}</head><body></body></html>`, status)
}

export const unavailablePreview = (c: Context) => previewPage(c, 'Plan & Lyrics', 'Este enlace no está disponible.', 404)
