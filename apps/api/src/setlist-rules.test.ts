import { describe, expect, test } from 'vitest'
import { addEntryBody, blockEnd, entryPatch, intactBlocks, isReferenceLink, looseSpot, mergeSongs, newSongBody, orderBody, placeAt, sameIds, songPatchBody } from './setlist-rules.js'

describe('song body', () => {
  test('trims and collapses spaces; the author is optional and defaults to empty', () => {
    expect(newSongBody.parse({ title: '  Canción   de ejemplo ', author: ' Autor  Ficticio ' })).toEqual({ title: 'Canción de ejemplo', author: 'Autor Ficticio' })
    expect(newSongBody.parse({ title: 'Solo título' })).toEqual({ title: 'Solo título', author: '' })
    expect(newSongBody.parse({ title: 'Título', author: '   ' })).toEqual({ title: 'Título', author: '' })
    expect(newSongBody.safeParse({ author: 'Sin título' }).success).toBe(false)
    expect(newSongBody.safeParse({ title: 'x'.repeat(121), author: 'Autor' }).success).toBe(false)
  })

  test('the tempo is optional: whole BPM from 20 to 300, or null to clear it', () => {
    expect(newSongBody.parse({ title: 'Título', bpm: 72 })).toEqual({ title: 'Título', author: '', bpm: 72 })
    expect(newSongBody.parse({ title: 'Título', bpm: null })).toEqual({ title: 'Título', author: '', bpm: null })
    for (const bpm of [0, 19, 301, 72.5, '72']) expect(newSongBody.safeParse({ title: 'Título', bpm }).success).toBe(false)
  })

  test('editing a song may also set or clear the base key of its lyrics', () => {
    expect(songPatchBody.parse({ title: 'Título', key: 'Em' })).toEqual({ title: 'Título', author: '', key: 'Em' })
    expect(songPatchBody.parse({ title: 'Título', key: null })).toEqual({ title: 'Título', author: '', key: null })
    expect(songPatchBody.safeParse({ title: 'Título', key: 'H' }).success).toBe(false)
    expect(newSongBody.safeParse({ title: 'Título', key: 'G' }).success).toBe(false)
  })

  test('rejects lyrics, chords and a church', () => {
    for (const extra of [{ lyrics: 'la la' }, { chords: 'G' }, { churchId: 'church-b' }]) {
      expect(newSongBody.safeParse({ title: 'Título', author: 'Autor', ...extra }).success).toBe(false)
    }
  })
})

describe('reference links', () => {
  test.each([
    'https://www.youtube.com/watch?v=ejemplo', 'https://youtu.be/ejemplo', 'https://open.spotify.com/track/ejemplo', 'http://music.youtube.com/watch?v=x',
    'https://spotify.link/ejemplo', 'https://spotify.app.link/ejemplo',
  ])('accepts %s', url => expect(isReferenceLink(url)).toBe(true))

  test.each([
    'https://youtube.com.evil.example/x', 'https://evil.example/youtube.com', 'ftp://youtube.com/x', 'javascript:alert(1)',
    'https://user:pass@youtube.com/x', 'youtube.com/watch', 'https://notyoutube.com/x', 'https://evil.app.link/x', `https://youtube.com/${'a'.repeat(500)}`,
  ])('rejects %s', url => expect(isReferenceLink(url)).toBe(false))
})

describe('song links', () => {
  const base = { title: 'Título', author: 'Autor' }
  test('a song takes several reference links, none required', () => {
    const links = ['https://youtu.be/ejemplo', ' https://open.spotify.com/track/ejemplo ', 'https://music.youtube.com/watch?v=x']
    expect(newSongBody.parse({ ...base, links }).links).toEqual(links.map(url => url.trim()))
    expect(songPatchBody.parse({ ...base, links: [] }).links).toEqual([])
    expect(newSongBody.parse(base).links).toBeUndefined()
  })
  test('rejects other sites, empty links and more than ten', () => {
    for (const links of [['https://evil.example/x'], [''], Array(11).fill('https://youtu.be/x')]) {
      expect(newSongBody.safeParse({ ...base, links }).success).toBe(false)
    }
  })
})

