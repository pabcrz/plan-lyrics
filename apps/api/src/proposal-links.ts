import { idsForChurch } from './church-version.js'
import { visibleSongs } from './song-scope.js'
import { Hono } from 'hono'
import { guarded } from './active-guard.js'
import { rememberSongs } from './church-songs.js'
import type { PrismaClient } from './generated/prisma/client.ts'
import { acceptBody, newProposalLinkBody } from './proposal-rules.js'
import { todayInZone } from './service-rules.js'
import { bump, currentEntries, lockService, readSetlist } from './setlist.js'
import { MAX_ENTRIES } from './setlist-rules.js'
import { linkStatus } from './share-rules.js'
import { hashToken, newNonce, secretIsUsable, tokenFor } from './share-token.js'
import { requireSession, type SessionConfig, type SessionEnvironment } from './session.js'
import { blockedSongs } from './song-rules.js'
import { canEditLibrary } from './songs.js'

const day = (date: Date) => date.toISOString().slice(0, 10)
const dateValue = (value: string) => new Date(`${value}T00:00:00Z`)

const linkSelect = { id: true, nonce: true, serviceId: true, activeUntil: true, revokedAt: true, songIds: true, proposedAt: true, acceptedAt: true, createdAt: true, service: { select: { date: true } } } as const
type Row = { id: string; nonce: string; serviceId: string; activeUntil: Date; revokedAt: Date | null; songIds: string[]; proposedAt: Date | null; acceptedAt: Date | null; service: { date: Date } }

/** A link as editors see it: the path only while it works, and the director's proposal with the songs that still exist. */
async function present(db: PrismaClient, row: Row, secret: string | undefined, today: string) {
  const status = linkStatus({ revoked: row.revokedAt !== null, activeUntil: day(row.service.date) }, today)
  const songs = row.proposedAt ? await db.song.findMany({ where: { id: { in: row.songIds } }, select: { id: true, title: true, author: true } }) : []
  const byId = new Map(songs.map(song => [song.id, song]))
  const kept = row.songIds.flatMap(id => byId.get(id) ?? [])
  return {
    id: row.id, serviceId: row.serviceId, date: day(row.service.date), status,
    path: status === 'ACTIVE' && secretIsUsable(secret) ? `/p/${tokenFor(secret, row.nonce)}` : null,
    proposal: row.proposedAt ? { state: row.acceptedAt ? 'ACCEPTED' : 'SENT', sentAt: row.proposedAt.toISOString(), songs: kept, missing: row.songIds.length - kept.length } : null,
  }
}

/**
 * Management of proposal links and the review of what a director sends. Only whoever edits services uses them, always in
 * the caller's active church. The accept is the only thing that writes the setlist: one transaction under the service lock.
 */
