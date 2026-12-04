import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { church } from '../calendar/test-utils'
import { forgetCache, persistCache, restoreCache, saveService } from '../offline-cache'
import { LivePage } from './LivePage'
import type { Entry } from './setlist-api'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))

afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

// Solo textos inventados.
const song = (id: string, title: string, over: Partial<Entry> = {}): Entry => ({ id, kind: 'SONG', song: { id: `c-${id}`, title, author: '' }, moment: null, key: null, link: null, order: null, momentId: null, ...over })
const offering: Entry = { id: 'm', kind: 'MOMENT', song: null, moment: 'Ofrenda', key: null, link: null, order: null, momentId: null }
const lyricsOf = (word: string, chordPro: string | null = null) => ({ version: 1, published: false, key: chordPro ? 'G' : null, canEdit: false, sections: [
  { ref: 'estrofa', type: 'verso', typeName: 'Verso', label: null, text: `Estrofa ${word}`, chordPro, repeat: 1 },
  { ref: 'coro', type: 'coro', typeName: 'Coro', label: '2', text: `Coro ${word}`, chordPro: null, repeat: 1 },
] })
const initial = () => [song('a', 'Primer canto', { key: 'A', order: [{ ref: 'coro', times: 2 }] }), offering, song('b', 'Segundo canto'), song('c', 'Canto sin letra')]

function stub(entries: Entry[] = initial()) {
  const calls: Array<{ method: string; url: string }> = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ method: init?.method ?? 'GET', url })
    const reply = (payload: unknown, status = 200) => new Response(JSON.stringify(payload), { status })
    if (url === '/api/active-church') return reply(church)
    if (url === '/api/services/s1/setlist') return reply({ service: { id: 's1', title: 'Servicio dominical', date: '2026-11-15', slot: 'SINGLE', time: '10:00', status: 'PUBLISHED' }, version: 1, canEdit: false, canCreateSongs: false, entries })
    if (url === '/api/songs/c-a/lyrics') return reply(lyricsOf('inventado', '[G]Estrofa inventado'))
    if (url === '/api/songs/c-a/lyrics?toKey=A') return reply({ ...lyricsOf('inventado', '[A]Estrofa inventado'), key: 'A', semitones: 2 })
    if (url === '/api/songs/c-b/lyrics') return reply(lyricsOf('segundo'))
    if (url === '/api/songs/c-c/lyrics') return reply({ version: 0, published: false, key: null, canEdit: false, sections: [] })
    return reply({ error: 'Not found' }, 404)
  }))
  return { calls }
}
const page = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={['/servicios/s1/en-vivo']}>
      <Routes><Route path="/servicios/:serviceId/en-vivo" element={<LivePage />} /><Route path="*" element={<p>Setlist del servicio</p>} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
)
const headings = () => screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)

test('shows every song of the service in a row, with its key, its own order, the moments and what has no lyrics', async () => {
  stub()
  page()
  expect(await screen.findByText('Coro segundo')).toBeInTheDocument()
  expect(headings()).toEqual(['Primer canto', 'Ofrenda', 'Segundo canto', 'Canto sin letra'])
  const first = screen.getByRole('article', { name: 'Primer canto' })
  expect(await within(first).findByText('Coro inventado')).toBeInTheDocument()
  expect(within(first).getByText('Coro 2')).toBeInTheDocument()
  expect(within(first).getByText('A')).toBeInTheDocument()
  expect(within(first).getByLabelText('Se canta 2 veces')).toBeInTheDocument()
  expect(within(first).queryByText(/Estrofa inventado/)).not.toBeInTheDocument()
  expect(await within(screen.getByRole('article', { name: 'Canto sin letra' })).findByText('Este canto todavía no tiene letra.')).toBeInTheDocument()
  expect(screen.queryByText('Tu orden')).not.toBeInTheDocument()
})

test('the service key is shown without asking the server', async () => {
  const server = stub([song('a', 'Primer canto', { key: 'A' })])
  page()
  const first = await screen.findByRole('article', { name: 'Primer canto' })
  await waitFor(() => expect(within(first).getAllByText('A')).toHaveLength(2))
  expect(server.calls.some(({ url }) => url.includes('toKey') || url.includes('semitones'))).toBe(false)
})

