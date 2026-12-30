import { lockChurch } from './participation-generation.js'
import type { PrismaClient } from './generated/prisma/client.ts'
import type { Tx } from './lyrics.js'

/**
 * General is edited by the platform owner and the library editors only; a church that edits one of its songs gets a
 * version of its own, which stands in place of the General one for that church (`Song.replacesSongId`).
 */
export async function editorRights(db: Pick<PrismaClient, 'user'>, subject: string) {
  const user = await db.user.findUnique({ where: { clerkSubject: subject }, select: { libraryEditor: true, ownership: { select: { id: true } } } })
  return { general: Boolean(user?.libraryEditor || user?.ownership), owner: Boolean(user?.ownership) }
}

/** May the caller edit this song? Editing General from a church counts: it edits the church's version. */
export const canEditSong = (song: { churchId: string | null }, rights: { general: boolean; owner: boolean }, church?: { canEdit: boolean }) =>
  song.churchId === null ? rights.general || Boolean(church?.canEdit) : rights.owner || Boolean(church?.canEdit)

/**
 * May the platform owner move this song to General? `ready`, or `original` when it is an arrangement whose original must go
 * first. Null for a song already there and for the version a church made by editing a General song: taking that one in means
 * deciding whether it replaces the original for everyone.
 */
export const toGeneral = (song: { churchId: string | null; replacesSongId: string | null; base: { churchId: string | null } | null }) =>
  song.churchId === null || song.replacesSongId !== null ? null : song.base?.churchId ? 'original' as const : 'ready' as const

/** The ids a church means today: a General song it replaced stands for its version. Whoever edits General means what they say. */
export async function idsForChurch(db: Pick<PrismaClient, 'user' | 'song'>, subject: string, churchId: string | undefined, ids: string[]) {
  if (!churchId || (await editorRights(db, subject)).general) return ids
  const found = await db.song.findMany({ where: { churchId, replacesSongId: { in: ids } }, select: { id: true, replacesSongId: true } })
  const versions = new Map(found.map(song => [song.replacesSongId, song.id]))
  return [...new Set(ids.map(id => versions.get(id) ?? id))]
}

export const sectionCopy = { ref: true, position: true, typeId: true, label: true, text: true, chordPro: true, repeat: true, baseRef: true, ownText: true, reviewChords: true } as const

/** The sections a version starts with. Versions hang from the root original; a version of a version keeps the links it had. */
export const versionSections = <T extends { ref: string; baseRef: string | null }>(source: { baseSongId: string | null }, sections: T[]) =>
  sections.map(section => source.baseSongId ? section : { ...section, baseRef: section.ref })

/**
 * The last notice of a service names the songs by id. When one takes the place of another it is the same song, so nobody
 * should hear that the list changed.
 */
export const renameInNotices = (tx: Tx, churchId: string, from: string, to: string) =>
  tx.$executeRaw`UPDATE "Service" SET notified = replace(notified::text, ${from}, ${to})::jsonb WHERE "churchId" = ${churchId} AND notified::text LIKE ${`%${from}%`}`

/**
 * The version of a church that replaces a General song, created on first use. Its setlists and
 * repertoire move to it, and its members' own keys and notes are copied (a person can belong to two churches).
 */
export async function churchVersion(tx: Tx, sourceId: string, churchId: string) {
  // The church first, as every change to its services does: the setlists below are written under the same lock.
  await lockChurch(tx, churchId)
  // The row lock makes two editors of the church end with one version.
  await tx.$queryRaw`SELECT id FROM "Song" WHERE id = ${sourceId} FOR UPDATE`
  const found = await tx.song.findFirst({ where: { churchId, replacesSongId: sourceId }, select: { id: true } })
  if (found) return { id: found.id, created: false }
  const { baseSongId } = await tx.song.findUniqueOrThrow({ where: { id: sourceId }, select: { baseSongId: true } })
  // The lock a correction of the original takes: it cannot slip between the copy and the version existing.
  await tx.$queryRaw`SELECT id FROM "SongLyrics" WHERE "songId" = ${baseSongId ?? sourceId} FOR UPDATE`
  const { lyrics, ...song } = await tx.song.findUniqueOrThrow({
    where: { id: sourceId },
    select: { title: true, author: true, titleKey: true, authorKey: true, bpm: true, links: true, visibleToCongregation: true, baseSongId: true, lyrics: { select: { version: true, published: true, key: true, arrangement: true, sections: { orderBy: { position: 'asc' }, select: sectionCopy } } } },
  })
  const { arrangement, sections = [], ...header } = lyrics ?? {}
  const { id } = await tx.song.create({
    data: {
      ...song, baseSongId: baseSongId ?? sourceId, churchId, replacesSongId: sourceId,
      // Same lyrics version as the source, so the save that creates it still detects a stale client.
      lyrics: lyrics ? { create: { ...header, ...(arrangement ? { arrangement } : {}), sections: { create: versionSections(song, sections) } } } : undefined,
    },
    select: { id: true },
  })
  await tx.service.updateMany({ where: { churchId, setlist: { some: { songId: sourceId } } }, data: { setlistVersion: { increment: 1 } } })
  await tx.setlistEntry.updateMany({ where: { songId: sourceId, service: { churchId } }, data: { songId: id } })
  await renameInNotices(tx, churchId, sourceId, id)
  await tx.churchSong.updateMany({ where: { churchId, songId: sourceId }, data: { songId: id } })
  await tx.churchSong.createMany({ data: [{ churchId, songId: id }], skipDuplicates: true })
  const preferences = await tx.songPreference.findMany({ where: { songId: sourceId, user: { memberships: { some: { churchId } } } }, select: { userId: true, key: true, note: true } })
  await tx.songPreference.createMany({ data: preferences.map(preference => ({ ...preference, songId: id })) })
  return { id, created: true }
}
