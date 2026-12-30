import { Hono } from 'hono'
import type { Prisma, PrismaClient } from './generated/prisma/client.ts'
import { safeErrorCode } from './errors.js'
import { nameKey } from './people-rules.js'
import { visibleTo } from './service-rules.js'
import { guarded } from './active-guard.js'
import { todayInZone } from './service-rules.js'
import { blockedSongs } from './song-rules.js'
import { rememberSongs } from './church-songs.js'
import { tellChurch, type PushSender } from './push.js'
import { canEditSong, churchVersion, idsForChurch, editorRights, sectionCopy, toGeneral, versionSections } from './church-version.js'
import { generalSongs, notReplaced, visibleSongs } from './song-scope.js'
import { churchSongBody, churchSongsBody, createSongBody, songListQuery, songPageBody, songPatchBody } from './setlist-rules.js'
import type { Tx } from './lyrics.js'
import { requireSession, type SessionConfig, type SessionEnvironment } from './session.js'

const songSelect = { id: true, title: true, author: true, bpm: true } as const
/** Otra canción con el mismo título y autor (la más antigua), o `null`. Es un aviso, no una identidad: la identidad es el id. */
export const sameSong = (db: Pick<PrismaClient, 'song'>, keys: { titleKey: string; authorKey: string }, scope: Prisma.SongWhereInput, exceptId?: string) =>
  db.song.findFirst({ where: { ...keys, AND: [scope], ...(exceptId ? { id: { not: exceptId } } : {}) }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: songSelect })
/** Songs per page of the library list; a full page means there may be more (`offset`). */
const PAGE_SIZE = 50

/**
 * Who edits songs at all: the platform owner, the library editors and whoever administers or edits services in a church.
 * A plain member never does. Which song each one changes is decided per song (`canEditSong`). Never derived from the request.
 */
export async function canEditLibrary(db: PrismaClient, subject: string) {
  const user = await db.user.findUnique({ where: { clerkSubject: subject }, select: { libraryEditor: true, ownership: { select: { id: true } }, memberships: { select: { role: true } } } })
  return Boolean(user && (user.libraryEditor || user.ownership || user.memberships.some(({ role }) => role === 'ADMIN' || role === 'EDITOR')))
}

/** A new song enters the library and the repertoire of the church that created it, or neither. */
const createdForChurch = (db: PrismaClient, churchId: string, data: Prisma.SongCreateInput) => db.$transaction(async tx => {
  // Created hidden, it is hidden for the church too.
  const hidden = data.visibleToCongregation === false ? { churches: { create: { churchId, hidden: true } } } : {}
  const created = await tx.song.create({ data: { ...data, ...hidden }, select: songSelect })
  await rememberSongs(tx, churchId, [created.id])
  return created
})

/**
 * A church song enters General as the same song: its lyrics, setlists and personal keys stay with it, and the church keeps
 * it in its repertoire. What the church hid enters hidden. Only the platform owner decides it, and there is no way back:
 * other churches may already use it. `asVersion` also takes the version that stands in place of a General song, as one
 * more song beside it. Whatever was proposed about it is resolved. Answers why it was refused, or null.
 */
