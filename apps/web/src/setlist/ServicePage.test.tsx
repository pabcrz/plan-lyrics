import { QueryClient, QueryClientProvider, focusManager, onlineManager } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useParams } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { church, mount } from '../calendar/test-utils'
import { fold } from '../ui'
import { ServicePage } from './ServicePage'
import type { Entry, Setlist, Song } from './setlist-api'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-13T18:00:00Z') }) })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

// Solo datos ficticios: ningún título ni autor de la biblioteca real.
const lib: Song[] = [
  { id: 'l1', title: 'Canción de ejemplo', author: 'Autora Uno', bpm: 72 },
  { id: 'l2', title: 'Canción de ejemplo', author: 'Autor Dos' },
  { id: 'l3', title: 'Himno ficticio', author: 'Autor Dos' },
  { id: 'l4', title: 'Tema inventado', author: 'Autora Tres' },
]
const song = (id: string, from: Song, over: Partial<Entry> = {}): Entry => ({ id, kind: 'SONG', song: from, moment: null, key: null, link: null, order: null, momentId: null, ...over })
const moment = (id: string, name: string): Entry => ({ id, kind: 'MOMENT', song: null, moment: name, key: null, link: null, order: null, momentId: null })
/** Un canto suelto, «Ofrenda» con dos cantos, «Oración» con uno, «Anuncios» vacío y otro canto suelto. */
const withMoments = () => [
  song('e1', lib[0], { key: 'G' }),
  moment('m1', 'Ofrenda'),
  song('e3', lib[2], { momentId: 'm1' }),
  song('e4', lib[3], { momentId: 'm1' }),
  moment('m2', 'Oración'),
  song('e5', lib[1], { momentId: 'm2' }),
  moment('m3', 'Anuncios'),
]
const initial = () => [
  song('e1', lib[0], { key: 'G', link: 'https://www.youtube.com/watch?v=ejemplo' }),
  moment('e2', 'Ofrenda'),
  song('e3', lib[2], { key: 'Bbm' }),
]

type Lyr = { key: string | null; sections: Array<{ type: string; typeName: string; label: string | null; text: string; chordPro: string | null; repeat: number }> }
type Options = { title?: string; serviceStatus?: Setlist['service']['status']; blocked?: Record<string, string>; blockedWrite?: boolean; services?: unknown[]; lyrics?: Record<string, Lyr>; moved?: Record<string, Lyr & { semitones: number }>; canEdit?: boolean; canCreateSongs?: boolean; entries?: Entry[]; access?: Setlist['access']; usesPreaching?: boolean; status?: number; staleOnce?: boolean; createSong?: { status: number; body?: unknown } }

/** Servidor ficticio en memoria con las mismas reglas que la API: versión, orden y respuestas completas. */
function stubSetlist(options: Options = {}) {
  const state = { version: 4, entries: options.entries ?? initial(), library: [...lib], stale: options.staleOnce ?? false, next: 100, status: options.serviceStatus ?? (options.canEdit === false ? 'PUBLISHED' : 'DRAFT') as Setlist['service']['status'] }
  const calls: Array<{ method: string; url: string; body?: Record<string, unknown> }> = []
  const blockEnd = (momentId: string) => {
    let at = state.entries.findIndex((item) => item.id === momentId) + 1
    while (state.entries[at]?.momentId === momentId) at += 1
    return at
  }
  const snapshot = (): Setlist => ({
    service: { id: 's1', title: options.title ?? 'Servicio dominical', date: '2026-11-15', slot: 'SINGLE', time: '10:00', status: state.status },
    ...(options.access ? { access: options.access } : {}),
    version: state.version, canEdit: options.canEdit ?? true, canCreateSongs: options.canCreateSongs ?? false, entries: structuredClone(state.entries),
  })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined
    calls.push({ method, url, body })
    const reply = (status: number, payload: unknown) => new Response(JSON.stringify(payload), { status })
    const lyricsUrl = /^\/api\/songs\/([^/]+)\/lyrics(?:\?(.*))?$/.exec(url)
    if (lyricsUrl) {
      const stored = options.lyrics?.[lyricsUrl[1]]
      if (!stored) return reply(200, { version: 0, published: false, key: null, canEdit: true, sections: [] })
      const moved = lyricsUrl[2] ? options.moved?.[lyricsUrl[2]] : stored
      return moved ? reply(200, { version: 1, published: false, canEdit: true, ...moved }) : reply(400, { error: 'Invalid request' })
    }
    if (url === '/api/active-church') return reply(200, { ...church, ...(options.usesPreaching ? { usesPreaching: true } : {}) })
    if (url === '/api/me/song-preferences') return reply(200, [])
    if (url === '/api/services/s1/assignments') return reply(200, { service: { id: 's1', title: 'Servicio dominical', date: '2026-11-15', slot: 'SINGLE', director: null }, assignments: [] })
    if (url.startsWith('/api/services?month=')) return reply(200, options.services ?? [])
    if (url.startsWith('/api/songs')) {
      if (method === 'POST') {
        if (options.createSong) return reply(options.createSong.status, options.createSong.body ?? { error: 'x' })
        const created = { id: `new-${state.next++}`, title: String(body?.title), author: String(body?.author) }
        state.library.push(created)
        return reply(201, created)
      }
      const words = fold(decodeURIComponent(url.split('q=')[1] ?? '')).split('&')[0]!.split(' ').filter(Boolean)
      return reply(200, state.library.filter((item) => words.every((word) => fold(`${item.title} ${item.author}`).includes(word))).map((item) => ({ ...item, ...(options.blocked?.[item.id] ? { blockedBy: options.blocked[item.id] } : {}) })))
    }
    if (options.status) return reply(options.status, { error: 'x' })
    if (url === '/api/services/s1/notice') {
      if (method === 'GET') return reply(200, { pending: state.status === 'DRAFT' ? 'publish' : null })
      state.status = 'PUBLISHED'
      return reply(200, { sent: 2, missed: [
        { name: 'Marta Soto', text: 'Domingo 15: cantas', open: 'app' },
        { name: 'Raúl Paz', text: 'Domingo 15: tocas Bajo', open: 'public' },
        { name: 'Eva Ríos', text: 'Domingo 15: ya no participas', open: null },
        { name: 'Noé Luna', text: 'Domingo 15: diriges', open: 'public-full' },
      ] })
    }
    if (url === '/api/share-links' && method === 'POST') return reply(201, { path: body?.version === 'FULL' ? '/m/enlace-completo' : '/m/enlace-ficticio' })
    if (url === '/api/services/s1' && method === 'PATCH') {
      state.status = body?.status as typeof state.status
      return reply(200, { ...snapshot().service, director: null, songCount: 2 })
    }
    const entryId = /\/entries\/([^/]+)$/.exec(url)?.[1]
    if (url.endsWith('/setlist') && method === 'GET') return reply(200, snapshot())
    if (url.endsWith('/entries') && method === 'POST') {
      if (options.blockedWrite) return reply(409, { error: 'Song repeat rule' })
      const created: Entry = body && 'songId' in body
        ? song(`e${state.next++}`, state.library.find((item) => item.id === body.songId)!, { key: (body.key as string | null) ?? null, link: (body.link as string | null) ?? null, order: (body.order as Entry['order']) ?? null })
        : moment(`e${state.next++}`, String(body?.moment))
      if (typeof body?.momentId === 'string') created.momentId = body.momentId
      const at = created.momentId ? blockEnd(created.momentId) : typeof body?.position === 'number' ? body.position : state.entries.length
      state.entries.splice(at, 0, created)
      state.version += 1
      return reply(201, snapshot())
    }
    if (entryId && method === 'PATCH') {
      const entry = state.entries.find((item) => item.id === entryId)!
      const before = entry.momentId
      Object.assign(entry, body)
      if (body && 'momentId' in body) {
        // Entrar va al final del bloque destino; salir deja el canto suelto justo después de su bloque anterior.
        state.entries = state.entries.filter((item) => item !== entry)
        state.entries.splice(blockEnd(entry.momentId ?? before!), 0, entry)
      }
      return reply(200, snapshot())
    }
    if (entryId && method === 'DELETE') {
      state.entries = state.entries.filter((item) => item.id !== entryId)
      state.entries.forEach((item) => { if (item.momentId === entryId) item.momentId = null })
      state.version += 1
      return reply(200, snapshot())
    }
    if (url.endsWith('/order') && method === 'PUT') {
      if (state.stale) {
        // Otra persona reordenó mientras tanto.
        state.stale = false
        state.entries.reverse()
        state.version += 1
      }
      const ids = body?.entryIds as string[]
      if (body?.version !== state.version) return reply(409, { error: 'Setlist changed', version: state.version })
      state.entries = ids.map((id) => state.entries.find((item) => item.id === id)!)
      state.version += 1
      return reply(200, snapshot())
    }
    return reply(404, { error: 'Not found' })
  }))
  return { calls, state, writes: () => calls.filter((call) => call.method !== 'GET' && !call.url.startsWith('/api/songs')) }
}

let stopEditing: (() => void) | undefined
afterEach(() => stopEditing?.())
/** La pantalla arranca en lectura; casi todas las pruebas son de edición, así que pulsan «Editar» en cuanto aparece. */
function page(reading = false) {
  const view = mount(<Routes><Route path="/servicios/:serviceId" element={<ServicePage />} /><Route path="*" element={<p>Calendario</p>} /></Routes>, '/servicios/s1')
  if (!reading) {
    const observer = new MutationObserver(() => {
      const button = screen.queryByRole('button', { name: 'Editar' })
      if (!button) return
      observer.disconnect()
      fireEvent.click(button)
    })
    observer.observe(document.body, { childList: true, subtree: true })
    stopEditing = () => observer.disconnect()
  }
  return view
}
const titles = () => within(screen.getByRole('list', { name: 'Setlist' })).getAllByRole('listitem').map((row) => row.querySelector('b')?.textContent)
const grip = (label: RegExp) => screen.getByRole('button', { name: label })

// Tres filas de 68 px, una debajo de otra, para medir el arrastre en jsdom.
function layoutRows() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const list = this.parentElement
    const top = this.tagName === 'LI' && list?.getAttribute('aria-label') === 'Setlist' ? Array.from(list.children).indexOf(this) * 68 : 0
    return { top, height: this.tagName === 'LI' ? 68 : 0, bottom: top + 68, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect
  })
}

