import { Hono } from 'hono'
import { sendNotification } from 'web-push'
import { z } from 'zod'
import { guarded } from './active-guard.js'
import { safeErrorCode } from './errors.js'
import { Prisma, type PrismaClient } from './generated/prisma/client.ts'
import { dayName, duty, isPushEndpoint, listOf, notices, type Snapshot } from './notice-rules.js'
import { todayInZone } from './service-rules.js'
import { requireSession, type SessionConfig, type SessionEnvironment } from './session.js'
import { lockService, type Tx } from './setlist.js'

type Subscription = { endpoint: string; p256dh: string; auth: string }
/** Port to the browsers' push services. `gone`: the subscription no longer exists and is deleted. */
export type PushSender = { publicKey: string; send: (to: Subscription, payload: string) => Promise<'ok' | 'gone' | 'failed'> }

export function pushSenderFromEnv(publicKey?: string, privateKey?: string, subject?: string): PushSender | undefined {
  if (!publicKey?.trim() || !privateKey?.trim() || !subject?.trim()) return undefined
  const vapidDetails = { publicKey: publicKey.trim(), privateKey: privateKey.trim(), subject: subject.trim() }
  return {
    publicKey: vapidDetails.publicKey,
    send: async ({ endpoint, p256dh, auth }, payload) => {
      try {
        // A day of TTL: a notice that arrives later than that is old news.
        await sendNotification({ endpoint, keys: { p256dh, auth } }, payload, { vapidDetails, TTL: 86_400, timeout: 8_000 })
        return 'ok'
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode
        if (status === 404 || status === 410) return 'gone'
        // Never the endpoint: it is enough to send that browser anything.
        console.error(JSON.stringify({ event: 'push_send_failed', status: status ?? null }))
        return 'failed'
      }
    },
  }
}

/** Sends one payload to every browser given, forgetting the ones that no longer exist. */
async function deliver(db: PrismaClient, push: PushSender, to: Subscription[], payload: string) {
  return Promise.all(to.map(async subscription => {
    const outcome = await push.send(subscription, payload)
    // The notice may already be recorded as told: a failed cleanup must not fail the request.
    if (outcome === 'gone') await db.pushSubscription.deleteMany({ where: { endpoint: subscription.endpoint } }).catch(error => console.error(JSON.stringify({ event: 'push_cleanup_failed', code: safeErrorCode(error) })))
    return outcome
  }))
}

const noticeUrl = (serviceId: string, churchId: string) => `/servicios/${serviceId}?iglesia=${churchId}`

/** Tells the church's editors and administrators that a director sent their list. Never throws: the draft is already saved. */
export async function tellEditors(db: PrismaClient, push: PushSender | undefined, churchId: string, serviceId: string, date: string) {
  if (!push) return
  try {
    const to = await db.pushSubscription.findMany({
      where: { user: { memberships: { some: { churchId, role: { in: ['ADMIN', 'EDITOR'] } } } } },
      select: { endpoint: true, p256dh: true, auth: true },
    })
    await deliver(db, push, to, JSON.stringify({ body: `${dayName(date)}: llegó la lista de quien dirige. Ya está en el borrador`, url: noticeUrl(serviceId, churchId) }))
  } catch (error) {
    console.error(JSON.stringify({ event: 'proposal_notice_failed', code: safeErrorCode(error) }))
  }
}

/** Tells the platform owner something, unless they did it themselves. Never throws: what it tells about is already saved. */
export async function tellOwner(db: PrismaClient, push: PushSender | undefined, byUserId: string, body: string, url: string) {
  if (!push) return
  try {
    const to = await db.pushSubscription.findMany({ where: { userId: { not: byUserId }, user: { ownership: { isNot: null } } }, select: { endpoint: true, p256dh: true, auth: true } })
    await deliver(db, push, to, JSON.stringify({ body, url }))
  } catch (error) {
    console.error(JSON.stringify({ event: 'owner_notice_failed', code: safeErrorCode(error) }))
  }
}

/** Tells the church's editors and administrators what was decided on their song. Never throws: the decision is already saved. */
export async function tellChurch(db: PrismaClient, push: PushSender | undefined, churchId: string, byUserId: string, body: string, songId: string) {
  if (!push) return
  try {
    const to = await db.pushSubscription.findMany({
      where: { userId: { not: byUserId }, user: { memberships: { some: { churchId, role: { in: ['ADMIN', 'EDITOR'] } } } } },
      select: { endpoint: true, p256dh: true, auth: true },
    })
    await deliver(db, push, to, JSON.stringify({ body, url: `/canciones/${songId}/letra?iglesia=${churchId}` }))
  } catch (error) {
    console.error(JSON.stringify({ event: 'decision_notice_failed', code: safeErrorCode(error) }))
  }
}

const subscriptionBody = z.object({
  endpoint: z.string().max(1000).refine(isPushEndpoint),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
})
const endpointBody = z.object({ endpoint: z.string().min(1).max(1000) })

