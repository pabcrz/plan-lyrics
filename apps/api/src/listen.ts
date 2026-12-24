import { Hono } from 'hono'
import { guarded } from './active-guard.js'
import type { PrismaClient } from './generated/prisma/client.ts'
import { requireSession, type SessionConfig, type SessionEnvironment } from './session.js'

/** Comma-separated YouTube video ids; YouTube takes up to 50 in one list. */
export function listenIds(value: string | undefined) {
  const ids = value?.split(',') ?? []
  return ids.length > 0 && ids.length <= 50 && ids.every(id => /^[\w-]{11}$/.test(id)) ? ids : null
}

/**
 * YouTube makes an unlisted temporary list out of some videos and redirects to it. YouTube Music cannot make one but
 * opens that same list, and a browser cannot read the redirect of another site: that is why the server asks for it.
 * `null` when YouTube does not answer with a list; the log says why (a refusal, a timeout), without the full address.
 */
export async function youtubeList(ids: string[], fetcher: (url: string, init: RequestInit) => Promise<Response> = fetch) {
  try {
    const response = await fetcher(`https://www.youtube.com/watch_videos?video_ids=${ids.join(',')}`, { redirect: 'manual', signal: AbortSignal.timeout(5000) })
    const target = response.headers.get('Location')
    const location = target ? new URL(target) : null
    const list = location?.searchParams.get('list') ?? ''
    if (location?.hostname === 'www.youtube.com' && /^[\w-]{10,64}$/.test(list)) return list
    console.error(JSON.stringify({ event: 'youtube_list_unavailable', status: response.status, host: location?.hostname ?? null }))
  } catch (error) {
    console.error(JSON.stringify({ event: 'youtube_list_unavailable', reason: error instanceof Error ? error.name : 'unknown' }))
  }
  return null
}

export function listenRoutes(config: SessionConfig, db: PrismaClient | undefined) {
  const routes = new Hono<SessionEnvironment>()
  routes.get('/api/youtube-list', requireSession(config), guarded(db, 'youtube_list_failed', async (c) => {
    const ids = listenIds(c.req.query('ids'))
    if (!ids) return c.json({ error: 'Invalid request' }, 400)
    const list = await youtubeList(ids)
    c.header('Cache-Control', 'no-store')
    return list ? c.json({ list }) : c.json({ error: 'List unavailable' }, 502)
  }))
  return routes
}
