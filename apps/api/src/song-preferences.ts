import { Hono, type Context } from 'hono'
import { z } from 'zod'
import type { PrismaClient } from './generated/prisma/client.ts'
import { parseKey } from './chord-rules.js'
import { idsForChurch } from './church-version.js'
import { safeErrorCode } from './errors.js'
import { activeChurch } from './active-guard.js'
import { libraryAccess } from './lyrics.js'
import { scopeOf } from './song-scope.js'
import { requireSession, type SessionConfig, type SessionEnvironment } from './session.js'

export const NOTE_MAX = 200

/** Blank notes count as none; a key must be a tonality the transposition understands. */
const body = z.object({
  key: z.string().nullable().refine(key => key === null || parseKey(key) !== null),
  note: z.string().transform(note => note.trim() || null).nullable().refine(note => note === null || note.length <= NOTE_MAX),
}).strict()

const shape = { songId: true, key: true, note: true, updatedAt: true } as const

/**
 * The key and note each account keeps per song. Only the caller's own: no route takes a user id. Reading needs the same
 * library access as reading lyrics, since a preference is only useful next to them.
 */
export function songPreferenceRoutes(config: SessionConfig, db?: PrismaClient) {
  const routes = new Hono<SessionEnvironment>()
  const base = '/api/me/song-preferences'
  for (const path of [base, `${base}/*`]) {
    routes.use(path, requireSession(config))
    routes.use(path, async (c, next) => { await next(); c.header('Cache-Control', 'no-store') })
  }

  const guard = (event: string, handler: (c: Context<SessionEnvironment>, db: PrismaClient, userId: string) => Promise<Response>) =>
    async (c: Context<SessionEnvironment>) => {
      if (!db) return c.json({ error: 'Access unavailable' }, 503)
      try {
        const access = await libraryAccess(db, c.get('clerkSubject'))
        if (!access.read || !access.userId) return c.json({ error: 'Forbidden' }, 403)
        return await handler(c, db, access.userId)
      } catch (error) {
        console.error(JSON.stringify({ event, code: safeErrorCode(error) }))
        return c.json({ error: 'Access unavailable' }, 503)
      }
    }

  routes.get(base, guard('song_preferences_read_failed', async (c, db, userId) =>
    c.json(await db.songPreference.findMany({ where: { userId }, select: shape, orderBy: { updatedAt: 'asc' } }))))

  routes.put(`${base}/:songId`, guard('song_preference_write_failed', async (c, db, userId) => {
    const parsed = body.safeParse(await c.req.json().catch(() => undefined))
    if (!parsed.success) return c.json({ error: 'Invalid request' }, 400)
    // A change kept offline may still name the General song the church has since replaced: it goes to the version.
    const church = await activeChurch(db, c.get('clerkSubject'), c.req.header('X-Church-Id'))
    const songId = (await idsForChurch(db, c.get('clerkSubject'), typeof church === 'object' ? church.churchId : undefined, [c.req.param('songId')!]))[0]!
    if (!await db.song.findFirst({ where: { id: songId, ...await scopeOf(db, c.get('clerkSubject'), c.req.header('X-Church-Id')) }, select: { id: true } })) return c.json({ error: 'Not found' }, 404)
    const { key, note } = parsed.data
    if (key === null && note === null) {
      await db.songPreference.deleteMany({ where: { userId, songId } })
      return c.body(null, 204)
    }
    return c.json(await db.songPreference.upsert({ where: { userId_songId: { userId, songId } }, create: { userId, songId, key, note }, update: { key, note }, select: shape }))
  }))

  return routes
}