describe('entry bodies', () => {
  test('adds a library song or a moment, never both and never an unknown field', () => {
    expect(addEntryBody.safeParse({ songId: 's1', key: 'Bbm', link: 'https://youtu.be/x', position: 0 }).success).toBe(true)
    expect(addEntryBody.safeParse({ moment: ' Ofrenda ' }).data).toEqual({ moment: 'Ofrenda' })
    expect(addEntryBody.safeParse({ songId: 's1', moment: 'Ofrenda' }).success).toBe(false)
    expect(addEntryBody.safeParse({ moment: 'Ofrenda', key: 'G' }).success).toBe(false)
    expect(addEntryBody.safeParse({ songId: 's1', churchId: 'church-b' }).success).toBe(false)
    expect(addEntryBody.safeParse({ songId: 's1', key: 'H' }).success).toBe(false)
    expect(addEntryBody.safeParse({ songId: 's1', key: 'G#' }).success).toBe(false)
    expect(addEntryBody.safeParse({ songId: 's1', link: 'https://evil.example' }).success).toBe(false)
    expect(addEntryBody.safeParse({ songId: 's1', position: -1 }).success).toBe(false)
  })

  test('an empty link means no link, and a patch must change something', () => {
    expect(entryPatch.parse({ link: '  ' })).toEqual({ link: null })
    expect(entryPatch.parse({ key: null })).toEqual({ key: null })
    expect(entryPatch.safeParse({}).success).toBe(false)
  })

  test('an order carries the version and every id once', () => {
    expect(orderBody.safeParse({ version: 3, entryIds: ['a', 'b'] }).success).toBe(true)
    expect(orderBody.safeParse({ version: 3, entryIds: ['a', 'a'] }).success).toBe(false)
    expect(orderBody.safeParse({ entryIds: ['a'] }).success).toBe(false)
    expect(orderBody.safeParse({ version: 1, entryIds: [] }).success).toBe(false)
  })
})

describe('ordering helpers', () => {
  test('placeAt inserts at the position, or at the end when absent or too large', () => {
    expect(placeAt(['a', 'b', 'c'], 'x', 1)).toEqual(['a', 'x', 'b', 'c'])
    expect(placeAt(['a', 'b'], 'x')).toEqual(['a', 'b', 'x'])
    expect(placeAt(['a', 'b'], 'x', 9)).toEqual(['a', 'b', 'x'])
  })

  test('sameIds compares sets', () => {
    expect(sameIds(['a', 'b', 'c'], ['c', 'a', 'b'])).toBe(true)
    expect(sameIds(['a', 'b'], ['a'])).toBe(false)
    expect(sameIds(['a', 'b'], ['a', 'z'])).toBe(false)
    expect(sameIds(['a', 'b'], ['a', 'a'])).toBe(false)
  })
})

