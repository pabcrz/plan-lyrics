import { visibleSongs } from './song-scope.js'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { safeErrorCode } from './errors.js'
import { previewDay, previewPage, unavailablePreview } from './link-preview.js'
import type { PrismaClient } from './generated/prisma/client.ts'
import { tellEditors, type PushSender } from './push.js'
import { sendBody, tooSoon } from './proposal-rules.js'
import { createLimiter, type Limiter } from './rate-limit.js'
import { todayInZone } from './service-rules.js'
import { clientKey, privateHeaders } from './share-view.js'
import { hashToken, isTokenShape } from './share-token.js'
import { blockedDetail } from './song-rules.js'

/** What one link accepts: more sends than this and the link answers 429. */
export const MAX_SENDS = 20
const day = (date: Date) => date.toISOString().slice(0, 10)
const notFound = { error: 'Not found' }

/**
 * The public side of a proposal link, for a worship director without an account. It shows the songs a service can use
 * and takes one proposal at a time; it never writes the setlist. A token that does not exist, is expired, was revoked or
 * belongs to a cancelled service answers the same `404`. Every answer is private, and the rules are checked here on the
 * server, not by the page.
 */
export function publicProposalRoutes(db: PrismaClient | undefined, now: () => Date, limiter: Limiter = createLimiter({ limit: 120, windowMs: 60_000 }), trustClientIpHeaders = false, push?: PushSender) {
  const routes = new Hono()
  routes.use('/api/public/proposals/*', privateHeaders)

  const open = async (db: PrismaClient, token: string) => {
    if (!isTokenShape(token)) return null
    const row = await db.proposalLink.findUnique({
      where: { tokenHash: hashToken(token) },
      select: {
        id: true, churchId: true, serviceId: true, activeUntil: true, revokedAt: true, songIds: true, proposedAt: true, submissions: true, acceptedAt: true,
        service: { select: { title: true, date: true, slot: true, status: true, director: { select: { person: { select: { name: true } } } } } },
        church: { select: { name: true, songRepeatUnit: true, songRepeatAmount: true, newSongLeadWeeks: true } },
      },
    })
    const today = todayInZone(now())
    return !row || row.revokedAt || day(row.service.date) < today || row.service.status === 'CANCELLED' ? null : { row, today }
  }
  type Open = NonNullable<Awaited<ReturnType<typeof open>>>

  /** Each visible song with what the rules say for this service, today. Hidden songs never get here. */
  const judge = async (db: PrismaClient, { row, today }: Open) => {
    const songs = await db.song.findMany({ where: { visibleToCongregation: true, churches: { some: { churchId: row.churchId } }, ...visibleSongs(row.churchId) }, select: { id: true, title: true, author: true, churches: { where: { churchId: row.churchId }, select: { isNew: true } } } })
    const rule = row.church.songRepeatUnit && row.church.songRepeatAmount ? { unit: row.church.songRepeatUnit, amount: row.church.songRepeatAmount } : null
    const repeats = await blockedDetail(db, { churchId: row.churchId, songRepeat: rule }, row.serviceId, songs.map(song => song.id))
    const serviceDate = day(row.service.date)
    return songs.map(song => {
      const hit = repeats.get(song.id)
      const lastUsed = hit?.date
      const availableFrom = tooSoon(row.church.newSongLeadWeeks, song.churches[0]?.isNew ?? false, today, serviceDate)
      const verdict: { reason: 'REPEAT' | 'TOO_SOON' | null; date: string | null; freeFrom?: string } = lastUsed ? { reason: 'REPEAT', date: lastUsed, ...(hit?.freeFrom ? { freeFrom: hit.freeFrom } : {}) } : availableFrom ? { reason: 'TOO_SOON', date: availableFrom } : { reason: null, date: null }
      return { id: song.id, title: song.title, author: song.author, ...verdict }
    })
  }

  const present = (found: Open, judged: Awaited<ReturnType<typeof judge>>) => {
    const { row } = found
    const known = new Set(judged.map(song => song.id))
    return {
      church: row.church.name,
      service: { title: row.service.title, date: day(row.service.date), slot: row.service.slot },
      state: row.acceptedAt ? 'ACCEPTED' : row.proposedAt ? 'SENT' : 'OPEN',
      sent: row.songIds.filter(id => known.has(id)),
      songs: judged.map(({ id, title, author, reason, date, freeFrom }) => ({
        id, title, author,
        ...(reason === 'REPEAT' ? { status: 'BLOCKED', lastUsed: date, ...(freeFrom ? { freeFrom } : {}) } : reason === 'TOO_SOON' ? { status: 'TOO_SOON', availableFrom: date } : { status: 'AVAILABLE' }),
      })).sort((a, b) => a.title.localeCompare(b.title, 'es')),
    }
  }

  routes.use('/p/:token', privateHeaders)
  routes.get('/p/:token', async c => {
    if (!limiter(clientKey(c, trustClientIpHeaders))) { c.header('Retry-After', '60'); return c.json({ error: 'Too many requests' }, 429) }
    if (!db) return c.json({ error: 'Access unavailable' }, 503)
    try {
      const found = await open(db, c.req.param('token'))
      if (!found) return unavailablePreview(c)
      const { service, church } = found.row
      const director = service.director?.person.name
      return previewPage(c, `Propuesta de cantos · ${previewDay(day(service.date), service.slot)}`, [director && `Dirige ${director}`, church.name].filter(Boolean).join(' · '))
    } catch (error) {
      console.error(JSON.stringify({ event: 'proposal_preview_failed', code: safeErrorCode(error) }))
      return c.json({ error: 'Access unavailable' }, 503)
    }
  })

  routes.get('/api/public/proposals/:token', async c => {
    if (!limiter(clientKey(c, trustClientIpHeaders))) { c.header('Retry-After', '60'); return c.json({ error: 'Too many requests' }, 429) }
    if (!db) return c.json({ error: 'Access unavailable' }, 503)
    try {
      const found = await open(db, c.req.param('token'))
      return found ? c.json(present(found, await judge(db, found))) : c.json(notFound, 404)
    } catch (error) {
      console.error(JSON.stringify({ event: 'public_proposal_failed', code: safeErrorCode(error) }))
      return c.json({ error: 'Access unavailable' }, 503)
    }
  })

  // Replaces the live proposal. All or nothing: a song the rules refuse (or one that is not there) refuses the whole send.
  // Up to MAX_ENTRIES ids of 64 characters fit well under 8 KiB; anything bigger is refused before it is read.
  routes.put('/api/public/proposals/:token', bodyLimit({ maxSize: 8 * 1024, onError: c => c.json({ error: 'Payload too large' }, 413) }), async c => {
    if (!limiter(clientKey(c, trustClientIpHeaders))) { c.header('Retry-After', '60'); return c.json({ error: 'Too many requests' }, 429) }
    if (!db) return c.json({ error: 'Access unavailable' }, 503)
    const body = sendBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    try {
      const found = await open(db, c.req.param('token'))
      if (!found) return c.json(notFound, 404)
      if (found.row.acceptedAt) return c.json({ error: 'Proposal closed' }, 409)
      if (found.row.submissions >= MAX_SENDS) return c.json({ error: 'Too many sends' }, 429)
      const judged = await judge(db, found)
      const byId = new Map(judged.map(song => [song.id, song]))
      const blocked: Array<{ songId: string; reason: 'REPEAT' | 'TOO_SOON' | 'UNKNOWN'; date?: string }> = []
      for (const songId of body.data.songIds) {
        const song = byId.get(songId)
        if (!song) blocked.push({ songId, reason: 'UNKNOWN' })
        else if (song.reason) blocked.push({ songId, reason: song.reason, date: song.date! })
      }
      if (blocked.length > 0) return c.json({ error: 'Song rules', blocked }, 409)
      const saved = await db.proposalLink.updateMany({
        where: { id: found.row.id, acceptedAt: null, submissions: { lt: MAX_SENDS } },
        data: { songIds: body.data.songIds, proposedAt: now(), submissions: { increment: 1 } },
      })
      if (saved.count === 0) return c.json({ error: 'Proposal closed' }, 409)
      await tellEditors(db, push, found.row.churchId, found.row.serviceId, day(found.row.service.date))
      const fresh = await open(db, c.req.param('token'))
      return fresh ? c.json(present(fresh, judged)) : c.json(notFound, 404)
    } catch (error) {
      console.error(JSON.stringify({ event: 'public_proposal_send_failed', code: safeErrorCode(error) }))
      return c.json({ error: 'Access unavailable' }, 503)
    }
  })
  return routes
}
