import type { Prisma, PrismaClient } from './generated/prisma/client.ts'
import { generalSongs } from './song-scope.js'

export type CopyReport = { created: number; skipped: number; sectionTypesCreated: number }

/**
 * Copies the songs of one database into another: title, author, bpm, reference links, the «Publicable» mark, and the lyrics
 * with their sections, key and order. A song the target already has (same title and author) is never touched; only the
 * songs it lacks are created. Section types are matched by name key and created when the target lacks one.
 * «Canto nuevo» belongs to each church and is not copied. Only General travels: a church's own songs and versions are private, and would arrive as General.
 * Nothing but counts leaves this function, and without `apply` nothing is written.
 */
export async function copySongs(source: PrismaClient, target: PrismaClient, apply: boolean): Promise<CopyReport> {
  const songs = await source.song.findMany({ where: generalSongs, include: { lyrics: { include: { sections: { orderBy: { position: 'asc' }, include: { type: true } } } } }, orderBy: { createdAt: 'asc' } })
  const has = new Set((await target.song.findMany({ where: generalSongs, select: { titleKey: true, authorKey: true } })).map(song => `${song.titleKey}\u0000${song.authorKey}`))
  const fresh = songs.filter(song => !has.has(`${song.titleKey}\u0000${song.authorKey}`))
  const report: CopyReport = { created: fresh.length, skipped: songs.length - fresh.length, sectionTypesCreated: 0 }

  const types = new Map((await target.sectionType.findMany({ select: { id: true, nameKey: true } })).map(type => [type.nameKey, type.id]))
  const needed = new Map(fresh.flatMap(song => song.lyrics?.sections ?? []).map(section => [section.type.nameKey, section.type]))
  const missing = [...needed.values()].filter(type => !types.has(type.nameKey))
  report.sectionTypesCreated = missing.length
  if (!apply) return report

  let position = (await target.sectionType.aggregate({ _max: { position: true } }))._max.position ?? -1
  for (const type of missing) {
    const created = await target.sectionType.create({ data: { name: type.name, nameKey: type.nameKey, keywords: type.keywords, position: ++position }, select: { id: true } })
    types.set(type.nameKey, created.id)
  }
  for (const song of fresh) {
    const lyrics = song.lyrics
    await target.song.create({
      data: {
        title: song.title, author: song.author, titleKey: song.titleKey, authorKey: song.authorKey, bpm: song.bpm, links: song.links,
        visibleToCongregation: song.visibleToCongregation,
        ...(lyrics ? {
          lyrics: { create: {
            version: lyrics.version, published: lyrics.published, key: lyrics.key,
            ...(lyrics.arrangement === null ? {} : { arrangement: lyrics.arrangement as Prisma.InputJsonValue }),
            sections: { create: lyrics.sections.map(section => ({ position: section.position, ref: section.ref, typeId: types.get(section.type.nameKey)!, label: section.label, text: section.text, chordPro: section.chordPro, repeat: section.repeat })) },
          } },
        } : {}),
      },
    })
  }
  return report
}