export async function enterGeneral(tx: Tx, id: string, { resolvedById, title, asVersion = false }: { resolvedById: string; title?: string; asVersion?: boolean }) {
  await tx.$queryRaw`SELECT id FROM "Song" WHERE id = ${id} FOR UPDATE`
  const song = await tx.song.findUnique({ where: { id }, select: { churchId: true, titleKey: true, authorKey: true, replacesSongId: true, base: { select: { churchId: true } } } })
  if (!song) return { status: 404 as const, error: 'Not found' }
  if (song.churchId === null) return null
  const state = toGeneral(asVersion ? { ...song, replacesSongId: null } : song)
  if (state !== 'ready') return { status: 409 as const, error: state === 'original' ? 'Original in church' : 'Song replaces another' }
  const titleKey = title === undefined ? song.titleKey : nameKey(title)
  const existing = await sameSong(tx, { titleKey, authorKey: song.authorKey }, generalSongs)
  if (existing) return { status: 409 as const, error: 'Song exists', existing }
  const link = await tx.churchSong.findUnique({ where: { churchId_songId: { churchId: song.churchId, songId: id } }, select: { hidden: true } })
  await tx.song.update({ where: { id }, data: { churchId: null, replacesSongId: null, title, titleKey, pending: false, visibleToCongregation: !link?.hidden }, select: { id: true } })
  await rememberSongs(tx, song.churchId, [id])
  await tx.songProposal.updateMany({ where: { songId: id, status: 'PENDING' }, data: { status: 'ACCEPTED_ADDITIONAL', resolvedById, resolvedAt: new Date() } })
  return null
}

