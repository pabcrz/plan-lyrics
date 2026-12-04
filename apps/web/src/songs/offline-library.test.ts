import { afterEach, expect, test, vi } from 'vitest'
import { forgetCache } from '../offline-cache'
import { fakeCaches } from './offline-library-test-utils'
import { downloadLibrary, LibraryStorageUnavailable, readLibrary, type LibrarySong } from './offline-library'

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

// Solo textos inventados.
const songs: LibrarySong[] = [
  { id: 's1', title: 'Canción de ejemplo', author: 'Autora Uno', lyrics: { key: 'G', sections: [{ ref: 'a', type: 'verso', typeName: 'Verso', label: null, text: 'Hola mundo', repeat: 1, chordPro: '[G]Hola mundo' }] } },
  { id: 's2', title: 'Himno ficticio', author: 'Autor Dos', lyrics: null },
]

test('the library is downloaded in one request and read back without network', async () => {
  fakeCaches()
  const api = vi.fn(async () => songs as never)
  const saved = await downloadLibrary(api)
  expect(api.mock.calls).toEqual([['/api/songs/library']])
  expect(saved.count).toBe(2)
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
  expect(await readLibrary()).toEqual({ songs, savedAt: saved.savedAt })
})

test('without Cache Storage, or when saving fails, the previous copy stays and the screen says so', async () => {
  vi.stubGlobal('caches', undefined)
  await expect(downloadLibrary(vi.fn(async () => songs as never))).rejects.toBeInstanceOf(LibraryStorageUnavailable)
  expect(await readLibrary()).toBeNull()
  const storage = fakeCaches()
  const first = await downloadLibrary(vi.fn(async () => songs as never))
  storage.failPut = true
  await expect(downloadLibrary(vi.fn(async () => [songs[1]] as never))).rejects.toThrow('Sin espacio')
  // Una respuesta que no llega tampoco toca lo guardado.
  await expect(downloadLibrary(vi.fn(async () => { throw new TypeError('Failed to fetch') }))).rejects.toThrow('Failed to fetch')
  expect(await readLibrary()).toEqual({ songs, savedAt: first.savedAt })
})

test('signing out deletes the downloaded library', async () => {
  fakeCaches()
  await downloadLibrary(vi.fn(async () => songs as never))
  forgetCache()
  await vi.waitFor(async () => expect(await readLibrary()).toBeNull())
})
