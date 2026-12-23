import { Hono } from 'hono'
import { guarded } from './active-guard.js'
import type { PrismaClient } from './generated/prisma/client.ts'
import { proposalServiceBody, seenBody, unseen } from './proposal-rules.js'
import { todayInZone } from './service-rules.js'
import { linkStatus } from './share-rules.js'
import { hashToken, newNonce, secretIsUsable, tokenFor } from './share-token.js'
import { requireSession, type SessionConfig, type SessionEnvironment } from './session.js'

const day = (date: Date) => date.toISOString().slice(0, 10)
const dateValue = (value: string) => new Date(`${value}T00:00:00Z`)

const linkSelect = { id: true, nonce: true, serviceId: true, revokedAt: true, proposedAt: true, seenAt: true, service: { select: { date: true } } } as const
type Row = { id: string; nonce: string; serviceId: string; revokedAt: Date | null; proposedAt: Date | null; seenAt: Date | null; service: { date: Date } }

/** A link as editors see it: the path only while it works, when the director last sent their list and whether an editor still has to see it. */
function present(row: Row, secret: string | undefined, today: string) {
  const status = linkStatus({ revoked: row.revokedAt !== null, activeUntil: day(row.service.date) }, today)
  return {
    id: row.id, serviceId: row.serviceId, date: day(row.service.date), status,
    path: status === 'ACTIVE' && secretIsUsable(secret) ? `/p/${tokenFor(secret, row.nonce)}` : null,
    sentAt: row.proposedAt?.toISOString() ?? null, unseen: unseen(row),
  }
}

/**
 * Management of the links a director edits the draft setlist with. Only whoever edits services uses them, always in the
 * caller's active church. What the director sends is written by the public route (`proposal-view.ts`).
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
    return c.json(rows.map(row => present(row, secret, today)))
  }))

  routes.post('/api/proposal-links', guarded(db, 'proposal_link_creation_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    if (!secretIsUsable(secret)) return c.json({ error: 'Sharing unavailable' }, 503)
    const body = proposalServiceBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const service = await db.service.findFirst({ where: { id: body.data.serviceId, churchId: church.churchId, status: { not: 'CANCELLED' } }, select: { id: true, date: true, status: true } })
    if (!service) return c.json({ error: 'Not found' }, 404)
    const today = todayInZone(now())
    // A link that would be born expired, or unable to change anything, is of no use.
    if (day(service.date) < today) return c.json({ error: 'Service in the past' }, 400)
    if (service.status !== 'DRAFT') return c.json({ error: 'Service published' }, 409)
    const nonce = newNonce()
    const created = await db.proposalLink.create({
      data: { churchId: church.churchId, serviceId: service.id, nonce, tokenHash: hashToken(tokenFor(secret, nonce)), activeUntil: dateValue(day(service.date)) },
      select: linkSelect,
    })
    return c.json(present(created, secret, today), 201)
  }))

  // An editor saw the list the director sent: the notice goes away until the next send.
  routes.post('/api/proposal-links/seen', guarded(db, 'proposal_seen_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const body = seenBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    await db.proposalLink.updateMany({ where: { churchId: church.churchId, serviceId: body.data.serviceId, proposedAt: { lte: new Date(body.data.sentAt) } }, data: { seenAt: now() } })
    return c.body(null, 204)
  }))

  routes.post('/api/proposal-links/:id/revoke', guarded(db, 'proposal_link_revoke_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const id = c.req.param('id') ?? ''
    const today = todayInZone(now())
    const changed = await db.proposalLink.updateMany({ where: { id, churchId: church.churchId, revokedAt: null, service: { date: { gte: dateValue(today) } } }, data: { revokedAt: now() } })
    const row = await db.proposalLink.findFirst({ where: { id, churchId: church.churchId }, select: linkSelect })
    if (!row) return c.json({ error: 'Not found' }, 404)
    if (changed.count === 0) return c.json({ error: 'Link inactive' }, 409)
    return c.json(present(row, secret, today))
  }))
  return routes
}