export function songRoutes(config: SessionConfig, db?: PrismaClient, now: () => Date = () => new Date(), push?: PushSender) {
  const routes = new Hono<SessionEnvironment>()
  for (const path of ['/api/songs', '/api/songs/*', '/api/song-page']) {
    routes.use(path, requireSession(config))
    routes.use(path, async (c, next) => { await next(); c.header('Cache-Control', 'no-store') })
  }

  // Any member reads General and the songs of the active church. Search ignores case and accents,
  // and every word must appear in the title or the author.
  routes.get('/api/songs', guarded(db, 'songs_list_failed', async (c, db, church) => {
    const query = songListQuery.safeParse({ q: c.req.query('q') ?? '', sort: c.req.query('sort'), dir: c.req.query('dir'), scope: c.req.query('scope'), serviceId: c.req.query('serviceId'), offset: c.req.query('offset') })
    if (!query.success) return c.json({ error: 'Invalid request' }, 400)
    const words = nameKey(query.data.q).split(' ').filter(Boolean).slice(0, 8)
    const { general } = await editorRights(db, c.get('clerkSubject'))
    const where: Prisma.SongWhereInput = { AND: [visibleSongs(church.churchId), notReplaced(general, church.churchId), ...words.map(word => ({ OR: [{ titleKey: { contains: word } }, { authorKey: { contains: word } }] })), ...(query.data.scope === 'church' ? [{ churches: { some: { churchId: church.churchId } } }] : query.data.scope === 'missing' ? [{ churches: { none: { churchId: church.churchId } } }] : [])] }
    const offset = query.data.offset ?? 0
    // Use is by the date of the service, not the hour: a song sung on Sunday counts from that Sunday on. Only this church's
    // services that are not cancelled count. `lastUsed` is the latest date up to today and `uses` how many services up to today.
    const today = todayInZone(now())
    const usageOf = async (ids: string[] | undefined) => {
      const used = await db.setlistEntry.findMany({
        where: { ...(ids ? { songId: { in: ids } } : { songId: { not: null } }), service: { churchId: church.churchId, date: { lte: new Date(`${today}T00:00:00Z`) }, AND: [{ status: { not: 'CANCELLED' } }, visibleTo(church, 'praise')] } },
        select: { songId: true, service: { select: { date: true } } },
      })
      const usage = new Map<string, { lastUsed: string | null; uses: number }>()
      for (const { songId, service } of used) {
        const date = service.date.toISOString().slice(0, 10)
        const entry = usage.get(songId!) ?? { lastUsed: null, uses: 0 }
        entry.uses += 1
        if (!entry.lastUsed || date > entry.lastUsed) entry.lastUsed = date
        usage.set(songId!, entry)
      }
      return usage
    }
    const select = { ...songSelect, visibleToCongregation: true, pending: true, churches: { where: { churchId: church.churchId }, select: { isNew: true } }, lyrics: { select: { key: true, _count: { select: { sections: true } }, sections: { where: { chordPro: { not: null } }, select: { id: true }, take: 1 } } } } as const
    let rows
    let usage: Map<string, { lastUsed: string | null; uses: number }>
    if (query.data.sort === 'uses') {
      // Ordering by use needs the whole library of the church counted, so it is sorted here and paged afterwards.
      const [all, counts] = await Promise.all([db.song.findMany({ where, select: { id: true, titleKey: true, authorKey: true } }), usageOf(undefined)])
      const sign = query.data.dir === 'asc' ? 1 : -1
      const page = all.sort((a, b) => sign * ((counts.get(a.id)?.uses ?? 0) - (counts.get(b.id)?.uses ?? 0)) || a.titleKey.localeCompare(b.titleKey) || a.authorKey.localeCompare(b.authorKey)).slice(offset, offset + PAGE_SIZE)
      const found = new Map((await db.song.findMany({ where: { id: { in: page.map(row => row.id) } }, select })).map(row => [row.id, row]))
      rows = page.map(row => found.get(row.id)!)
      usage = counts
    } else {
      rows = await db.song.findMany({ where, orderBy: [{ titleKey: query.data.dir === 'desc' ? 'desc' : 'asc' }, { authorKey: query.data.dir === 'desc' ? 'desc' : 'asc' }], skip: offset, take: PAGE_SIZE, select })
      usage = await usageOf(rows.map(row => row.id))
    }
    // With the service being planned, the strict repetition rule of the church marks the songs that cannot go in it.
    // Only whoever plans sees it: the date of a conflict can come from a draft.
    const blocked = query.data.serviceId && church.canEdit ? await blockedSongs(db, church, query.data.serviceId, rows.map(row => row.id)) : new Map<string, string>()
    return c.json(rows.map(({ lyrics, churches, pending, ...song }) => ({
      ...song, ...(pending ? { pending } : {}), inChurch: churches.length > 0, isNew: churches[0]?.isNew ?? false, key: lyrics?.key ?? null, hasLyrics: (lyrics?._count.sections ?? 0) > 0, hasChords: (lyrics?.sections.length ?? 0) > 0,
      lastUsed: usage.get(song.id)?.lastUsed ?? null, uses: usage.get(song.id)?.uses ?? 0,
      ...(query.data.serviceId ? { blockedBy: blocked.get(song.id) ?? null } : {}),
    })))
  }))

  // Lets the library screen show «Nueva» only to who can create songs (the POST below still decides), and with
  // `canChoose` whether it goes to General or stays in the church.
  routes.get('/api/songs/access', guarded(db, 'songs_access_failed', async (c, db, church) => {
    const { general } = await editorRights(db, c.get('clerkSubject'))
    return c.json({ canCreate: general || church.canEdit, canChoose: general && church.canEdit })
  }))

  // «Mi iglesia»: the songs of the library that the active church uses. Whoever edits services of the church adds to it.
  routes.post('/api/songs/church', guarded(db, 'church_songs_add_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const body = churchSongsBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const ids = await idsForChurch(db, c.get('clerkSubject'), church.churchId, [...new Set(body.data.songIds)])
    if (await db.song.count({ where: { id: { in: ids }, ...visibleSongs(church.churchId) } }) !== ids.length) return c.json({ error: 'Invalid request' }, 400)
    const { count } = await db.churchSong.createMany({ data: ids.map(songId => ({ churchId: church.churchId, songId })), skipDuplicates: true })
    return c.json({ added: count })
  }))

  routes.get('/api/songs/:songId/church', guarded(db, 'church_song_read_failed', async (c, db, church) => {
    const [songId] = await idsForChurch(db, c.get('clerkSubject'), church.churchId, [c.req.param('songId')!])
    if (!await db.song.findFirst({ where: { id: songId, ...visibleSongs(church.churchId) }, select: { id: true } })) return c.json({ error: 'Not found' }, 404)
    const link = await db.churchSong.findUnique({ where: { churchId_songId: { churchId: church.churchId, songId: songId! } }, select: { isNew: true, hidden: true } })
    return c.json({ inChurch: link !== null, isNew: link?.isNew ?? false, visible: !link?.hidden, canEdit: church.canEdit })
  }))

  // «New» and «visible» are marks of the church: either also puts the song in the repertoire when it was not there.
  routes.put('/api/songs/:songId/church', guarded(db, 'church_song_mark_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const body = churchSongBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const [songId] = await idsForChurch(db, c.get('clerkSubject'), church.churchId, [c.req.param('songId')!])
    if (!await db.song.findFirst({ where: { id: songId, ...visibleSongs(church.churchId) }, select: { id: true } })) return c.json({ error: 'Not found' }, 404)
    const { isNew, visible } = body.data
    const marks = { isNew, hidden: visible === undefined ? undefined : !visible }
    const saved = await db.churchSong.upsert({ where: { churchId_songId: { churchId: church.churchId, songId: songId! } }, create: { churchId: church.churchId, songId: songId!, ...marks }, update: marks, select: { isNew: true, hidden: true } })
    return c.json({ inChurch: true, isNew: saved.isNew, visible: !saved.hidden })
  }))

  // The public song page of the church (`/cantos/<address>`): its address, and the repertoire with what it hides.
  routes.get('/api/song-page', guarded(db, 'song_page_read_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const mine = { churchId: church.churchId }
    const [{ songPage }, songs] = await Promise.all([
      db.church.findUniqueOrThrow({ where: { id: church.churchId }, select: { songPage: true } }),
      db.song.findMany({ where: { AND: [visibleSongs(church.churchId), notReplaced(false, church.churchId)], churches: { some: mine } }, orderBy: [{ titleKey: 'asc' }, { authorKey: 'asc' }], select: { id: true, title: true, author: true, pending: true, churches: { where: mine, select: { hidden: true } } } }),
    ])
    return c.json({ address: songPage, songs: songs.map(({ churches, pending, ...song }) => ({ ...song, ...(pending ? { pending } : {}), visible: !churches[0]!.hidden })) })
  }))

  // Turning the page on makes the name of the church and its own songs public, so it is for whoever administers it.
  routes.put('/api/song-page', guarded(db, 'song_page_save_failed', async (c, db, church) => {
    if (!church.canConfigure) return c.json({ error: 'Forbidden' }, 403)
    const body = songPageBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const { address } = body.data
    try {
      await db.church.update({ where: { id: church.churchId }, data: { songPage: address }, select: { id: true } })
    } catch (error) {
      if (safeErrorCode(error) === 'P2002') return c.json({ error: 'Address taken' }, 409)
      throw error
    }
    return c.json({ address })
  }))

  // A new song enters General when its creator edits General and does not keep it for the church (`forChurch`); the songs of
  // everyone else always stay in the church.
  routes.post('/api/songs', guarded(db, 'song_creation_failed', async (c, db, church) => {
    const { general } = await editorRights(db, c.get('clerkSubject'))
    if (!general && !church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const body = createSongBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const { forChurch, ...data } = body.data
    if (forChurch && !church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const shared = general && !forChurch
    const keys = { titleKey: nameKey(data.title), authorKey: nameKey(data.author) }
    // shortcut: crear solo revisa antes de insertar; dos altas a la vez con el mismo título y autor pueden repetirse, y editar lo permite igual.
    // A church also hears about the General one: what already exists enters as a version of it.
    const found = await sameSong(db, keys, shared ? generalSongs : visibleSongs(church.churchId))
    if (found) return c.json({ error: 'Song exists', existing: found }, 409)
    return c.json(await createdForChurch(db, church.churchId, { ...data, ...keys, ...(shared ? {} : { owner: { connect: { id: church.churchId } } }) }), 201)
  }))

  // Changing title/author keeps the id, so setlists and lyrics follow the song. A `key` goes to the lyrics and moves
  // their version, so an editor open on the old one is told instead of overwriting it. Editing never fails because
  // another song has the same title and author: it saves and says which one (`sameAs`). A church changing a General song
  // gets its version and the answer carries that id. Visibility is of General when whoever edits it changes a General song;
  // otherwise it is the mark of the church, and it creates no version.
  routes.patch('/api/songs/:songId', guarded(db, 'song_update_failed', async (c, db, church) => {
    if (!await canEditLibrary(db, c.get('clerkSubject'))) return c.json({ error: 'Forbidden' }, 403)
    const body = songPatchBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const rights = await editorRights(db, c.get('clerkSubject'))
    const scope = visibleSongs(church.churchId)
    const keys = { titleKey: nameKey(body.data.title), authorKey: nameKey(body.data.author) }
    const { key, visibleToCongregation, ...song } = body.data
    const updated = await db.$transaction(async tx => {
      let id = c.req.param('songId')!
      const stored = await tx.song.findFirst({ where: { id, AND: [scope] }, select: { churchId: true, title: true, author: true, bpm: true, links: true, lyrics: { select: { key: true } } } })
      if (!stored) return 'missing' as const
      if (!canEditSong(stored, rights, church)) return 'forbidden' as const
      if (stored.churchId === null && !rights.general) {
        const changed = (Object.keys(song) as Array<keyof typeof song>).some(field => JSON.stringify(song[field]) !== JSON.stringify(stored[field]))
          || (key !== undefined && key !== (stored.lyrics?.key ?? null))
        const existing = await tx.song.findFirst({ where: { churchId: church.churchId, replacesSongId: id }, select: { id: true } })
        if (existing) return { replacedBy: existing.id }
        if (changed) {
          // Another first edit of the church may have won while this one waited for the lock.
          const version = await churchVersion(tx, id, church.churchId)
          if (!version.created) return { replacedBy: version.id }
          id = version.id
        }
      }
      const lyrics = key === undefined ? {} : { lyrics: { upsert: { create: { key }, update: { key, version: { increment: 1 } } } } }
      const shared = stored.churchId === null && rights.general
      if (!shared && visibleToCongregation !== undefined) await tx.churchSong.updateMany({ where: { churchId: church.churchId, songId: id }, data: { hidden: !visibleToCongregation } })
      return tx.song.update({ where: { id }, data: { ...song, ...(shared ? { visibleToCongregation } : {}), ...keys, ...lyrics, pending: false }, select: songSelect })
    })
    if (updated === 'missing') return c.json({ error: 'Not found' }, 404)
    if (updated === 'forbidden') return c.json({ error: 'Forbidden' }, 403)
    if ('replacedBy' in updated) return c.json({ error: 'Song replaced', songId: updated.replacedBy }, 409)
    return c.json({ ...updated, sameAs: await sameSong(db, keys, scope, updated.id) })
  }))

  // A version (arrangement): its own chords, order and key over the lyrics of the original, which it keeps following.
  // It starts unpublished, and stays with the church unless who makes it edits General.
  routes.post('/api/songs/:songId/duplicate', guarded(db, 'song_duplication_failed', async (c, db, church) => {
    if (!await canEditLibrary(db, c.get('clerkSubject'))) return c.json({ error: 'Forbidden' }, 403)
    const body = createSongBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const source = await db.song.findFirst({
      where: { id: c.req.param('songId'), ...visibleSongs(church.churchId) },
      select: { id: true, baseSongId: true, churchId: true, lyrics: { select: { key: true, arrangement: true, sections: { orderBy: { position: 'asc' }, select: sectionCopy } } } },
    })
    if (!source) return c.json({ error: 'Not found' }, 404)
    const rights = await editorRights(db, c.get('clerkSubject'))
    const { forChurch, ...data } = body.data
    if (!canEditSong(source, rights, church) || (forChurch && !church.canEdit)) return c.json({ error: 'Forbidden' }, 403)
    const keys = { titleKey: nameKey(data.title), authorKey: nameKey(data.author) }
    const { key, arrangement, sections } = source.lyrics ?? {}
    const copied = sections && versionSections(source, sections)
    const lyrics = copied ? { create: { key, published: false, ...(arrangement ? { arrangement } : {}), sections: { create: copied } } } : undefined
    // A version of a church's song never leaves that church.
    const churchId = source.churchId ?? (rights.general && !forChurch ? null : church.churchId)
    const found = await sameSong(db, keys, churchId ? { churchId } : generalSongs)
    if (found) return c.json({ error: 'Song exists', existing: found }, 409)
    return c.json(await createdForChurch(db, church.churchId, { ...data, ...keys, lyrics, base: { connect: { id: source.baseSongId ?? source.id } }, ...(churchId ? { owner: { connect: { id: churchId } } } : {}) }), 201)
  }))

  // The platform owner moves a song of the church they work in straight to General, without a proposal.
  routes.post('/api/songs/:songId/general', guarded(db, 'song_promotion_failed', async (c, db, church) => {
    if (!(await editorRights(db, c.get('clerkSubject'))).owner) return c.json({ error: 'Forbidden' }, 403)
    const id = c.req.param('songId')!
    const { id: resolvedById } = await db.user.findUniqueOrThrow({ where: { clerkSubject: c.get('clerkSubject') }, select: { id: true } })
    let proposal: { churchId: string; song: { title: string } } | null = null
    const refused = await db.$transaction(async tx => {
      if (!await tx.song.findFirst({ where: { id, ...visibleSongs(church.churchId) }, select: { id: true } })) return { status: 404 as const, error: 'Not found' }
      // Locked before looking, so a decision taken at the same time does not get told twice.
      await tx.$queryRaw`SELECT id FROM "Song" WHERE id = ${id} FOR UPDATE`
      proposal = await tx.songProposal.findFirst({ where: { songId: id, status: 'PENDING' }, select: { churchId: true, song: { select: { title: true } } } })
      return enterGeneral(tx, id, { resolvedById })
    })
    if (refused) {
      const { status, ...body } = refused
      return c.json(body, status)
    }
    // It may have had a proposal waiting: this accepts it, so the church hears it as from the review.
    const told = proposal as { churchId: string; song: { title: string } } | null
    if (told) await tellChurch(db, push, told.churchId, resolvedById, `General aceptó «${told.song.title}»`, id)
    return c.json({ id })
  }))

  // A song that is no longer sung goes with its lyrics; one in any setlist is never deleted (the database restricts it),
  // so service history keeps every song. Both deletes share a transaction: a refused song keeps its lyrics.
  routes.delete('/api/songs/:songId', guarded(db, 'song_deletion_failed', async (c, db, church) => {
    if (!await canEditLibrary(db, c.get('clerkSubject'))) return c.json({ error: 'Forbidden' }, 403)
    const id = c.req.param('songId')
    const rights = await editorRights(db, c.get('clerkSubject'))
    const song = await db.song.findFirst({ where: { id, ...visibleSongs(church.churchId) }, select: { churchId: true } })
    if (!song) return c.json({ error: 'Not found' }, 404)
    // Removing from General is not an edit a church makes on its version.
    if (song.churchId === null ? !rights.general : !canEditSong(song, rights, church)) return c.json({ error: 'Forbidden' }, 403)
    try {
      await db.$transaction(async (tx) => {
        if (!await tx.song.findFirst({ where: { id, ...visibleSongs(church.churchId) }, select: { id: true } })) throw Object.assign(new Error('not visible'), { code: 'P2025' })
        await tx.songLyrics.deleteMany({ where: { songId: id } })
        await tx.song.delete({ where: { id } })
      })
      return c.body(null, 204)
    } catch (error) {
      const code = safeErrorCode(error)
      if (code === 'P2025') return c.json({ error: 'Not found' }, 404)
      if (code === 'P2003') return c.json({ error: 'Song in use' }, 409)
      throw error
    }
  }))
  return routes
}