export function proposalLinkRoutes(config: SessionConfig, db: PrismaClient | undefined, now: () => Date, secret: string | undefined) {
  const routes = new Hono<SessionEnvironment>()
  for (const path of ['/api/proposal-links', '/api/proposal-links/*']) {
    routes.use(path, requireSession(config))
    routes.use(path, async (c, next) => { await next(); c.header('Cache-Control', 'no-store') })
  }

  routes.get('/api/proposal-links', guarded(db, 'proposal_links_list_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const serviceId = c.req.query('serviceId')
    if (!serviceId) return c.json({ error: 'Invalid request' }, 400)
    const rows = await db.proposalLink.findMany({ where: { churchId: church.churchId, serviceId }, orderBy: { createdAt: 'desc' }, take: 50, select: linkSelect })
    const today = todayInZone(now())
    return c.json(await Promise.all(rows.map(row => present(db, row, secret, today))))
  }))

  routes.post('/api/proposal-links', guarded(db, 'proposal_link_creation_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    if (!secretIsUsable(secret)) return c.json({ error: 'Sharing unavailable' }, 503)
    const body = newProposalLinkBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const service = await db.service.findFirst({ where: { id: body.data.serviceId, churchId: church.churchId, status: { not: 'CANCELLED' } }, select: { id: true, date: true } })
    if (!service) return c.json({ error: 'Not found' }, 404)
    const today = todayInZone(now())
    // A link that would be born expired is of no use.
    if (day(service.date) < today) return c.json({ error: 'Service in the past' }, 400)
    const nonce = newNonce()
    const created = await db.proposalLink.create({
      data: { churchId: church.churchId, serviceId: service.id, nonce, tokenHash: hashToken(tokenFor(secret, nonce)), activeUntil: dateValue(day(service.date)) },
      select: linkSelect,
    })
    return c.json(await present(db, created, secret, today), 201)
  }))

  routes.post('/api/proposal-links/:id/revoke', guarded(db, 'proposal_link_revoke_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const id = c.req.param('id') ?? ''
    const today = todayInZone(now())
    const changed = await db.proposalLink.updateMany({ where: { id, churchId: church.churchId, revokedAt: null, service: { date: { gte: dateValue(today) } } }, data: { revokedAt: now() } })
    const row = await db.proposalLink.findFirst({ where: { id, churchId: church.churchId }, select: linkSelect })
    if (!row) return c.json({ error: 'Not found' }, 404)
    if (changed.count === 0) return c.json({ error: 'Link inactive' }, 409)
    return c.json(await present(db, row, secret, today))
  }))

  // The editor confirms the final list. Only the repetition rule is checked again (the notice for new songs was the director's);
  // a revoked or expired link can still be accepted, because what was sent is already there to review.
  routes.post('/api/proposal-links/:id/accept', guarded(db, 'proposal_accept_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const body = acceptBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const id = c.req.param('id') ?? ''
    const { sentAt } = body.data
    const songIds = await idsForChurch(db, c.get('clerkSubject'), church.churchId, body.data.songIds)
    const result = await db.$transaction(async tx => {
      const link = await tx.proposalLink.findFirst({ where: { id, churchId: church.churchId }, select: { serviceId: true } })
      if (!link || !await lockService(tx, church.churchId, link.serviceId)) return { kind: 'missing' as const }
      const live = await tx.proposalLink.findUniqueOrThrow({ where: { id }, select: { proposedAt: true, acceptedAt: true, service: { select: { status: true } } } })
      if (live.service.status === 'CANCELLED') return { kind: 'missing' as const }
      if (live.acceptedAt) return { kind: 'closed' as const }
      if (!live.proposedAt) return { kind: 'unsent' as const }
      // The editor reviewed one version of the proposal; if the director replaced it since, nothing is accepted.
      if (live.proposedAt.toISOString() !== sentAt) return { kind: 'changed' as const }
      if (await tx.song.count({ where: { id: { in: songIds }, ...visibleSongs(church.churchId) } }) !== songIds.length) return { kind: 'song' as const }
      const entries = await currentEntries(tx, link.serviceId)
      const present = new Set(entries.map(entry => entry.songId))
      const added = songIds.filter(songId => !present.has(songId))
      if (entries.length + added.length > MAX_ENTRIES) return { kind: 'full' as const }
      const blocked = await blockedSongs(tx, church, link.serviceId, added)
      if (blocked.size > 0) return { kind: 'rule' as const, blocked: added.filter(songId => blocked.has(songId)).map(songId => ({ songId, date: blocked.get(songId)! })) }
      // Accepting ends the director's part: the link stops working. Further changes need a new one.
      const claimed = await tx.proposalLink.updateMany({ where: { id, acceptedAt: null }, data: { acceptedAt: now(), revokedAt: now() } })
      if (claimed.count === 0) return { kind: 'closed' as const }
      if (added.length > 0) {
        await tx.setlistEntry.createMany({ data: added.map((songId, index) => ({ serviceId: link.serviceId, position: entries.length + index, songId })) })
        await bump(tx, link.serviceId)
      }
      await rememberSongs(tx, church.churchId, songIds)
      return { kind: 'ok' as const, serviceId: link.serviceId }
    })
    if (result.kind === 'missing') return c.json({ error: 'Not found' }, 404)
    if (result.kind === 'song') return c.json({ error: 'Invalid request' }, 400)
    if (result.kind === 'closed') return c.json({ error: 'Proposal closed' }, 409)
    if (result.kind === 'changed') return c.json({ error: 'Proposal changed' }, 409)
    if (result.kind === 'unsent') return c.json({ error: 'No proposal' }, 409)
    if (result.kind === 'full') return c.json({ error: 'Setlist full' }, 409)
    if (result.kind === 'rule') return c.json({ error: 'Song rules', blocked: result.blocked }, 409)
    const setlist = await readSetlist(db, church, result.serviceId, await canEditLibrary(db, c.get('clerkSubject')))
    return setlist ? c.json(setlist) : c.json({ error: 'Not found' }, 404)
  }))
  return routes
}