test('anyone reorders only for themself: it stays on the device and nothing is sent', async () => {
  const server = stub()
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Cambiar mi orden' }))
  fireEvent.click(screen.getByRole('button', { name: 'Subir Segundo canto' }))
  expect(headings()).toEqual(['Primer canto', 'Segundo canto', 'Ofrenda', 'Canto sin letra'])
  expect(screen.getByText('Tu orden')).toBeInTheDocument()
  cleanup()
  stub()
  page()
  await screen.findByText('Tu orden')
  expect(headings()).toEqual(['Primer canto', 'Segundo canto', 'Ofrenda', 'Canto sin letra'])
  expect(screen.queryByText('El orden del servicio cambió.')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Volver al orden del servicio' }))
  expect(headings()).toEqual(['Primer canto', 'Ofrenda', 'Segundo canto', 'Canto sin letra'])
  expect(server.calls.filter((call) => call.method !== 'GET')).toEqual([])
})

test('when the service order changes, the own order is kept and the person is told; signing out forgets it', async () => {
  localStorage.setItem('plan-lyrics.live.s1', JSON.stringify({ mine: ['b', 'a', 'gone'], official: ['a', 'b', 'gone'] }))
  stub()
  page()
  expect(await screen.findByText('El orden del servicio cambió.')).toBeInTheDocument()
  // Lo agregado va al final y lo quitado desaparece.
  expect(headings()).toEqual(['Segundo canto', 'Primer canto', 'Ofrenda', 'Canto sin letra'])
  fireEvent.click(screen.getByRole('button', { name: 'Usar el del servicio' }))
  expect(headings()).toEqual(['Primer canto', 'Ofrenda', 'Segundo canto', 'Canto sin letra'])
  localStorage.setItem('plan-lyrics.live.s1', JSON.stringify({ mine: ['b', 'a'], official: ['a', 'b'] }))
  forgetCache()
  expect(localStorage.getItem('plan-lyrics.live.s1')).toBeNull()
})

test('keeps the screen on while open, and returns to the song the person was on', async () => {
  const release = vi.fn(async () => {})
  const request = vi.fn(async () => ({ release }))
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } })
  const scrolled: string[] = []
  Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this.getAttribute('aria-label') ?? '') }
  sessionStorage.setItem('plan-lyrics.live-at.s1', 'b')
  stub()
  const view = page()
  await waitFor(() => expect(scrolled).toEqual(['Segundo canto']))
  expect(request).toHaveBeenCalledWith('screen')
  view.unmount()
  await waitFor(() => expect(release).toHaveBeenCalled())
  Reflect.deleteProperty(navigator, 'wakeLock')
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
})

test('goes back to the setlist', async () => {
  stub()
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Volver al setlist' }))
  expect(await screen.findByText('Setlist del servicio')).toBeInTheDocument()
})

test('a moment with songs is the heading of its block, «Ofrenda · 2 cantos», with its songs inside', async () => {
  stub([song('a', 'Primer canto'), offering, song('b', 'Segundo canto', { momentId: 'm' }), song('c', 'Canto sin letra', { momentId: 'm' })])
  page()
  const block = await screen.findByRole('region', { name: 'Ofrenda · 2 cantos' })
  expect(within(block).getByRole('heading', { level: 2, name: 'Ofrenda · 2 cantos' })).toBeInTheDocument()
  expect(within(block).getAllByRole('article').map((item) => item.getAttribute('aria-label'))).toEqual(['Segundo canto', 'Canto sin letra'])
  expect(within(block).queryByRole('article', { name: 'Primer canto' })).not.toBeInTheDocument()
})

test('the Thursday, Friday and Sunday setlists downloaded while online open in live mode in a new session without network', async () => {
  const dates = { jue: '2026-11-19', vie: '2026-11-20', dom: '2026-11-22' } as const
  const ids = Object.keys(dates) as Array<keyof typeof dates>
  const api = async <T,>(path: string) => {
    const [, id] = /^\/api\/services\/(\w+)\/setlist$/.exec(path) ?? []
    if (id) return { service: { id, title: `Culto ${id}`, date: dates[id as keyof typeof dates], slot: 'SINGLE', time: '19:00', status: 'PUBLISHED' }, version: 1, canEdit: false, canCreateSongs: false, entries: [song(`${id}1`, `Canto del ${id}`, { key: 'A' }), offering] } as T
    const [, songId, transposed] = /^\/api\/songs\/c-(\w+)\/lyrics(\?toKey=A)?$/.exec(path) ?? []
    if (songId) return (transposed ? { ...lyricsOf(songId, `[A]Estrofa ${songId}`), key: 'A', semitones: 2 } : lyricsOf(songId, `[G]Estrofa ${songId}`)) as T
    return [] as T
  }
  // Con red: lo que guarda el inicio, y la copia en el dispositivo.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const online = new QueryClient()
  persistCache(online)
  // El inicio ya cargó la iglesia (se guarda siempre: sin ella la app no abre sin conexión).
  online.setQueryData(['church'], church)
  // La persona descarga cada servicio a mano.
  for (const id of ids) expect(await saveService(online, api, { id })).toBe(true)
  vi.advanceTimersByTime(2000)
  vi.useRealTimers()
  // Sesión nueva sin red: nada responde.
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  for (const id of ids) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    restoreCache(client)
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[`/servicios/${id}/en-vivo`]}><Routes><Route path="/servicios/:serviceId/en-vivo" element={<LivePage />} /></Routes></MemoryRouter>
      </QueryClientProvider>,
    )
    const article = await screen.findByRole('article', { name: `Canto del ${id}` })
    expect(await within(article).findByText(`Coro ${id}1`)).toBeInTheDocument()
    expect(screen.getByText('Ofrenda')).toBeInTheDocument()
    // Los acordes se ven en el tono del servicio: se calculan en el teléfono.
    expect(within(article).getAllByText('A')).toHaveLength(2)
    expect(screen.queryByText(/no se pueden mover los acordes/)).not.toBeInTheDocument()
    expect(screen.queryByText(/no está guardada/)).not.toBeInTheDocument()
    cleanup()
  }
})