describe('moment blocks', () => {
  // [song a, moment M, child c1, child c2, song b, moment N]
  const entries = [
    { id: 'a', songId: 's-a', momentId: null }, { id: 'M', songId: null, momentId: null }, { id: 'c1', songId: 's-1', momentId: 'M' },
    { id: 'c2', songId: 's-2', momentId: 'M' }, { id: 'b', songId: 's-b', momentId: null }, { id: 'N', songId: null, momentId: null },
  ]
  const order = (ids: string[]) => ids.map(id => entries.find(entry => entry.id === id)!)

  test('a song may name a moment in the bodies; a moment never does', () => {
    expect(addEntryBody.safeParse({ songId: 's1', momentId: 'm1' }).data).toEqual({ songId: 's1', momentId: 'm1' })
    expect(addEntryBody.safeParse({ moment: 'Ofrenda', momentId: 'm1' }).success).toBe(false)
    expect(entryPatch.parse({ momentId: null })).toEqual({ momentId: null })
    expect(entryPatch.parse({ momentId: 'm1' })).toEqual({ momentId: 'm1' })
    expect(entryPatch.safeParse({ momentId: '' }).success).toBe(false)
  })

  test('intact blocks: songs of a moment right after it, contiguous, and no loose song inside', () => {
    expect(intactBlocks(entries)).toBe(true)
    expect(intactBlocks(order(['M', 'c1', 'c2', 'N', 'a', 'b']))).toBe(true)
    expect(intactBlocks(order(['a', 'M', 'c1', 'b', 'c2', 'N']))).toBe(false)
    expect(intactBlocks(order(['c1', 'M', 'c2', 'a', 'b', 'N']))).toBe(false)
    expect(intactBlocks(order(['a', 'N', 'c1', 'M', 'c2', 'b']))).toBe(false)
    expect(intactBlocks(order(['M', 'c2', 'c1', 'a', 'b', 'N']))).toBe(true)
    // Another moment between a moment and its song splits the block.
    expect(intactBlocks(order(['a', 'M', 'N', 'c1', 'c2', 'b']))).toBe(false)
  })

  test('blockEnd is the index right after a moment and its songs; -1 when it is not a moment', () => {
    expect(blockEnd(entries, 'M')).toBe(4)
    expect(blockEnd(entries, 'N')).toBe(6)
    expect(blockEnd(entries, 'a')).toBe(-1)
    expect(blockEnd(entries, 'nada')).toBe(-1)
  })

  test('looseSpot moves a position inside a block to right after it', () => {
    expect(looseSpot(entries, 0)).toBe(0)
    expect(looseSpot(entries, 1)).toBe(1)
    expect(looseSpot(entries, 2)).toBe(4)
    expect(looseSpot(entries, 3)).toBe(4)
    expect(looseSpot(entries, 99)).toBe(6)
  })
})

describe('the list a director sends over the setlist', () => {
  const entry = (songId: string | null, id: string, momentId: string | null = null) => ({ id, songId, momentId })
  // a, b, Ofrenda (m): c, d
  const setlist = [entry('a', '1'), entry('b', '2'), entry(null, 'm'), entry('c', '3', 'm'), entry('d', '4', 'm')]
  const shape = (desired: string[], from = setlist) => {
    const merged = mergeSongs(from, desired)
    expect(intactBlocks(merged.map((item, index) => ({ ...item, id: item.id ?? `new${index}` })))).toBe(true)
    expect(merged.flatMap(item => item.songId ?? [])).toEqual(desired)
    return merged.map(item => `${item.songId ?? 'M'}${item.momentId ? '*' : ''}`).join(' ')
  }
  test('songs that stay keep their entry and removing one moves no other', () => {
    expect(mergeSongs(setlist, ['a', 'b', 'c', 'd'])).toEqual(setlist)
    expect(shape(['b', 'c', 'd'])).toBe('b M c* d*')
    expect(shape(['a', 'b'])).toBe('a b M')
  })
  test('reordering swaps places, so a moment keeps its size', () => {
    expect(shape(['c', 'b', 'a', 'd'])).toBe('c b M a* d*')
    expect(mergeSongs(setlist, ['b', 'a', 'c', 'd']).map(item => item.id)).toEqual(['2', '1', 'm', '3', '4'])
  })
  test('a new song follows the one before it, enters a moment only between its songs, and goes last when nothing follows', () => {
    expect(shape(['x', 'a', 'b', 'c', 'd'])).toBe('x a b M c* d*')
    expect(shape(['a', 'x', 'y', 'b', 'c', 'd'])).toBe('a x y b M c* d*')
    expect(shape(['a', 'b', 'c', 'x', 'd'])).toBe('a b M c* x* d*')
    expect(shape(['a', 'b', 'c', 'd', 'x', 'y'])).toBe('a b M c* d* x y')
    expect(shape(['a', 'x'], [entry('a', '1'), entry(null, 'm')])).toBe('a M x')
    expect(shape(['x', 'y'])).toBe('M x y')
    expect(shape(['x'], [])).toBe('x')
  })
})