/** The service as a notice sees it, what was last told, and what pressing the button would do. */
async function readNotice(db: Tx, churchId: string, serviceId: string, today: string) {
  const service = await db.service.findFirst({
    where: { id: serviceId, churchId },
    select: {
      date: true, status: true, notified: true, directorId: true,
      church: { select: { usesPreaching: true } }, preaching: { select: { preacherId: true } },
      setlist: { orderBy: { position: 'asc' }, select: { songId: true, moment: true, momentId: true, key: true, link: true, arrangement: true } },
      assignments: { where: { personId: { not: null } }, select: { personId: true, roleName: true } },
    },
  })
  if (!service) return null
  const roles = new Map<string, string[]>(service.directorId ? [[service.directorId, []]] : [])
  for (const { personId, roleName } of service.assignments) roles.set(personId!, [...(roles.get(personId!) ?? []), roleName])
  const now: Snapshot = { ...listOf(service.setlist), team: Object.fromEntries([...roles].map(([id, held]) => [id, duty(id === service.directorId, held)])) }
  const date = service.date.toISOString().slice(0, 10)
  const told = service.notified as Snapshot | null
  // Past services are published without telling anyone.
  const messages = date < today ? new Map<string, string>() : notices(date, told, now)
  const open = service.status === 'DRAFT' || service.status === 'PUBLISHED'
  const pending = !open ? null : service.status === 'DRAFT' ? 'publish' as const : messages.size === 0 ? null : told ? 'changes' as const : 'first' as const
  const preacherId = service.church.usesPreaching ? service.preaching?.preacherId ?? null : null
  return { pending, now, messages, preacherId }
}

export function pushRoutes(config: SessionConfig, db: PrismaClient | undefined, now: () => Date, push?: PushSender) {
  const routes = new Hono<SessionEnvironment>()
  for (const path of ['/api/push/key', '/api/me/push-subscription', '/api/services/:serviceId/notice']) {
    routes.use(path, requireSession(config))
    routes.use(path, async (c, next) => { await next(); c.header('Cache-Control', 'no-store') })
  }

  routes.get('/api/push/key', c => push ? c.json({ key: push.publicKey }) : c.json({ error: 'Notices unavailable' }, 503))

  routes.put('/api/me/push-subscription', async c => {
    if (!db) return c.json({ error: 'Access unavailable' }, 503)
    const body = subscriptionBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    try {
      const user = await db.user.findUnique({ where: { clerkSubject: c.get('clerkSubject') }, select: { id: true } })
      if (!user) return c.json({ error: 'Not found' }, 404)
      const { endpoint, keys } = body.data
      await db.pushSubscription.upsert({ where: { endpoint }, create: { endpoint, userId: user.id, ...keys }, update: { userId: user.id, ...keys } })
      return c.body(null, 204)
    } catch (error) {
      console.error(JSON.stringify({ event: 'push_subscribe_failed', code: safeErrorCode(error) }))
      return c.json({ error: 'Access unavailable' }, 503)
    }
  })

  routes.delete('/api/me/push-subscription', async c => {
    if (!db) return c.json({ error: 'Access unavailable' }, 503)
    const body = endpointBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    try {
      await db.pushSubscription.deleteMany({ where: { endpoint: body.data.endpoint, user: { clerkSubject: c.get('clerkSubject') } } })
      return c.body(null, 204)
    } catch (error) {
      console.error(JSON.stringify({ event: 'push_unsubscribe_failed', code: safeErrorCode(error) }))
      return c.json({ error: 'Access unavailable' }, 503)
    }
  })

  routes.get('/api/services/:serviceId/notice', guarded(db, 'notice_read_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const notice = await db.$transaction(tx => readNotice(tx, church.churchId, c.req.param('serviceId')!, todayInZone(now())))
    return notice ? c.json({ pending: notice.pending }) : c.json({ error: 'Not found' }, 404)
  }))

  // Publishes a draft and tells whoever has something new to know. Only ever on request.
  routes.post('/api/services/:serviceId/notice', guarded(db, 'notice_send_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const serviceId = c.req.param('serviceId')!
    // The service stays locked while the snapshot is saved, so a double tap does not tell anyone twice. The recipients
    // are read in the same transaction: if that fails, nothing is recorded as told and the button can be pressed again.
    const notice = await db.$transaction(async tx => {
      if (!await lockService(tx, church.churchId, serviceId)) return null
      const read = await readNotice(tx, church.churchId, serviceId, todayInZone(now()))
      if (!read?.pending) return { messages: new Map<string, string>(), people: [], team: {} as Record<string, string>, preacherId: null }
      const people = await tx.churchPerson.findMany({
        where: { churchId: church.churchId, personId: { in: [...read.messages.keys()] } },
        select: { personId: true, person: { select: { name: true, user: { select: { pushSubscriptions: { select: { endpoint: true, p256dh: true, auth: true } } } } } } },
        orderBy: { person: { name: 'asc' } },
      })
      await tx.service.update({ where: { id: serviceId }, data: { status: 'PUBLISHED', notified: read.now satisfies Prisma.InputJsonValue }, select: { id: true } })
      return { messages: read.messages, people, team: read.now.team, preacherId: read.preacherId }
    })
    if (!notice) return c.json({ error: 'Not found' }, 404)
    const results = await Promise.all(notice.people.map(async ({ personId, person }) => {
      const text = notice.messages.get(personId)!
      const payload = JSON.stringify({ body: text, url: noticeUrl(serviceId, church.churchId) })
      const outcomes = push ? await deliver(db, push, person.user?.pushSubscriptions ?? [], payload) : []
      // What can be sent to them by hand: the app needs an account, and whoever left the service gets no link.
      // Without an account, whoever also preaches that day gets the public link with both sides.
      const open = !(personId in notice.team) ? null : person.user ? 'app' as const : personId === notice.preacherId ? 'public-full' as const : 'public' as const
      return { name: person.name, text, open, reached: outcomes.includes('ok') }
    }))
    return c.json({ sent: results.filter(row => row.reached).length, missed: results.filter(row => !row.reached).map(({ name, text, open }) => ({ name, text, open })) })
  }))

  return routes
}