test('shows the service, the numbered entries in order, and what each one carries', async () => {
  stubSetlist()
  page()
  expect(await screen.findByRole('heading', { name: 'Servicio dominical' })).toBeTruthy()
  expect(screen.getByText('Domingo, 15 de noviembre')).toBeTruthy()
  expect(screen.getByText('Borrador')).toBeTruthy()
  expect(screen.getByText('2 canciones · 1 momento')).toBeTruthy()
  expect(titles()).toEqual(['Canción de ejemplo', 'Ofrenda', 'Himno ficticio'])
  const first = within(screen.getByRole('list', { name: 'Setlist' })).getAllByRole('listitem')[0]
  expect(within(first).getByText('1')).toBeTruthy()
  // Arriba el título y el tono; abajo el autor y el BPM.
  expect(within(first).getByRole('button', { name: /^Editar/ }).textContent).toMatch(/^1Canción de ejemploGAutora Uno72 BPM/)
  expect(within(first).getByText('Autora Uno')).toBeTruthy()
  expect(within(first).getByText('G')).toBeTruthy()
  expect(within(first).getByText('72 BPM')).toBeTruthy()
  expect(within(first).getByText('YouTube')).toBeTruthy()
  // Sin BPM en la biblioteca no se muestra nada.
  const third = within(screen.getByRole('list', { name: 'Setlist' })).getAllByRole('listitem')[2]
  expect(within(third).queryByText(/BPM/)).toBeNull()
  // Un momento sin cantos se lee como bloque vacío.
  expect(screen.getByRole('button', { name: 'Editar Ofrenda' }).textContent).toBe('Ofrenda · Sin cantos')
  expect(screen.getByText(/Los tonos, el BPM y las notas son solo para el equipo/)).toBeTruthy()
  // Sin entrar al modo «Reordenar» no hay asas, así que un dedo que se desplaza por la lista no mueve nada.
  expect(screen.queryByRole('button', { name: /^Mover/ })).toBeNull()
  expect(screen.queryByText(/Arrastra el asa para reordenar/)).toBeNull()
})

test('the Reordenar mode shows the handles and the hint, and Listo hides them again', async () => {
  stubSetlist()
  page()
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  const toggle = screen.getByRole('button', { name: 'Reordenar' })
  expect(toggle.getAttribute('aria-pressed')).toBe('false')
  fireEvent.click(toggle)
  expect(screen.getAllByRole('button', { name: /^Mover/ })).toHaveLength(3)
  expect(screen.getByText(/Arrastra el asa para reordenar/)).toBeTruthy()
  const done = screen.getByRole('button', { name: 'Listo' })
  expect(done.getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(done)
  expect(screen.queryByRole('button', { name: /^Mover/ })).toBeNull()
  expect(screen.getByRole('button', { name: 'Reordenar' })).toBeTruthy()
})

test('with a mouse the handles are always there: nothing to switch on', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(hover: hover) and (pointer: fine)' }))
  stubSetlist()
  page()
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  expect(screen.getAllByRole('button', { name: /^Mover/ })).toHaveLength(3)
  expect(screen.queryByRole('button', { name: 'Reordenar' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Listo' })).toBeNull()
  cleanup()
  // Who cannot edit gets no handles, mouse or not.
  stubSetlist({ canEdit: false })
  page()
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  expect(screen.queryByRole('button', { name: /^Mover/ })).toBeNull()
})

test('the whole song row opens its sheet, the number included', async () => {
  stubSetlist()
  page()
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  const first = within(screen.getByRole('list', { name: 'Setlist' })).getAllByRole('listitem')[0]
  fireEvent.click(within(first).getByText('1'))
  expect(screen.getByRole('dialog')).toBeTruthy()
})

test('a setlist with a single entry has nothing to reorder, and a member never sees the button', async () => {
  stubSetlist({ entries: [song('e1', lib[0])] })
  page()
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  expect(screen.queryByRole('button', { name: 'Reordenar' })).toBeNull()
  cleanup()
  stubSetlist({ canEdit: false })
  page()
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  expect(screen.queryByRole('button', { name: 'Reordenar' })).toBeNull()
})

test('the entry «Propuesta del director» is for whoever edits, and opens its sheet', async () => {
  const server = stubSetlist()
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Propuesta del director' }))
  expect(await screen.findByRole('dialog', { name: 'Propuesta del director' })).toBeTruthy()
  expect(server.calls.some((call) => call.url.startsWith('/api/proposal-links?serviceId=s1'))).toBe(true)
  cleanup()
  stubSetlist({ canEdit: false })
  page()
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  expect(screen.queryByRole('button', { name: 'Propuesta del director' })).toBeNull()
})

test('outside a draft the director link is only found inside «Editar servicio», without creating another', async () => {
  stubSetlist({ serviceStatus: 'PUBLISHED' })
  page()
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  expect(screen.queryByRole('button', { name: 'Propuesta del director' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Editar servicio' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Enlace del director' }))
  expect((await screen.findByRole('dialog', { name: 'Propuesta del director' })).textContent).toContain('ya no está en borrador')
  expect(screen.queryByRole('button', { name: 'Crear enlace' })).toBeNull()
})

test('a song the director typed is marked «Por registrar» for whoever edits', async () => {
  const typed = { ...lib[0]!, author: '', pending: true }
  stubSetlist({ entries: [song('e1', typed)] })
  page()
  expect(await screen.findByText('Por registrar')).toBeTruthy()
})

test('the offered moments are only «Ofrenda», plus a free one', async () => {
  stubSetlist({ entries: [] })
  page()
  fireEvent.click(await screen.findByRole('button', { name: /^Agregar/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'Momento' }))
  expect(screen.getByRole('button', { name: 'Ofrenda' })).toBeTruthy()
  for (const gone of ['Oración', 'Anuncios', 'Lectura bíblica', 'Predicación', 'Santa cena']) expect(screen.queryByRole('button', { name: gone })).toBeNull()
  expect(screen.getByLabelText('Otro momento')).toBeTruthy()
})

test('shows an empty setlist, a missing service and a load failure with retry', async () => {
  stubSetlist({ entries: [] })
  page()
  expect(await screen.findByText('El setlist está vacío')).toBeTruthy()
  cleanup()
  stubSetlist({ status: 404 })
  page()
  expect(await screen.findByText('No encontramos este servicio')).toBeTruthy()
  cleanup()
  stubSetlist({ status: 500 })
  page()
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy()
})

const youtubeSong = (id: string, video: string, over: Partial<Entry> = {}) => song(id, { ...lib[0], id: `l-${id}`, title: `Canto ${id}`, links: ['https://open.spotify.com/track/ejemplo', `https://music.youtube.com/watch?v=${video}`] }, over)

test('in reading mode «Escuchar» opens the whole setlist, in order, on YouTube and on YouTube Music', async () => {
  // The link of the service replaces the ones of the song; a song only on Spotify is left out, and it says so.
  stubSetlist({ canEdit: false, entries: [youtubeSong('e1', 'aaaaaaaaaaa'), moment('m1', 'Ofrenda'), youtubeSong('e2', 'ccccccccccc', { momentId: 'm1', link: 'https://youtu.be/bbbbbbbbbbb?t=3' }), song('e3', lib[2], { link: 'https://open.spotify.com/track/x' })] })
  const server = globalThis.fetch
  const asked: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (!url.startsWith('/api/youtube-list')) return server(url, init)
    asked.push(url)
    return new Response(JSON.stringify({ list: 'TLGGficticio1' }), { status: 200 })
  }))
  page()
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  // The rows carry no links: they are inside each song.
  expect(within(screen.getByRole('list', { name: 'Setlist' })).queryAllByRole('link')).toEqual([])
  expect(asked).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'Escuchar' }))
  const sheet = await screen.findByRole('dialog', { name: 'Escuchar el setlist' })
  expect(within(sheet).getByText('2 de 3 cantos, en el orden del servicio. Los demás no tienen enlace de YouTube.')).toBeTruthy()
  expect(within(sheet).getByRole('link', { name: 'YouTube' }).getAttribute('href')).toBe('https://www.youtube.com/watch_videos?video_ids=aaaaaaaaaaa,bbbbbbbbbbb')
  expect((await within(sheet).findByRole('link', { name: 'YouTube Music' })).getAttribute('href')).toBe('https://music.youtube.com/watch?v=aaaaaaaaaaa&list=TLGGficticio1')
  // Coming back from YouTube, or from a network change, with the sheet open does not ask for another list.
  await act(async () => { focusManager.setFocused(false); focusManager.setFocused(true); onlineManager.setOnline(false); onlineManager.setOnline(true); await new Promise((done) => setTimeout(done, 20)) })
  focusManager.setFocused(undefined)
  expect(asked).toEqual(['/api/youtube-list?ids=aaaaaaaaaaa,bbbbbbbbbbb'])
})

test('without network the sheet says so instead of preparing forever, and the list arrives when the network returns', async () => {
  stubSetlist({ canEdit: false, entries: [youtubeSong('e1', 'aaaaaaaaaaa')] })
  const server = globalThis.fetch
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => (url.startsWith('/api/youtube-list') ? new Response(JSON.stringify({ list: 'TLGGficticio1' }), { status: 200 }) : server(url, init))))
  page()
  const listen = await screen.findByRole('button', { name: 'Escuchar' })
  try {
    act(() => onlineManager.setOnline(false))
    fireEvent.click(listen)
    expect(await screen.findByText('Sin conexión: YouTube Music necesita internet.')).toBeTruthy()
    expect(screen.queryByText('Preparando YouTube Music…')).toBeNull()
  } finally {
    act(() => onlineManager.setOnline(true))
  }
  expect(await screen.findByRole('link', { name: 'YouTube Music' })).toBeTruthy()
})

test('YouTube refuses a request now and then: the sheet asks once more before giving up', async () => {
  stubSetlist({ canEdit: false, entries: [youtubeSong('e1', 'aaaaaaaaaaa')] })
  const server = globalThis.fetch
  let asked = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (!url.startsWith('/api/youtube-list')) return server(url, init)
    return ++asked === 1 ? new Response('{}', { status: 502 }) : new Response(JSON.stringify({ list: 'TLGGficticio1' }), { status: 200 })
  }))
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Escuchar' }))
  expect(await screen.findByRole('link', { name: 'YouTube Music' }, { timeout: 3000 })).toBeTruthy()
  expect(asked).toBe(2)
})

test('opening «Escuchar» again reuses the YouTube Music list for an hour, then asks for a new one', async () => {
  stubSetlist({ canEdit: false, entries: [youtubeSong('e1', 'aaaaaaaaaaa')] })
  const server = globalThis.fetch
  let asked = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => (url.startsWith('/api/youtube-list') ? new Response(JSON.stringify({ list: `TLGGficticio${++asked}` }), { status: 200 }) : server(url, init))))
  page()
  const listen = await screen.findByRole('button', { name: 'Escuchar' })
  const list = () => screen.getByRole('link', { name: 'YouTube Music' }).getAttribute('href')?.split('list=')[1]
  const reopen = async () => {
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Escuchar el setlist' }), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('link', { name: 'YouTube Music' })).toBeNull())
    fireEvent.click(listen)
  }
  fireEvent.click(listen)
  await screen.findByRole('link', { name: 'YouTube Music' })
  await reopen()
  expect(list()).toBe('TLGGficticio1')
  expect(asked).toBe(1)

  vi.setSystemTime(Date.now() + 61 * 60_000)
  await reopen()
  await waitFor(() => expect(list()).toBe('TLGGficticio2'))
  expect(asked).toBe(2)
})

