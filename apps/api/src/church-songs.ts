import type { PrismaClient } from './generated/prisma/client.ts'

/** Adds the songs a church uses to its repertoire («Mi iglesia»); the ones already there are left as they are. */
export async function rememberSongs(tx: Pick<PrismaClient, 'churchSong'>, churchId: string, songIds: string[]) {
  if (songIds.length === 0) return
  await tx.churchSong.createMany({ data: [...new Set(songIds)].map(songId => ({ churchId, songId })), skipDuplicates: true })
}