test('if YouTube Music fails the sheet offers each song there, in order, and YouTube still opens; with no YouTube link there is no «Escuchar»', async () => {
  stubSetlist({ canEdit: false, entries: [youtubeSong('e1', 'aaaaaaaaaaa'), song('e3', lib[2], { link: 'https://open.spotify.com/track/x' }), youtubeSong('e2', 'ccccccccccc', { link: 'https://youtu.be/bbbbbbbbbbb?t=3' }), youtubeSong('e1', 'aaaaaaaaaaa', { id: 'e4' })] })
  const server = globalThis.fetch
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => (url.startsWith('/api/youtube-list') ? new Response('{}', { status: 502 }) : server(url, init))))
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Escuchar' }))
  expect(await screen.findByText('No se pudo preparar la lista en YouTube Music. Abre los cantos uno por uno.', {}, { timeout: 3000 })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'YouTube' })).toBeTruthy()
  // The same videos as the list: without the song that is only on Spotify, and with the one that is sung twice.
  const songs = within(screen.getByRole('list', { name: 'Cantos en YouTube Music' })).getAllByRole('link')
  expect(songs.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
    ['1Canto e1', 'https://music.youtube.com/watch?v=aaaaaaaaaaa'],
    ['2Canto e2', 'https://music.youtube.com/watch?v=bbbbbbbbbbb'],
    ['3Canto e1', 'https://music.youtube.com/watch?v=aaaaaaaaaaa'],
  ])
  expect(screen.queryByRole('link', { name: 'YouTube Music' })).toBeNull()
  cleanup()
  stubSetlist({ canEdit: false, entries: [song('e3', lib[2], { link: 'https://open.spotify.com/track/x' })] })
  page()
  await screen.findByRole('link', { name: 'Modo en vivo' })
  expect(screen.queryByRole('button', { name: 'Escuchar' })).toBeNull()
})

test('after the list fails, coming back from a song keeps the songs in place and does not ask again; a new network does', async () => {
  stubSetlist({ canEdit: false, entries: [youtubeSong('e1', 'aaaaaaaaaaa')] })
  const server = globalThis.fetch
  let asked = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (!url.startsWith('/api/youtube-list')) return server(url, init)
    asked++
    return new Response('{}', { status: 502 })
  }))
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Escuchar' }))
  await screen.findByRole('list', { name: 'Cantos en YouTube Music' }, { timeout: 3000 })
  expect(asked).toBe(2)
  try {
    await act(async () => { focusManager.setFocused(false); focusManager.setFocused(true) })
    expect(screen.getByRole('list', { name: 'Cantos en YouTube Music' })).toBeTruthy()
    expect(asked).toBe(2)
    await act(async () => { onlineManager.setOnline(false); onlineManager.setOnline(true) })
    await waitFor(() => expect(asked).toBe(3))
    expect(screen.getByRole('list', { name: 'Cantos en YouTube Music' })).toBeTruthy()
  } finally { focusManager.setFocused(undefined); onlineManager.setOnline(true) }
})

test('an expired YouTube Music list is renewed on coming back; if that fails, the songs take its place', async () => {
  stubSetlist({ canEdit: false, entries: [youtubeSong('e1', 'aaaaaaaaaaa')] })
  const server = globalThis.fetch
  let asked = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (!url.startsWith('/api/youtube-list')) return server(url, init)
    return ++asked <= 2 ? new Response(JSON.stringify({ list: `TLGGficticio${asked}` }), { status: 200 }) : new Response('{}', { status: 502 })
  }))
  const comeBack = () => act(async () => { focusManager.setFocused(false); focusManager.setFocused(true) })
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Escuchar' }))
  await screen.findByRole('link', { name: 'YouTube Music' })
  try {
    vi.setSystemTime(Date.now() + 61 * 60_000)
    await comeBack()
    await waitFor(() => expect(screen.getByRole('link', { name: 'YouTube Music' }).getAttribute('href')).toContain('list=TLGGficticio2'))

    vi.setSystemTime(Date.now() + 61 * 60_000)
    await comeBack()
    expect(await screen.findByRole('list', { name: 'Cantos en YouTube Music' }, { timeout: 3000 })).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'YouTube Music' })).toBeNull()
    expect(asked).toBe(4)
    await comeBack()
    expect(asked).toBe(4)
  } finally { focusManager.setFocused(undefined) }
})

test('opened again without network after a failure, the sheet says there is no network', async () => {
  stubSetlist({ canEdit: false, entries: [youtubeSong('e1', 'aaaaaaaaaaa')] })
  const server = globalThis.fetch
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => (url.startsWith('/api/youtube-list') ? new Response('{}', { status: 502 }) : server(url, init))))
  page()
  const listen = await screen.findByRole('button', { name: 'Escuchar' })
  fireEvent.click(listen)
  await screen.findByRole('list', { name: 'Cantos en YouTube Music' }, { timeout: 3000 })
  fireEvent.keyDown(screen.getByRole('dialog', { name: 'Escuchar el setlist' }), { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('list', { name: 'Cantos en YouTube Music' })).toBeNull())
  try {
    act(() => onlineManager.setOnline(false))
    fireEvent.click(listen)
    expect(await screen.findByText('Sin conexión: YouTube Music necesita internet.')).toBeTruthy()
  } finally { act(() => onlineManager.setOnline(true)) }
})

test('a member only reads: no handle, no add button, and the song opens its own screen', async () => {
  const server = stubSetlist({ canEdit: false })
  mount(<Routes>
    <Route path="/servicios/:serviceId" element={<ServicePage />} />
    <Route path="/canciones/:songId/letra" element={<LyricsRoute />} />
  </Routes>, '/servicios/s1')
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  expect(screen.queryByRole('button', { name: /Mover/ })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Agregar canto o momento' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Ver Canción de ejemplo' }))
  expect(await screen.findByText(/^Letra de l1: Canción de ejemplo/)).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(server.writes()).toEqual([])
})

test('adds a song from the library by title or author, marking the ones already included', async () => {
  const server = stubSetlist()
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar canto o momento' }))
  const sheet = await screen.findByRole('dialog', { name: 'Agregar al setlist' })
  expect(await within(sheet).findByRole('button', { name: /^Agregar Tema inventado, Autora Tres/ })).toBeTruthy()
  // Dos canciones con el mismo título se distinguen por su autor.
  expect(within(sheet).getByRole('button', { name: /^Canción de ejemplo, Autora Uno.*Ya está en el setlist$/ }).hasAttribute('disabled')).toBe(true)
  expect(within(sheet).getByRole('button', { name: /^Agregar Canción de ejemplo, Autor Dos/ }).hasAttribute('disabled')).toBe(false)
  fireEvent.change(within(sheet).getByRole('searchbox', { name: 'Buscar canciones' }), { target: { value: 'CANCION dos' } })
  await waitFor(() => expect(within(sheet).queryByRole('button', { name: /Tema inventado/ })).toBeNull())
  fireEvent.click(within(sheet).getByRole('button', { name: /^Agregar Canción de ejemplo, Autor Dos/ }))
  await waitFor(() => expect(titles()).toEqual(['Canción de ejemplo', 'Ofrenda', 'Himno ficticio', 'Canción de ejemplo']))
  expect(server.writes()).toEqual([{ method: 'POST', url: '/api/services/s1/setlist/entries', body: { songId: 'l2' } }])
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByText('«Canción de ejemplo» agregada')).toBeTruthy()
})

test('a person who cannot edit the library is told so when nothing matches, and gets no quick add', async () => {
  stubSetlist({ canCreateSongs: false })
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar canto o momento' }))
  const sheet = await screen.findByRole('dialog')
  expect(within(sheet).queryByRole('button', { name: 'Agregar canción nueva' })).toBeNull()
  fireEvent.change(await within(sheet).findByRole('searchbox'), { target: { value: 'inexistente' } })
  expect(await within(sheet).findByText(/Ninguna canción coincide\. La biblioteca la edita quien tenga ese acceso\./)).toBeTruthy()
})

test('a library editor creates a song with title and author and adds it to the setlist', async () => {
  const server = stubSetlist({ canCreateSongs: true })
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar canto o momento' }))
  const sheet = await screen.findByRole('dialog')
  fireEvent.change(await within(sheet).findByRole('searchbox'), { target: { value: 'Canto nuevo' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Agregar canción nueva' }))
  expect((within(sheet).getByLabelText('Título') as HTMLInputElement).value).toBe('Canto nuevo')
  fireEvent.change(within(sheet).getByLabelText('Título'), { target: { value: '  ' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Guardar y agregar' }))
  expect(await within(sheet).findByText('Escribe el título.')).toBeTruthy()
  expect(server.writes()).toEqual([])
  fireEvent.change(within(sheet).getByLabelText('Título'), { target: { value: 'Canto nuevo' } })
  fireEvent.change(within(sheet).getByLabelText('Autor (opcional)'), { target: { value: '  Autor Nuevo ' } })
  fireEvent.change(within(sheet).getByLabelText('BPM (opcional)'), { target: { value: '400' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Guardar y agregar' }))
  expect(await within(sheet).findByText('Escribe un número entero de 20 a 300, o déjalo vacío.')).toBeTruthy()
  expect(server.writes()).toEqual([])
  fireEvent.change(within(sheet).getByLabelText('BPM (opcional)'), { target: { value: '96' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Guardar y agregar' }))
  await waitFor(() => expect(titles()).toContain('Canto nuevo'))
  expect(server.calls.filter((call) => call.method === 'POST').map((call) => [call.url, call.body])).toEqual([
    ['/api/songs', { title: 'Canto nuevo', author: 'Autor Nuevo', bpm: 96 }],
    ['/api/services/s1/setlist/entries', { songId: 'new-100' }],
  ])
})

test('quick add reports a song that already exists with the same title and author', async () => {
  const server = stubSetlist({ canCreateSongs: true, createSong: { status: 409, body: { error: 'Song exists' } } })
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar canto o momento' }))
  const sheet = await screen.findByRole('dialog')
  fireEvent.click(await within(sheet).findByRole('button', { name: 'Agregar canción nueva' }))
  fireEvent.change(within(sheet).getByLabelText('Título'), { target: { value: 'Tema inventado' } })
  fireEvent.change(within(sheet).getByLabelText('Autor (opcional)'), { target: { value: 'Autora Tres' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Guardar y agregar' }))
  expect((await within(sheet).findByRole('alert')).textContent).toContain('Ya existe una canción con ese título y autor')
  expect(server.writes()).toEqual([])
})

test('adds a common moment, or a free one that needs a name', async () => {
  const server = stubSetlist({ entries: [] })
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar canto o momento' }))
  const sheet = await screen.findByRole('dialog')
  fireEvent.click(within(sheet).getByRole('button', { name: 'Momento' }))
  fireEvent.click(within(sheet).getByRole('button', { name: 'Agregar' }))
  expect(await within(sheet).findByText('Escribe un nombre.')).toBeTruthy()
  fireEvent.change(within(sheet).getByLabelText('Otro momento'), { target: { value: 'bautismos' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Agregar' }))
  await waitFor(() => expect(titles()).toEqual(['Bautismos']))
  fireEvent.click(screen.getByRole('button', { name: 'Agregar canto o momento' }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Momento' }))
  fireEvent.click(screen.getByRole('button', { name: 'Ofrenda' }))
  await waitFor(() => expect(titles()).toEqual(['Bautismos', 'Ofrenda']))
  expect(server.writes().map((call) => call.body)).toEqual([{ moment: 'Bautismos' }, { moment: 'Ofrenda' }])
  expect(screen.getByText('«Ofrenda» agregado')).toBeTruthy()
})

test('edits the key and the reference link of a song, validating the link before sending', async () => {
  const server = stubSetlist()
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Editar Himno ficticio' }))
  const sheet = await screen.findByRole('dialog', { name: 'Himno ficticio' })
  // Solo se ve el tono actual; las demás opciones se piden aparte.
  expect(within(sheet).queryByRole('button', { name: 'Mayor' })).toBeNull()
  fireEvent.click(within(sheet).getByRole('button', { name: 'Cambiar tono' }))
  expect(within(sheet).getByRole('button', { name: 'Bbm' }).getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(within(sheet).getByRole('button', { name: 'Mayor' }))
  fireEvent.click(within(sheet).getByRole('button', { name: 'F#' }))
  fireEvent.change(within(sheet).getByLabelText(/Enlace de referencia/), { target: { value: 'https://evil.example/youtube.com' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Listo' }))
  expect(await within(sheet).findByText('Pega un enlace de YouTube o Spotify.')).toBeTruthy()
  expect(server.writes()).toEqual([])
  fireEvent.change(within(sheet).getByLabelText(/Enlace de referencia/), { target: { value: 'https://spotify.link/ejemplo' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Listo' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(server.writes()).toEqual([{ method: 'PATCH', url: '/api/services/s1/setlist/entries/e3', body: { key: 'F#', link: 'https://spotify.link/ejemplo' } }])
  expect(await screen.findByText('Spotify')).toBeTruthy()
})

test('renames a moment, and removing an entry can be undone in its place', async () => {
  const server = stubSetlist()
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Editar Ofrenda' }))
  const sheet = await screen.findByRole('dialog', { name: 'Ofrenda' })
  fireEvent.change(within(sheet).getByLabelText('Nombre del momento'), { target: { value: 'Ofrendas' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Listo' }))
  await waitFor(() => expect(titles()[1]).toBe('Ofrendas'))
  fireEvent.click(screen.getByRole('button', { name: 'Editar Canción de ejemplo' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Quitar del setlist' }))
  await waitFor(() => expect(titles()).toEqual(['Ofrendas', 'Himno ficticio']))
  fireEvent.click(await screen.findByRole('button', { name: 'Deshacer' }))
  await waitFor(() => expect(titles()).toEqual(['Canción de ejemplo', 'Ofrendas', 'Himno ficticio']))
  expect(server.writes().map((call) => [call.method, call.body])).toEqual([
    ['PATCH', { moment: 'Ofrendas' }], ['DELETE', undefined],
    ['POST', { songId: 'l1', key: 'G', link: 'https://www.youtube.com/watch?v=ejemplo', position: 0 }],
  ])
})

test('the keyboard alternative moves an entry with the arrow keys, announces it and keeps the focus on the handle', async () => {
  const server = stubSetlist()
  page()
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  fireEvent.click(screen.getByRole('button', { name: 'Reordenar' }))
  const handle = grip(/Mover Canción de ejemplo\. Posición 1 de 3\. Usa las flechas arriba y abajo/)
  handle.focus()
  fireEvent.keyDown(handle, { key: 'ArrowUp' }) // ya es la primera: no hace nada
  expect(server.writes()).toEqual([])
  fireEvent.keyDown(handle, { key: 'ArrowDown' })
  await waitFor(() => expect(titles()).toEqual(['Ofrenda', 'Canción de ejemplo', 'Himno ficticio']))
  expect(server.writes()).toEqual([{ method: 'PUT', url: '/api/services/s1/setlist/order', body: { version: 4, entryIds: ['e2', 'e1', 'e3'] } }])
  expect(screen.getByText('Canción de ejemplo, posición 2 de 3')).toBeTruthy()
  expect(document.activeElement).toBe(grip(/Mover Canción de ejemplo\. Posición 2 de 3/))
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
  await waitFor(() => expect(titles()).toEqual(['Ofrenda', 'Himno ficticio', 'Canción de ejemplo']))
  // El segundo envío usa la versión que dejó el primero.
  expect(server.writes()[1].body).toEqual({ version: 5, entryIds: ['e2', 'e3', 'e1'] })
})

test('dragging the right-hand handle follows the pointer and drops the entry in its new place', async () => {
  const server = stubSetlist()
  layoutRows()
  page()
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  fireEvent.click(screen.getByRole('button', { name: 'Reordenar' }))
  const handle = grip(/Mover Canción de ejemplo/)
  fireEvent.pointerDown(handle, { pointerId: 1, pointerType: 'touch', button: 0, clientY: 34 })
  fireEvent.pointerMove(handle, { pointerId: 1, pointerType: 'touch', clientY: 34 + 100 })
  const rows = within(screen.getByRole('list', { name: 'Setlist' })).getAllByRole('listitem')
  expect(rows[0].style.transform).toBe('translateY(100px)')
  expect(rows[1].style.transform).toBe('translateY(-68px)') // la fila 1 se aparta
  expect(rows[2].style.transform).toBe('')
  fireEvent.pointerMove(handle, { pointerId: 1, pointerType: 'touch', clientY: 34 + 150 })
  expect(rows[2].style.transform).toBe('translateY(-68px)')
  fireEvent.pointerUp(handle, { pointerId: 1, pointerType: 'touch' })
  await waitFor(() => expect(titles()).toEqual(['Ofrenda', 'Himno ficticio', 'Canción de ejemplo']))
  expect(server.writes()).toEqual([{ method: 'PUT', url: '/api/services/s1/setlist/order', body: { version: 4, entryIds: ['e2', 'e3', 'e1'] } }])
  expect(within(screen.getByRole('list', { name: 'Setlist' })).getAllByRole('listitem')[0].style.transform).toBe('')
})

test('a drag cancelled with Escape or dropped where it started changes nothing', async () => {
  const server = stubSetlist()
  layoutRows()
  page()
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  fireEvent.click(screen.getByRole('button', { name: 'Reordenar' }))
  const handle = grip(/Mover Himno ficticio/)
  fireEvent.pointerDown(handle, { pointerId: 1, pointerType: 'touch', button: 0, clientY: 170 })
  fireEvent.pointerMove(handle, { pointerId: 1, pointerType: 'touch', clientY: 20 })
  fireEvent.keyDown(document, { key: 'Escape' })
  fireEvent.pointerUp(handle, { pointerId: 1, pointerType: 'touch' })
  fireEvent.pointerDown(handle, { pointerId: 2, pointerType: 'touch', button: 0, clientY: 170 })
  fireEvent.pointerMove(handle, { pointerId: 2, pointerType: 'touch', clientY: 180 })
  fireEvent.pointerUp(handle, { pointerId: 2, pointerType: 'touch' })
  fireEvent.pointerDown(handle, { pointerId: 3, pointerType: 'touch', button: 0, clientY: 170 })
  fireEvent.pointerMove(handle, { pointerId: 3, pointerType: 'touch', clientY: 20 })
  fireEvent.pointerCancel(handle, { pointerId: 3, pointerType: 'touch' })
  expect(titles()).toEqual(['Canción de ejemplo', 'Ofrenda', 'Himno ficticio'])
  expect(server.writes()).toEqual([])
})

test('when someone else reordered meanwhile the server rejects the change and the screen shows the current order', async () => {
  stubSetlist({ staleOnce: true })
  page()
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  fireEvent.click(screen.getByRole('button', { name: 'Reordenar' }))
  const handle = grip(/Mover Canción de ejemplo/)
  fireEvent.keyDown(handle, { key: 'ArrowDown' })
  expect((await screen.findByRole('alert')).textContent).toContain('El setlist cambió mientras lo ordenabas')
  await waitFor(() => expect(titles()).toEqual(['Himno ficticio', 'Ofrenda', 'Canción de ejemplo']))
})

function LyricsRoute() {
  const location = useLocation()
  const { songId } = useParams()
  const state = location.state as { title: string; back: string; key?: string }
  return <><p>{`Letra de ${songId}: ${state.title}, desde ${state.back}${state.key ? `, tono ${state.key}` : ''}`}</p><pre data-testid="nav-state">{JSON.stringify(state)}</pre></>
}

test('in reading, a song opens its screen with the title, the way back, the key and what the service says about it', async () => {
  stubSetlist({ canEdit: false, entries: [song('e1', lib[0], { key: 'G', link: 'https://youtu.be/servicio', order: [{ ref: 'verso-1', times: 2 }] })] })
  mount(<Routes>
    <Route path="/servicios/:serviceId" element={<ServicePage />} />
    <Route path="/canciones/:songId/letra" element={<LyricsRoute />} />
  </Routes>, '/servicios/s1')
  fireEvent.click(await screen.findByRole('button', { name: 'Ver Canción de ejemplo' }))
  expect(await screen.findByText('Letra de l1: Canción de ejemplo, desde /servicios/s1, tono G')).toBeTruthy()
  expect(JSON.parse(screen.getByTestId('nav-state').textContent!)).toEqual({
    title: 'Canción de ejemplo', back: '/servicios/s1', key: 'G', link: 'https://youtu.be/servicio', order: [{ ref: 'verso-1', times: 2 }], serviceId: 's1', entryId: 'e1', canEditService: false,
  })
})

test('whoever can edit also opens the song screen in reading, but still opens the sheet in edit mode', async () => {
  stubSetlist()
  mount(<Routes>
    <Route path="/servicios/:serviceId" element={<ServicePage />} />
    <Route path="/canciones/:songId/letra" element={<LyricsRoute />} />
  </Routes>, '/servicios/s1')
  fireEvent.click(await screen.findByRole('button', { name: 'Ver Canción de ejemplo' }))
  await screen.findByText(/^Letra de l1/)
  expect(JSON.parse(screen.getByTestId('nav-state').textContent!).canEditService).toBe(true)
  cleanup()
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Editar Canción de ejemplo' }))
  expect(await screen.findByRole('dialog')).toBeTruthy()
})

test('a moment has no lyrics to open', async () => {
  stubSetlist()
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Editar Ofrenda' }))
  const sheet = await screen.findByRole('dialog', { name: 'Ofrenda' })
  expect(within(sheet).queryByRole('link', { name: 'Ver letra' })).toBeNull()
})

// Letra ficticia con acordes: base en G, y lo que devolvería el servidor al pedirla en A.
const based = (key: string | null): Lyr => ({ key, sections: [{ type: 'verso', typeName: 'Verso', label: null, text: 'Primera línea de ejemplo', chordPro: '[G]Primera línea [Em]de ejemplo', repeat: 1 }] })
const inA: Lyr & { semitones: number } = { key: 'A', semitones: 2, sections: [{ type: 'verso', typeName: 'Verso', label: null, text: 'Primera línea de ejemplo', chordPro: '[A]Primera línea [F#m]de ejemplo', repeat: 1 }] }

test('the key of a service offers only keys of the same mode as the song, with a short preview in the chosen one', async () => {
  const server = stubSetlist({ lyrics: { l1: based('G') }, moved: { 'toKey=A': inA } })
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Editar Canción de ejemplo' }))
  const sheet = await screen.findByRole('dialog', { name: 'Canción de ejemplo' })
  const picker = await within(sheet).findByRole('group', { name: 'Tonalidad en este servicio' })
  expect(await within(picker).findByText('G')).toBeTruthy()
  expect(within(picker).getAllByRole('button').map((button) => button.textContent)).toEqual(['Cambiar tono'])
  fireEvent.click(within(picker).getByRole('button', { name: 'Cambiar tono' }))
  const keys = within(within(picker).getByRole('group', { name: 'Tonalidades' }))
  expect((await keys.findByRole('button', { name: 'G' })).getAttribute('aria-pressed')).toBe('true')
  expect(keys.getAllByRole('button').map((button) => button.textContent)).toEqual(['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'])
  expect(within(sheet).queryByRole('button', { name: 'Menor' })).toBeNull()
  expect(within(sheet).getByText(/está en G \(mayor\)/)).toBeTruthy()
  fireEvent.click(keys.getByRole('button', { name: 'A' }))
  const preview = await within(sheet).findByRole('region', { name: 'Vista previa en A' })
  expect(within(preview).getByText('F#m').parentElement?.textContent).toBe('F#mde ejemplo')
  fireEvent.click(within(sheet).getByRole('button', { name: 'Listo' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(server.writes()).toEqual([{ method: 'PATCH', url: '/api/services/s1/setlist/entries/e1', body: { key: 'A' } }])
})

test('a minor song offers only minor keys', async () => {
  stubSetlist({ lyrics: { l3: based('Em') } })
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Editar Himno ficticio' }))
  fireEvent.click(within(await screen.findByRole('group', { name: 'Tonalidad en este servicio' })).getByRole('button', { name: 'Cambiar tono' }))
  const keys = within(screen.getByRole('group', { name: 'Tonalidades' }))
  await keys.findByRole('button', { name: 'Em' })
  expect(keys.getAllByRole('button').map((button) => button.textContent)).toEqual(['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'])
})

test('a key saved before in another mode is kept, not cleared, and the sheet warns that it will not transpose', async () => {
  const server = stubSetlist({ lyrics: { l3: based('Em') }, entries: [song('e3', lib[2], { key: 'Bb' })] })
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Editar Himno ficticio' }))
  const sheet = await screen.findByRole('dialog', { name: 'Himno ficticio' })
  expect(await within(sheet).findByText(/Bb es de otro modo/)).toBeTruthy()
  fireEvent.click(within(sheet).getByRole('button', { name: 'Listo' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(server.writes()).toEqual([])
})

test('a song without a saved key keeps the free choice of mode and key', async () => {
  stubSetlist({ lyrics: { l1: based(null) } })
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Editar Canción de ejemplo' }))
  const sheet = await screen.findByRole('dialog', { name: 'Canción de ejemplo' })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Cambiar tono' }))
  expect(within(sheet).getByRole('button', { name: 'Menor' })).toBeTruthy()
  expect(within(sheet).queryByRole('region', { name: /Vista previa/ })).toBeNull()
})

const withoutDirector = [{ id: 's1', title: 'Servicio dominical', date: '2026-11-15', slot: 'SINGLE', time: '10:00', status: 'DRAFT', director: null, songCount: 0 }]

test('a service created with only its preaching says «Sin director» and lets editors assign one; members only read it', async () => {
  stubSetlist({ services: withoutDirector })
  page()
  expect(await screen.findByText('Sin asignar')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Asignar director' })).toBeTruthy()
  cleanup(); vi.unstubAllGlobals()
  stubSetlist({ services: withoutDirector, canEdit: false })
  page()
  expect(await screen.findByText('Sin asignar')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Asignar director' })).toBeNull()
})

test('with the strict repetition rule the picker shows what cannot go in this service as unavailable, with the reason', async () => {
  const server = stubSetlist({ blocked: { l2: '2026-11-08' } })
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar canto o momento' }))
  const sheet = await screen.findByRole('dialog', { name: 'Agregar al setlist' })
  const blocked = await within(sheet).findByRole('button', { name: /No disponible: la regla de repetición/ }) as HTMLButtonElement
  expect(blocked.disabled).toBe(true)
  expect(within(blocked).getByText(/No disponible: usada el dom 8 nov/)).toBeTruthy()
  fireEvent.click(blocked)
  expect(server.writes()).toEqual([])
  // The picker asks about this very service, so the server can apply the rule to it.
  expect(server.calls.some((call) => call.url.startsWith('/api/songs?') && call.url.includes('serviceId=s1'))).toBe(true)
})

test('the server refusing a song by the repetition rule is explained', async () => {
  stubSetlist({ blockedWrite: true })
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar canto o momento' }))
  const sheet = await screen.findByRole('dialog', { name: 'Agregar al setlist' })
  fireEvent.click(await within(sheet).findByRole('button', { name: /^Agregar Tema inventado/ }))
  expect((await screen.findByRole('alert')).textContent).toContain('no puede repetirse todavía')
})

test('the «lo interno no se publica» notice shows once to whoever edits, and never again', async () => {
  localStorage.removeItem('plan-lyrics.seen.internal-notice')
  stubSetlist()
  page()
  expect(await screen.findByText('Lo interno no se publica')).toBeTruthy()
  cleanup()
  stubSetlist()
  page()
  await screen.findByText('Servicio dominical')
  expect(screen.queryByText('Lo interno no se publica')).toBeNull()
  // A reader never needs it.
  localStorage.removeItem('plan-lyrics.seen.internal-notice')
  cleanup()
  stubSetlist({ canEdit: false })
  page()
  await screen.findByText('Servicio dominical')
  expect(screen.queryByText('Lo interno no se publica')).toBeNull()
  localStorage.clear()
})

test('a service the active church no longer has shows only the notice, not the setlist kept from before', async () => {
  stubSetlist()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/servicios/s1']}><Routes><Route path="/servicios/:serviceId" element={<ServicePage />} /></Routes></MemoryRouter></QueryClientProvider>)
  await screen.findByRole('list', { name: 'Setlist' })
  stubSetlist({ status: 404 })
  void client.invalidateQueries({ queryKey: ['setlist'] })
  await screen.findByText('No encontramos este servicio')
  expect(screen.queryByRole('list', { name: 'Setlist' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Editar servicio' })).toBeNull()
})

test('a saved service of another church shows its director and says whose it is', async () => {
  stubSetlist()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(['agenda'], [{ id: 's1', title: 'Servicio dominical', date: '2026-11-15', slot: 'SINGLE', time: '10:00', status: 'DRAFT', director: { id: 'p9', name: 'Marta Soto' }, songCount: 2, churchId: 'otra', churchName: 'Iglesia de Cristo' }])
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/servicios/s1']}><Routes><Route path="/servicios/:serviceId" element={<ServicePage />} /></Routes></MemoryRouter></QueryClientProvider>)
  expect(await screen.findByText('Marta Soto')).toBeTruthy()
  expect(screen.getByText('Servicio de Iglesia de Cristo')).toBeTruthy()
})

const ordered = { key: null, sections: [
  { ref: 'estrofa', type: 'verso', typeName: 'Verso', label: '1', text: 'Estrofa inventada', chordPro: null, repeat: 1 },
  { ref: 'coro', type: 'coro', typeName: 'Coro', label: null, text: 'Coro inventado', chordPro: null, repeat: 1 },
] }

test('an editor gives a song its own order for this service and goes back to the original', async () => {
  const server = stubSetlist({ lyrics: { l1: ordered } })
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Editar Canción de ejemplo' }))
  const sheet = await screen.findByRole('dialog')
  fireEvent.click(await within(sheet).findByRole('button', { name: 'Cambiar el orden para este servicio' }))
  // Cada sección se nombra con su tipo y su numeración.
  expect(within(sheet).getByRole('button', { name: 'Agregar Verso 1 al orden' })).toBeTruthy()
  fireEvent.click(within(sheet).getByRole('button', { name: 'Quitar entrada 1' }))
  fireEvent.click(within(sheet).getByRole('button', { name: 'Más veces: entrada 1' }))
  fireEvent.click(within(sheet).getByRole('button', { name: 'Listo' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(server.writes()).toEqual([{ method: 'PATCH', url: '/api/services/s1/setlist/entries/e1', body: { order: [{ ref: 'coro', times: 2 }] } }])
  expect(screen.getByText('Orden propio')).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Editar Canción de ejemplo' }))
  const again = await screen.findByRole('dialog')
  fireEvent.click(await within(again).findByRole('button', { name: 'Volver al orden original' }))
  fireEvent.click(within(again).getByRole('button', { name: 'Listo' }))
  await waitFor(() => expect(screen.queryByText('Orden propio')).toBeNull())
  expect(server.writes().at(-1)?.body).toEqual({ order: null })
})

test('opening the order panel without changing it saves nothing, and undoing a removal keeps the own order', async () => {
  const own = [{ ref: 'coro', times: 2 }]
  const server = stubSetlist({ lyrics: { l1: ordered }, entries: [song('e1', lib[0], { order: own })] })
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Editar Canción de ejemplo' }))
  const sheet = await screen.findByRole('dialog')
  fireEvent.click(await within(sheet).findByRole('button', { name: 'Cambiar el orden para este servicio' }))
  fireEvent.click(within(sheet).getByRole('button', { name: 'Listo' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(server.writes()).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'Editar Canción de ejemplo' }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Quitar del setlist' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Deshacer' }))
  await waitFor(() => expect(screen.getByText('Orden propio')).toBeTruthy())
  expect(server.writes().at(-1)?.body).toMatchObject({ songId: 'l1', order: own })
})

// ---------- Momentos con cantos ----------

const block = (name: string) => screen.getByRole('list', { name: `Cantos de ${name}` })
const blockTitles = (name: string) => within(block(name)).getAllByRole('listitem').map((row) => row.querySelector('b')?.textContent)
const rowOf = (title: string) => screen.getByRole('button', { name: `Editar ${title}` }).closest('li')!

test('a moment is a block with its songs inside, «Ofrenda · 2 cantos», and the songs are numbered straight through', async () => {
  stubSetlist({ entries: withMoments() })
  page()
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  expect(screen.getByText('4 canciones · 3 momentos')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Editar Ofrenda' }).textContent).toBe('Ofrenda · 2 cantos')
  expect(screen.getByRole('button', { name: 'Editar Oración' }).textContent).toBe('Oración · 1 canto')
  expect(screen.getByRole('button', { name: 'Editar Anuncios' }).textContent).toBe('Anuncios · Sin cantos')
  expect(blockTitles('Ofrenda')).toEqual(['Himno ficticio', 'Tema inventado'])
  expect(blockTitles('Oración')).toEqual(['Canción de ejemplo'])
  expect(within(block('Anuncios')).queryAllByRole('listitem')).toEqual([])
  // Los cantos llevan número corrido; los momentos, ninguno.
  expect(within(rowOf('Himno ficticio')).getByText('2')).toBeTruthy()
  expect(within(rowOf('Tema inventado')).getByText('3')).toBeTruthy()
  expect(within(within(block('Oración')).getAllByRole('listitem')[0]).getByText('4')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Editar Ofrenda' }).closest('li')!.textContent).not.toMatch(/^\d/)
  expect(screen.getByRole('button', { name: 'Agregar canto a Ofrenda' })).toBeTruthy()
})

test('a member sees the blocks but cannot add songs to a moment', async () => {
  stubSetlist({ entries: withMoments(), canEdit: false })
  page()
  expect((await screen.findByRole('button', { name: 'Ver Ofrenda' })).textContent).toBe('Ofrenda · 2 cantos')
  expect(screen.queryByRole('button', { name: /Agregar canto/ })).toBeNull()
})

test('«Agregar canto» of a moment searches the library and adds the song at the end of that block', async () => {
  const server = stubSetlist({ entries: [moment('m1', 'Ofrenda'), song('e3', lib[2], { momentId: 'm1' }), song('e1', lib[0])] })
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar canto a Ofrenda' }))
  const sheet = await screen.findByRole('dialog', { name: 'Agregar canto a Ofrenda' })
  expect(within(sheet).queryByRole('button', { name: 'Momento' })).toBeNull()
  fireEvent.click(await within(sheet).findByRole('button', { name: /^Agregar Tema inventado, Autora Tres/ }))
  await waitFor(() => expect(blockTitles('Ofrenda')).toEqual(['Himno ficticio', 'Tema inventado']))
  expect(server.writes()).toEqual([{ method: 'POST', url: '/api/services/s1/setlist/entries', body: { songId: 'l4', momentId: 'm1' } }])
  expect(screen.getByRole('button', { name: 'Editar Ofrenda' }).textContent).toBe('Ofrenda · 2 cantos')
})

test('the «Momento» selector of a song puts it in a moment or takes it out', async () => {
  const server = stubSetlist({ entries: withMoments() })
  page()
  fireEvent.click((await screen.findAllByRole('button', { name: 'Editar Canción de ejemplo' }))[0])
  let sheet = await screen.findByRole('dialog', { name: 'Canción de ejemplo' })
  const select = within(sheet).getByLabelText('Momento') as HTMLSelectElement
  expect([...select.options].map((option) => option.text)).toEqual(['Ninguno', 'Ofrenda', 'Oración', 'Anuncios'])
  expect(select.value).toBe('')
  fireEvent.change(select, { target: { value: 'm3' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Listo' }))
  await waitFor(() => expect(blockTitles('Anuncios')).toEqual(['Canción de ejemplo']))
  fireEvent.click(screen.getByRole('button', { name: 'Editar Himno ficticio' }))
  sheet = await screen.findByRole('dialog', { name: 'Himno ficticio' })
  fireEvent.change(within(sheet).getByLabelText('Momento'), { target: { value: '' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Listo' }))
  await waitFor(() => expect(blockTitles('Ofrenda')).toEqual(['Tema inventado']))
  expect(server.writes().map((call) => [call.method, call.url, call.body])).toEqual([
    ['PATCH', '/api/services/s1/setlist/entries/e1', { momentId: 'm3' }],
    ['PATCH', '/api/services/s1/setlist/entries/e3', { momentId: null }],
  ])
  // Suelto, justo después de su bloque anterior.
  expect(titles()).toEqual(['Ofrenda', 'Tema inventado', 'Himno ficticio', 'Oración', 'Canción de ejemplo', 'Anuncios', 'Canción de ejemplo'])
})

test('without moments the song sheet has no «Momento» selector, and a moment never has one', async () => {
  stubSetlist({ entries: [song('e1', lib[0])] })
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Editar Canción de ejemplo' }))
  expect(within(await screen.findByRole('dialog')).queryByLabelText('Momento')).toBeNull()
  cleanup()
  stubSetlist()
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Editar Ofrenda' }))
  expect(within(await screen.findByRole('dialog')).queryByLabelText('Momento')).toBeNull()
})

test('removing a moment says its songs stay, and they stay in place as loose songs', async () => {
  const server = stubSetlist({ entries: withMoments() })
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Editar Ofrenda' }))
  const sheet = await screen.findByRole('dialog', { name: 'Ofrenda' })
  expect(within(sheet).getByText('Si lo quitas, sus 2 cantos quedan en el setlist, sueltos y en el mismo lugar.')).toBeTruthy()
  fireEvent.click(within(sheet).getByRole('button', { name: 'Quitar del setlist' }))
  await waitFor(() => expect(screen.queryByRole('list', { name: 'Cantos de Ofrenda' })).toBeNull())
  expect(titles()).toEqual(['Canción de ejemplo', 'Himno ficticio', 'Tema inventado', 'Oración', 'Canción de ejemplo', 'Anuncios'])
  expect(server.writes()).toEqual([{ method: 'DELETE', url: '/api/services/s1/setlist/entries/m1', body: undefined }])
})

test('undoing the removal of a moment brings it back with its songs inside', async () => {
  const server = stubSetlist({ entries: withMoments() })
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Editar Ofrenda' }))
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Ofrenda' })).getByRole('button', { name: 'Quitar del setlist' }))
  await waitFor(() => expect(screen.queryByRole('list', { name: 'Cantos de Ofrenda' })).toBeNull())
  fireEvent.click(await screen.findByRole('button', { name: 'Deshacer' }))
  await waitFor(() => expect(blockTitles('Ofrenda')).toEqual(['Himno ficticio', 'Tema inventado']))
  expect(titles()).toEqual(['Canción de ejemplo', 'Ofrenda', 'Himno ficticio', 'Tema inventado', 'Oración', 'Canción de ejemplo', 'Anuncios'])
  expect(server.writes().slice(1).map((call) => [call.method, call.body])).toEqual([
    ['POST', { moment: 'Ofrenda', position: 1 }], ['PATCH', { momentId: 'e100' }], ['PATCH', { momentId: 'e100' }],
  ])
})

test('undoing the removal of a song in a moment puts it back in its exact place', async () => {
  const server = stubSetlist({ entries: withMoments() })
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Editar Himno ficticio' }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Quitar del setlist' }))
  await waitFor(() => expect(blockTitles('Ofrenda')).toEqual(['Tema inventado']))
  fireEvent.click(await screen.findByRole('button', { name: 'Deshacer' }))
  await waitFor(() => expect(blockTitles('Ofrenda')).toEqual(['Himno ficticio', 'Tema inventado']))
  expect(server.writes().at(-1)?.body).toEqual({ version: 6, entryIds: ['e1', 'm1', 'e100', 'e4', 'm2', 'e5', 'm3'] })
})

test('with the keyboard a moment moves with all its songs, and a song moves only within its level', async () => {
  const server = stubSetlist({ entries: [song('e1', lib[0]), moment('m1', 'Ofrenda'), song('e3', lib[2], { momentId: 'm1' }), song('e4', lib[3], { momentId: 'm1' }), song('e5', lib[1])] })
  page()
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  fireEvent.click(screen.getByRole('button', { name: 'Reordenar' }))
  const order = () => (server.writes().at(-1)?.body as { entryIds: string[] }).entryIds
  // El primer canto del bloque no sale hacia arriba; baja dentro del bloque.
  fireEvent.keyDown(grip(/Mover Himno ficticio\. Posición 1 de 2/), { key: 'ArrowUp' })
  expect(server.writes()).toEqual([])
  fireEvent.keyDown(grip(/Mover Himno ficticio\. Posición 1 de 2/), { key: 'ArrowDown' })
  await waitFor(() => expect(blockTitles('Ofrenda')).toEqual(['Tema inventado', 'Himno ficticio']))
  expect(order()).toEqual(['e1', 'm1', 'e4', 'e3', 'e5'])
  // El último canto del bloque tampoco sale hacia abajo.
  fireEvent.keyDown(grip(/Mover Himno ficticio\. Posición 2 de 2/), { key: 'ArrowDown' })
  expect(server.writes()).toHaveLength(1)
  // El momento sube con sus cantos.
  fireEvent.keyDown(grip(/Mover Ofrenda\. Posición 2 de 3/), { key: 'ArrowUp' })
  await waitFor(() => expect(order()).toEqual(['m1', 'e4', 'e3', 'e1', 'e5']))
  // Un canto suelto salta el bloque entero, sin entrar en él.
  fireEvent.keyDown(grip(/Mover Canción de ejemplo\. Posición 2 de 3/), { key: 'ArrowUp' })
  await waitFor(() => expect(order()).toEqual(['e1', 'm1', 'e4', 'e3', 'e5']))
  expect(blockTitles('Ofrenda')).toEqual(['Tema inventado', 'Himno ficticio'])
})

test('dragging a moment carries its whole block', async () => {
  const server = stubSetlist({ entries: [song('e1', lib[0]), moment('m1', 'Ofrenda'), song('e3', lib[2], { momentId: 'm1' }), song('e4', lib[3], { momentId: 'm1' }), song('e5', lib[1])] })
  // Cada fila mide 68 px; un bloque mide su encabezado más sus cantos.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const list = this.parentElement
    let top = 0
    let height = 0
    if (this.tagName === 'LI' && list?.getAttribute('aria-label') === 'Setlist') {
      const size = (item: Element) => 68 * (1 + item.querySelectorAll('li').length)
      top = Array.from(list.children).slice(0, Array.from(list.children).indexOf(this)).reduce((sum, item) => sum + size(item), 0)
      height = size(this)
    }
    return { top, height, bottom: top + height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect
  })
  page()
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  fireEvent.click(screen.getByRole('button', { name: 'Reordenar' }))
  const handle = grip(/Mover Ofrenda/)
  fireEvent.pointerDown(handle, { pointerId: 1, pointerType: 'touch', button: 0, clientY: 100 })
  fireEvent.pointerMove(handle, { pointerId: 1, pointerType: 'touch', clientY: 100 + 150 })
  fireEvent.pointerUp(handle, { pointerId: 1, pointerType: 'touch' })
  await waitFor(() => expect(server.writes()).toEqual([{ method: 'PUT', url: '/api/services/s1/setlist/order', body: { version: 4, entryIds: ['e1', 'e5', 'm1', 'e3', 'e4'] } }]))
  expect(blockTitles('Ofrenda')).toEqual(['Himno ficticio', 'Tema inventado'])
})

/** Las opciones de compartir viven detrás de un solo botón. */
const openShare = async () => fireEvent.click(await screen.findByRole('button', { name: 'Compartir' }))

test('a service is downloaded for offline use only when asked, and says when', async () => {
  const lyr: Lyr = { key: 'G', sections: [{ type: 'verso', typeName: 'Verso', label: null, text: 'Línea inventada', chordPro: '[G]Línea inventada', repeat: 1 }] }
  const server = stubSetlist({ lyrics: { [lib[0]!.id]: lyr, [lib[2]!.id]: { ...lyr, key: 'Bbm' } } })
  page()
  await openShare()
  const button = await screen.findByRole('button', { name: 'Disponible sin conexión' })
  const asked = () => server.calls.filter(({ url }) => url.includes('/lyrics') || url === '/api/me/song-preferences').map(({ url }) => url)
  expect(asked()).toEqual([])
  fireEvent.click(button)
  expect(await screen.findByText(/^Guardado · /)).toBeTruthy()
  expect(asked().sort()).toEqual([`/api/songs/${lib[0]!.id}/lyrics`, `/api/songs/${lib[2]!.id}/lyrics`, '/api/me/song-preferences'].sort())
  expect(server.calls.some(({ url }) => /toKey|semitones/.test(url))).toBe(false)
  expect(screen.getByRole('button', { name: 'Actualizar copia' })).toBeTruthy()
})

test('closing «Compartir» does not forget that the copy was saved', async () => {
  stubSetlist()
  page()
  await openShare()
  fireEvent.click(await screen.findByRole('button', { name: 'Disponible sin conexión' }))
  expect(await screen.findByText(/^Guardado · /)).toBeTruthy()
  fireEvent.keyDown(document, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Actualizar copia' })).toBeNull())
  await openShare()
  expect(screen.getByRole('button', { name: 'Actualizar copia' })).toBeTruthy()
  expect(screen.getByText(/^Guardado · /)).toBeTruthy()
})

test('a download that misses something says so', async () => {
  stubSetlist()
  const server = globalThis.fetch as unknown as (url: string, init?: RequestInit) => Promise<Response>
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => (url.includes('/lyrics') ? Promise.reject(new TypeError('Failed to fetch')) : server(url, init))))
  page()
  await openShare()
  fireEvent.click(await screen.findByRole('button', { name: 'Disponible sin conexión' }))
  expect(await screen.findByText('No se pudo descargar todo. Revisa tu conexión e inténtalo de nuevo.')).toBeTruthy()
})

test('a draft says so and whoever edits publishes it; a member never gets the button', async () => {
  const server = stubSetlist()
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Publicar y avisar' }))
  await waitFor(() => expect(screen.queryByText('Borrador')).toBeNull())
  expect(await screen.findByText('Avisamos a 2 personas')).toBeTruthy()
  expect(server.writes()).toEqual([
    { method: 'POST', url: '/api/services/s1/notice', body: undefined },
    { method: 'POST', url: '/api/share-links', body: { version: 'PRAISE', scope: { kind: 'service', serviceId: 's1' }, blocks: { keys: true, people: true } } },
    { method: 'POST', url: '/api/share-links', body: { version: 'FULL', scope: { kind: 'service', serviceId: 's1' }, blocks: { keys: true, people: true } } },
  ])
  expect(screen.queryByRole('button', { name: 'Publicar y avisar' })).toBeNull()
  const message = (name: string) => decodeURIComponent(screen.getByRole('link', { name: `Avisar a ${name} por WhatsApp` }).getAttribute('href')!)
  // Sin cuenta la app le pediría iniciar sesión: va el enlace público. Quien salió del servicio no recibe enlace.
  expect(message('Raúl Paz')).toMatch(/Raúl Paz, Domingo 15: tocas Bajo\. http:\/\/[^ ]+\/m\/enlace-ficticio$/)
  // Quien además predica recibe el servicio completo.
  expect(message('Noé Luna')).toMatch(/\/m\/enlace-completo$/)
  expect(message('Eva Ríos')).toBe('https://wa.me/?text=Eva Ríos, Domingo 15: ya no participas.')
  expect(screen.getByRole('link', { name: 'Avisar a Marta Soto por WhatsApp' }).getAttribute('href')).toMatch(/^https:\/\/wa\.me\/\?text=Marta%20Soto%2C%20Domingo%2015%3A%20cantas\./)
  expect(decodeURIComponent(screen.getByRole('link', { name: 'Avisar a Marta Soto por WhatsApp' }).getAttribute('href')!)).toMatch(/\/servicios\/s1\?iglesia=/)
  cleanup()
  stubSetlist({ canEdit: false })
  page()
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  expect(screen.queryByRole('button', { name: 'Publicar y avisar' })).toBeNull()
})

test('a published service with changes offers to tell the team', async () => {
  stubSetlist()
  const server = globalThis.fetch as unknown as (url: string, init?: RequestInit) => Promise<Response>
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/services/s1/notice') return new Response(JSON.stringify(init?.method === 'POST' ? { sent: 1, missed: [] } : { pending: 'changes' }))
    const response = await server(url, init)
    if (url !== '/api/services/s1/setlist') return response
    const body = await response.json()
    return new Response(JSON.stringify({ ...body, service: { ...body.service, status: 'PUBLISHED' } }))
  }))
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Avisar cambios' }))
  expect(await screen.findByText('Avisamos a 1 persona')).toBeTruthy()
})

test('the list the director sent is announced on the draft until the editor says they saw it', async () => {
  stubSetlist()
  const server = globalThis.fetch as unknown as (url: string, init?: RequestInit) => Promise<Response>
  let unseen = true
  const posted: unknown[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/proposal-links/seen') { unseen = false; posted.push(JSON.parse(String(init!.body))); return new Response(null, { status: 204 }) }
    if (url.startsWith('/api/proposal-links?')) return new Response(JSON.stringify([{ id: 'l1', serviceId: 's1', date: '2026-11-15', status: 'ACTIVE', path: '/p/x', sentAt: '2026-11-12T18:00:00Z', unseen }]))
    return server(url, init)
  }))
  page()
  expect(await screen.findByText('Llegó la lista de quien dirige')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Entendido' }))
  await waitFor(() => expect(screen.queryByText('Llegó la lista de quien dirige')).toBeNull())
  expect(posted).toEqual([{ serviceId: 's1', sentAt: '2026-11-12T18:00:00Z' }])
})

test('a member who only preaches sees the team but no setlist', async () => {
  const { calls } = stubSetlist({ canEdit: false, usesPreaching: true, entries: [], access: { praise: false, preaching: true }, services: [{ id: 's1', title: 'Servicio dominical', date: '2026-11-15', slot: 'SINGLE', time: '10:00', status: 'PUBLISHED', director: null, songCount: 0 }] })
  page()
  expect(await screen.findByRole('heading', { name: 'Servicio dominical' })).toBeTruthy()
  await waitFor(() => expect(calls.some((call) => call.url.startsWith('/api/services?month='))).toBe(true))
  expect(screen.queryByRole('heading', { name: /^Setlist/ })).toBeNull()
  await waitFor(() => expect(calls.some((call) => call.url.endsWith('/assignments'))).toBe(true))
})

test('a member who only takes part in the praise sees no preaching', async () => {
  const { calls } = stubSetlist({ canEdit: false, usesPreaching: true, access: { praise: true, preaching: false }, services: [{ id: 's1', title: 'Servicio dominical', date: '2026-11-15', slot: 'SINGLE', time: '10:00', status: 'PUBLISHED', director: null, songCount: 2 }] })
  page()
  expect(await screen.findByRole('heading', { name: /^Setlist/ })).toBeTruthy()
  await waitFor(() => expect(calls.some((call) => call.url.endsWith('/assignments'))).toBe(true))
  expect(calls.some((call) => call.url.endsWith('/preaching'))).toBe(false)
})

test('a song without its own key in the service shows the library base key', async () => {
  stubSetlist({ entries: [song('e1', { ...lib[0], key: 'D' }), song('e3', { ...lib[2], key: 'D' }, { key: 'Bb' })] })
  page()
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  expect(screen.getByText('D')).toBeTruthy()
  expect(screen.getByText('Bb')).toBeTruthy()
  expect(screen.queryByText('Sin tonalidad')).toBeNull()
})

const praiseOnly = { praise: true, preaching: false }
const preachingOnly = { praise: false, preaching: true }
const both = { praise: true, preaching: true }

/** El encabezado tal como lo recibe quien mira: la API manda vacío el lado que no le toca. */
async function header({ title = 'Domingo 15', topic = 'La gracia', usesPreaching = true, access }: { title?: string; topic?: string; usesPreaching?: boolean; access?: Setlist['access'] } = {}) {
  const listed = {
    id: 's1', title, date: '2026-11-15', slot: 'SINGLE', time: '10:00', status: 'PUBLISHED', songCount: 2,
    director: access?.praise === false ? null : { id: 'p1', name: 'Marta Soto' },
    preaching: access?.preaching === false || !usesPreaching ? null : { topic, preacher: { id: 'p2', name: 'Luis Herrera' } },
    ...(access ? { access } : {}),
  }
  stubSetlist({ title, usesPreaching, access, canEdit: !access, services: [listed] })
  page()
  await screen.findByText(access?.praise === false ? 'Luis Herrera' : 'Marta Soto', { exact: false, selector: 'header span' })
  const heading = screen.getByRole('heading', { level: 1 })
  return { heading: heading.textContent, box: heading.closest('header')!.firstElementChild as HTMLElement }
}

test.each([['edits', undefined], ['directs and preaches', both]])('the header of whoever %s is the topic, with who leads and who preaches and no initials', async (_, access) => {
  const { heading, box } = await header({ access })
  expect(heading).toBe('La gracia')
  expect(box.textContent).toContain('Dirige: Marta Soto')
  expect(box.textContent).toContain('Predica: Luis Herrera')
  expect(box.textContent).not.toContain('MS')
  expect(box.textContent!.match(/15 de noviembre/g)).toHaveLength(1)
})

test('a member who only takes part in the praise gets the date once as title and nothing of the preaching', async () => {
  const { heading, box } = await header({ access: praiseOnly })
  expect(heading).toBe('Domingo, 15 de noviembre')
  expect(box.textContent!.match(/15 de noviembre/g)).toHaveLength(1)
  expect(box.textContent).not.toContain('La gracia')
  expect(box.textContent).not.toContain('Predica')
})

test('a member who only preaches gets the topic and also who directs', async () => {
  const { heading, box } = await header({ access: preachingOnly })
  expect(heading).toBe('La gracia')
  expect(box.textContent).toContain('Predica: Luis Herrera')
  expect(box.textContent).toContain('Dirige')
})

test('a special name is the title, with the topic below only for whoever sees the preaching', async () => {
  const full = await header({ title: 'Santa Cena' })
  expect(full.heading).toBe('Santa Cena')
  expect(within(full.box).getByText('La gracia')).toBeTruthy()
  cleanup(); vi.unstubAllGlobals()
  const praise = await header({ title: 'Santa Cena', access: praiseOnly })
  expect(praise.heading).toBe('Santa Cena')
  expect(within(praise.box).queryByText('La gracia')).toBeNull()
})

test('without a topic the header says «Sin tema»; without preaching in the church it is the date', async () => {
  expect((await header({ topic: '' })).heading).toBe('Sin tema')
  cleanup(); vi.unstubAllGlobals()
  expect((await header({ usesPreaching: false })).heading).toBe('Domingo, 15 de noviembre')
})

test('reading mode hides what edits, and Editar brings it back until Terminar', async () => {
  stubSetlist()
  page(true)
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  const editNames = ['Agregar canto o momento', 'Editar servicio', 'Propuesta del director', 'Reordenar']
  for (const name of editNames) expect(screen.queryByRole('button', { name })).toBeNull()
  expect(screen.queryByText(/Los tonos, el BPM y las notas son solo para el equipo/)).toBeNull()
  expect(titles()).toEqual(['Canción de ejemplo', 'Ofrenda', 'Himno ficticio'])
  expect(screen.getByText('Borrador')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
  for (const name of editNames) expect(screen.getByRole('button', { name })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Terminar' }))
  for (const name of editNames) expect(screen.queryByRole('button', { name })).toBeNull()
  expect(screen.getByRole('button', { name: 'Editar' })).toBeTruthy()
})

test('whoever edits sees the team while reading, and changes it only after Editar', async () => {
  stubSetlist({ services: [{ id: 's1', title: 'Servicio dominical', date: '2026-11-15', slot: 'SINGLE', time: '10:00', status: 'DRAFT', director: null, songCount: 0 }] })
  page(true)
  await screen.findByRole('heading', { name: 'Participaciones' })
  await screen.findByText('Este servicio no tiene participaciones cargadas.')
  expect(screen.queryByRole('button', { name: 'Agregar participación' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
  expect(await screen.findByRole('button', { name: 'Agregar participación' })).toBeTruthy()
})

test('with an empty setlist, whoever edits is invited to prepare it instead of being told someone else will', async () => {
  stubSetlist({ entries: [] })
  page(true)
  fireEvent.click(await screen.findByRole('button', { name: 'Preparar setlist' }))
  expect(screen.queryByText(/todavía no lo ha preparado/)).toBeNull()
  expect(screen.getByRole('button', { name: 'Agregar canto o momento' })).toBeTruthy()
})

test('who cannot edit has no Editar button and sees the same screen as before', async () => {
  stubSetlist({ canEdit: false })
  page(true)
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Terminar' })).toBeNull()
  expect(titles()).toEqual(['Canción de ejemplo', 'Ofrenda', 'Himno ficticio'])
})

test('the origin of the reference link is a note for whoever edits; the reading rows stay short', async () => {
  stubSetlist()
  page(true)
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  expect(screen.queryByText('YouTube')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
  expect(screen.getByText('YouTube')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Escuchar' })).toBeNull()
})

test('whoever edits shares the praise of this service without leaving it, always with the same request', async () => {
  const { writes } = stubSetlist({ serviceStatus: 'PUBLISHED' })
  const server = globalThis.fetch
  const asked: unknown[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url !== '/api/share-links') return server(url, init)
    if (init?.method === 'POST') asked.push(JSON.parse(String(init.body)))
    return new Response(JSON.stringify({
      id: 'l1', version: 'CONGREGATION', scope: { kind: 'service', serviceId: 's1', date: '2026-11-15' }, blocks: { keys: false, notes: false, people: false },
      status: 'ACTIVE', activeUntil: '2026-12-15', reactivated: false, canReactivate: false, createdAt: '2026-11-12T00:00:00.000Z', path: '/m/ficticio',
    }), { status: 200 })
  }))
  page(true)
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  expect(screen.queryByRole('button', { name: 'Compartir alabanza' })).toBeNull()
  await openShare()
  expect(screen.getByRole('link', { name: 'Exportar imagen' }).getAttribute('href')).toBe('/compartir/documento/imagen?servicio=s1')
  fireEvent.click(screen.getByRole('button', { name: 'Compartir alabanza' }))
  expect(await screen.findByText(`${window.location.origin}/m/ficticio`)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Copiar enlace' })).toBeTruthy()
  expect(asked).toEqual([{ version: 'CONGREGATION', scope: { kind: 'service', serviceId: 's1' }, blocks: { keys: false, notes: false, people: false } }])
  expect(writes()).toEqual([])
})

test('nothing to share for who cannot edit or for a cancelled service; a past one only exports the image', async () => {
  stubSetlist({ canEdit: false })
  page(true)
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  expect(screen.queryByRole('button', { name: 'Compartir' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Disponible sin conexión' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Compartir alabanza' })).toBeNull()
  expect(screen.queryByRole('link', { name: 'Exportar imagen' })).toBeNull()
  cleanup()
  stubSetlist({ serviceStatus: 'CANCELLED' })
  page(true)
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  expect(screen.queryByRole('button', { name: 'Compartir' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Compartir alabanza' })).toBeNull()
  expect(screen.queryByRole('link', { name: 'Exportar imagen' })).toBeNull()
  cleanup()
  vi.setSystemTime(new Date('2026-11-20T18:00:00Z'))
  stubSetlist({ serviceStatus: 'PUBLISHED' })
  page(true)
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  await openShare()
  expect(screen.queryByRole('button', { name: 'Compartir alabanza' })).toBeNull()
  expect(screen.getByRole('link', { name: 'Exportar imagen' })).toBeTruthy()
})

test('the service has one fixed metronome that starts with the first song and lets the panel pick another', async () => {
  const { writes } = stubSetlist()
  page(true)
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  // Ya no hay un botón por canción.
  expect(screen.queryByRole('button', { name: /^Metrónomo de/ })).toBeNull()
  const pill = screen.getByRole('button', { name: 'Metrónomo, 72 BPM' })
  fireEvent.click(pill)
  const select = screen.getByRole('combobox', { name: 'Canción del metrónomo' }) as HTMLSelectElement
  expect([...select.options].map((option) => option.textContent)).toEqual(['Canción de ejemplo · 72 BPM', 'Himno ficticio · sin BPM'])
  fireEvent.click(screen.getByRole('button', { name: 'Subir 5 BPM' }))
  // Una canción sin BPM deja el tempo que había.
  fireEvent.change(select, { target: { value: 'e3' } })
  expect((screen.getByRole('textbox', { name: 'BPM' }) as HTMLInputElement).value).toBe('77')
  expect(writes()).toEqual([])
})

test('a member who only reads also has the metronome, and it writes nothing', async () => {
  const server = stubSetlist({ canEdit: false })
  page(true)
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  fireEvent.click(screen.getByRole('button', { name: 'Metrónomo, 72 BPM' }))
  fireEvent.click(screen.getByRole('button', { name: 'Subir 5 BPM' }))
  expect((screen.getByRole('textbox', { name: 'BPM' }) as HTMLInputElement).value).toBe('77')
  expect(server.writes()).toEqual([])
})

test('a draft cannot get a link (the API leaves drafts out of them) but its image can be exported', async () => {
  stubSetlist({ serviceStatus: 'DRAFT' })
  page(true)
  await screen.findByRole('heading', { name: 'Servicio dominical' })
  await openShare()
  expect(screen.queryByRole('button', { name: 'Compartir alabanza' })).toBeNull()
  expect(screen.getByText('El enlace de alabanza estará disponible cuando publiques el servicio.')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Exportar imagen' })).toBeTruthy()
})

test('a service of another church is only read here: nothing to share', async () => {
  stubSetlist({ serviceStatus: 'PUBLISHED' })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  // La agenda de todas las iglesias ya sabe que este servicio es de otra.
  client.setQueryData(['agenda'], [{ id: 's1', title: 'Servicio dominical', date: '2026-11-15', slot: 'SINGLE', time: '10:00', status: 'PUBLISHED', director: null, songCount: 2, churchId: 'church-b', churchName: 'Otra iglesia' }])
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/servicios/s1']}><Routes><Route path="/servicios/:serviceId" element={<ServicePage />} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Servicio de Otra iglesia')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Compartir' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Compartir alabanza' })).toBeNull()
  expect(screen.queryByRole('link', { name: 'Exportar imagen' })).toBeNull()
})

test('a member opens a draft and finds the setlist pending and the preaching without details', async () => {
  stubSetlist({ canEdit: false, usesPreaching: true, serviceStatus: 'DRAFT', entries: [], access: { praise: true, preaching: false }, services: [{ id: 's1', title: 'Servicio dominical', date: '2026-11-15', slot: 'SINGLE', time: '10:00', status: 'DRAFT', director: null, songCount: 0 }] })
  page()
  expect(await screen.findByText('Setlist pendiente')).toBeTruthy()
  expect(screen.getByText('Predicación sin detalles')).toBeTruthy()
  expect(screen.queryByRole('heading', { name: /^Setlist$/ })).toBeNull()
})
