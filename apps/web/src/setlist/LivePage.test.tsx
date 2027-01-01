import '@testing-library/jest-dom/vitest'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { church } from '../calendar/test-utils'
import { forgetCache, persistCache, restoreCache, saveService } from '../offline-cache'
import { usePreferenceSync } from '../lyrics/song-preferences'
import { downloadLibrary } from '../songs/offline-library'
import { fakeCaches } from '../songs/offline-library-test-utils'
import { LivePage } from './LivePage'
import type { Entry } from './setlist-api'

const engine = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn(), setBpm: vi.fn(), running: false }))
vi.mock('./metronome', async (original) => ({ ...(await original<typeof import('./metronome')>()), createMetronome: () => engine }))
vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))

// TanStack Query recuerda el último evento `offline`: la red vuelve después de cada prueba.
afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); onlineManager.setOnline(true) })

// Solo textos inventados.
const song = (id: string, title: string, over: Partial<Entry> = {}): Entry => ({ id, kind: 'SONG', song: { id: `c-${id}`, title, author: '' }, moment: null, key: null, link: null, order: null, momentId: null, ...over })
const offering: Entry = { id: 'm', kind: 'MOMENT', song: null, moment: 'Ofrenda', key: null, link: null, order: null, momentId: null }
const lyricsOf = (word: string, chordPro: string | null = null) => ({ version: 1, published: false, key: chordPro ? 'G' : null, canEdit: false, sections: [
  { ref: 'estrofa', type: 'verso', typeName: 'Verso', label: null, text: `Estrofa ${word}`, chordPro, repeat: 1 },
  { ref: 'coro', type: 'coro', typeName: 'Coro', label: '2', text: `Coro ${word}`, chordPro: null, repeat: 1 },
] })
const initial = () => [song('a', 'Primer canto', { key: 'A', order: [{ ref: 'coro', times: 2 }] }), offering, song('b', 'Segundo canto'), song('c', 'Canto sin letra')]

function stub(entries: Entry[] = initial(), extra: Record<string, unknown> = {}) {
  const calls: Array<{ method: string; url: string; body?: unknown }> = []
  // Como el servidor: lo que se guarda se devuelve en la siguiente lectura.
  let saved = (extra['/api/me/song-preferences'] ?? []) as Array<{ songId: string }>
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ method: init?.method ?? 'GET', url, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) })
    const reply = (payload: unknown, status = 200) => new Response(JSON.stringify(payload), { status })
    if (url === '/api/me/song-preferences') return reply(saved)
    if (init?.method === 'PUT' && url.startsWith('/api/me/song-preferences/')) {
      const row = { songId: url.split('/').pop()!, ...(JSON.parse(String(init.body)) as { key: string | null; note: string | null }), updatedAt: '2026-12-03T10:00:00Z' }
      saved = [...saved.filter(({ songId }) => songId !== row.songId), row]
      return reply(row)
    }
    if (url in extra) return typeof extra[url] === 'function' ? (extra[url] as () => Response)() : reply(extra[url])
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
function Sync() { usePreferenceSync(); return null }
const page = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <Sync />
    <MemoryRouter initialEntries={['/servicios/s1/en-vivo']}>
      <Routes><Route path="/servicios/:serviceId/en-vivo" element={<LivePage />} /><Route path="*" element={<p>Setlist del servicio</p>} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
)
const bar = () => within(screen.getByRole('navigation', { name: 'Controles en vivo' }))
/** El botón «Ajustes» de la barra de arriba despliega el tono del canto abierto y cómo se ve la letra. */
const openSettings = () => { fireEvent.click(screen.getByRole('button', { name: 'Ajustes' })); return within(screen.getByRole('dialog', { name: 'Ajustes' })) }
/** En «Cambiar mi orden», cada fila tiene un asa; con teclado se mueve con las flechas. */
const grip = (name: string) => screen.getByRole('button', { name: new RegExp(`^Mover ${name}\\.`) })
const moveUp = (name: string) => fireEvent.keyDown(grip(name), { key: 'ArrowUp' })
/** El setlist completo vive en la hoja que abre el título de la barra. */
const openList = async () => { fireEvent.click(await screen.findByRole('button', { name: /^Ir a un canto/ })); return within(screen.getByRole('dialog')) }
const listed = () => Array.from(screen.getByRole('dialog').querySelectorAll('[data-row]'), (row) => row.textContent!.replace(/^\d+\. /, ''))
const showing = () => screen.getByRole('article').getAttribute('aria-label')
/** También los cantos que no están a la vista. */
const article = (name: string) => waitFor(() => { const found = document.querySelector<HTMLElement>(`article[aria-label="${name}"]`); expect(found).not.toBeNull(); return found! })

test('shows one song at a time, with its key and its own order; the list has the whole service with its moments', async () => {
  stub()
  page()
  expect(await screen.findByText('Coro segundo')).not.toBeVisible()
  expect(showing()).toBe('Primer canto')
  const first = screen.getByRole('article', { name: 'Primer canto' })
  expect(await within(first).findByText('Coro inventado')).toBeVisible()
  expect(within(first).getByText('Coro 2')).toBeInTheDocument()
  expect(within(screen.getByRole('banner')).getByText('A')).toBeInTheDocument()
  expect(within(first).getByLabelText('Se canta 2 veces')).toBeInTheDocument()
  expect(within(first).queryByText(/Estrofa inventado/)).not.toBeInTheDocument()
  expect(await within(await article('Canto sin letra')).findByText('Este canto todavía no tiene letra.')).toBeInTheDocument()
  await openList()
  expect(listed()).toEqual(['Primer canto', 'Ofrenda', 'Segundo canto', 'Canto sin letra'])
  expect(screen.queryByText('Tu orden')).not.toBeInTheDocument()
})

test('the service key is shown without asking the server', async () => {
  const server = stub([song('a', 'Primer canto', { key: 'A' })])
  page()
  const first = await screen.findByRole('article', { name: 'Primer canto' })
  await waitFor(() => expect(within(first).getAllByText('A')).toHaveLength(1))
  expect(server.calls.some(({ url }) => url.includes('toKey') || url.includes('semitones'))).toBe(false)
})

test('anyone reorders only for themself: it stays on the device and nothing is sent', async () => {
  const server = stub()
  page()
  await openList()
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar mi orden' }))
  moveUp('Segundo canto')
  fireEvent.click(screen.getByRole('button', { name: 'Listo' }))
  expect(listed()).toEqual(['Primer canto', 'Segundo canto', 'Ofrenda', 'Canto sin letra'])
  expect(screen.getByText('Tu orden')).toBeInTheDocument()
  cleanup()
  stub()
  page()
  await openList()
  expect(screen.getByText('Tu orden')).toBeInTheDocument()
  expect(listed()).toEqual(['Primer canto', 'Segundo canto', 'Ofrenda', 'Canto sin letra'])
  expect(screen.queryByText('El orden del servicio cambió.')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Volver al orden del servicio' }))
  expect(listed()).toEqual(['Primer canto', 'Ofrenda', 'Segundo canto', 'Canto sin letra'])
  expect(server.calls.filter((call) => call.method !== 'GET')).toEqual([])
})

test('when the service order changes, the own order is kept and the person is told; signing out forgets it', async () => {
  localStorage.setItem('plan-lyrics.live.s1', JSON.stringify({ mine: ['b', 'a', 'gone'], official: ['a', 'b', 'gone'] }))
  stub()
  page()
  expect(await screen.findByText('El orden del servicio cambió.')).toBeInTheDocument()
  // Lo agregado va al final y lo quitado desaparece.
  await openList()
  expect(listed()).toEqual(['Segundo canto', 'Primer canto', 'Ofrenda', 'Canto sin letra'])
  fireEvent.click(screen.getByRole('button', { name: 'Usar el del servicio' }))
  expect(listed()).toEqual(['Primer canto', 'Ofrenda', 'Segundo canto', 'Canto sin letra'])
  localStorage.setItem('plan-lyrics.live.s1', JSON.stringify({ mine: ['b', 'a'], official: ['a', 'b'] }))
  forgetCache()
  expect(localStorage.getItem('plan-lyrics.live.s1')).toBeNull()
})

test('keeps the screen on while open, and returns to the song the person was on', async () => {
  const release = vi.fn(async () => {})
  const request = vi.fn(async () => ({ release }))
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } })
  sessionStorage.setItem('plan-lyrics.live-at.s1', 'b')
  stub()
  const view = page()
  await screen.findByText('Coro segundo')
  expect(showing()).toBe('Segundo canto')
  expect(request).toHaveBeenCalledWith('screen')
  view.unmount()
  await waitFor(() => expect(release).toHaveBeenCalled())
  Reflect.deleteProperty(navigator, 'wakeLock')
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
  const block = (await openList()).getByRole('region', { name: 'Ofrenda · 2 cantos' })
  expect(within(block).getByRole('heading', { level: 3, name: 'Ofrenda · 2 cantos' })).toBeInTheDocument()
  expect(within(block).getAllByRole('button').map((item) => item.textContent)).toEqual(['2. Segundo canto', '3. Canto sin letra'])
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
    const shown = await screen.findByRole('article', { name: `Canto del ${id}` })
    expect(await within(shown).findByText(`Coro ${id}1`)).toBeInTheDocument()
    // Los acordes se ven en el tono del servicio: se calculan en el teléfono.
    expect(within(shown).getAllByText('A')).toHaveLength(1)
    expect((await openList()).getByText('Ofrenda')).toBeInTheDocument()
    expect(screen.queryByText(/no se pueden mover los acordes/)).not.toBeInTheDocument()
    expect(screen.queryByText(/no está guardada/)).not.toBeInTheDocument()
    cleanup()
  }
})

const preference = (key: string | null, note: string | null = null) => ({ '/api/me/song-preferences': [{ songId: 'c-a', key, note, updatedAt: '2026-12-01T10:00:00Z' }] })

test('your key is remembered per song and shown in every service', async () => {
  stub([song('a', 'Primer canto', { key: 'B' })], preference('A', 'capo 1'))
  page()
  const first = await screen.findByRole('article', { name: 'Primer canto' })
  expect(await within(first).findByText('Nota: capo 1')).toBeInTheDocument()
  expect(await openSettings().findByText('Tono base G · Servicio B · Tu tono A')).toBeInTheDocument()
  // Tu tono manda sobre el del servicio: el título y el acorde van en A.
  await waitFor(() => expect(within(first).getAllByText('A')).toHaveLength(1))
  expect(within(first).queryByText('B')).not.toBeInTheDocument()
})

test('changing your key without network applies at once and is sent when the network returns', async () => {
  const server = stub([song('a', 'Primer canto')])
  page()
  const first = await screen.findByRole('article', { name: 'Primer canto' })
  await within(first).findByText('Estrofa inventado')
  const tone = openSettings()
  await tone.findByText('Tono base G')
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  fireEvent(window, new Event('offline'))
  fireEvent.click(tone.getByRole('button', { name: 'Subir medio tono' }))
  expect(await tone.findByText('Tono base G · Tu tono Ab')).toBeInTheDocument()
  expect(within(first).getAllByText('Ab')).toHaveLength(1)
  expect(server.calls.filter(({ method }) => method === 'PUT')).toEqual([])
  expect(localStorage.getItem('plan-lyrics.pending-preferences')).toContain('Ab')
  online.mockReturnValue(true)
  fireEvent(window, new Event('online'))
  await waitFor(() => expect(localStorage.getItem('plan-lyrics.pending-preferences')).toBeNull())
  expect(server.calls.filter(({ method }) => method === 'PUT')).toEqual([{ method: 'PUT', url: '/api/me/song-preferences/c-a', body: { key: 'Ab', note: null } }])
  expect(tone.getByText('Tono base G · Tu tono Ab')).toBeInTheDocument()
})

test('playing in another key says what it should sound like and where the capo goes', async () => {
  stub([song('a', 'Primer canto', { key: 'C' })], preference('A'))
  page()
  expect(await screen.findByText('Suena en C · Capo 3')).toBeInTheDocument()
})

test('the title and key of the song stay in the top bar, which takes the place of the service name', async () => {
  stub([song('a', 'Primer canto', { key: 'A' })], preference('A'))
  page()
  const top = within(await screen.findByRole('banner'))
  expect(top.getByRole('heading', { level: 1, name: 'Primer canto' })).toBeInTheDocument()
  expect(await top.findByLabelText('Tono A')).toBeInTheDocument()
  expect(top.getByRole('button', { name: 'Volver al setlist' })).toBeInTheDocument()
  expect(screen.getByRole('banner')).toHaveClass('sticky', 'top-0')
  expect(screen.getByRole('navigation', { name: 'Controles en vivo' })).not.toHaveTextContent('Primer canto')
})

test('tapping the lyrics only hides the bottom bar; the top bar does not move; tapping again, or Escape, brings it back', async () => {
  stub()
  page()
  const lines = await screen.findByText('Coro inventado')
  const hidden = () => screen.queryByRole('navigation', { name: 'Controles en vivo' }) === null
  const top = screen.getByRole('banner')
  fireEvent.click(lines)
  expect(hidden()).toBe(true)
  expect(screen.getByRole('banner')).toBe(top)
  expect(within(top).getByRole('heading', { level: 1, name: 'Primer canto' })).toBeInTheDocument()
  expect(within(top).getByRole('button', { name: 'Ajustes' })).toBeInTheDocument()
  fireEvent.click(lines)
  expect(hidden()).toBe(false)
  fireEvent.click(lines)
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(hidden()).toBe(false)
})

test('with the controls hidden, Escape closes «Ajustes» first and only then brings the bar back', async () => {
  stub()
  page()
  fireEvent.click(await screen.findByText('Coro inventado'))
  fireEvent.click(screen.getByRole('button', { name: 'Ajustes' }))
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.queryByRole('navigation', { name: 'Controles en vivo' })).not.toBeInTheDocument()
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.getByRole('navigation', { name: 'Controles en vivo' })).toBeInTheDocument()
})

test('tapping a button inside the lyrics, or selecting text, does not hide the bars', async () => {
  await libraryOnDevice()
  stub([song('a', 'Primer canto')], found)
  page()
  await addSurprise()
  const added = await article('Canto sorpresa')
  fireEvent.click((await openList()).getByRole('button', { name: /Canto sorpresa/ }))
  const bars = () => screen.queryByRole('navigation', { name: 'Controles en vivo' })
  expect(bars()).toBeInTheDocument()
  vi.spyOn(window, 'getSelection').mockReturnValue({ toString: () => 'Estrofa' } as Selection)
  fireEvent.click(await within(added).findByText('Estrofa sorpresa'))
  expect(bars()).toBeInTheDocument()
  vi.restoreAllMocks()
  fireEvent.click(within(added).getByRole('button', { name: 'Quitar Canto sorpresa' }))
  expect(bars()).toBeInTheDocument()
})

test('removing the last song while reading brings the header back, so there is a way out', async () => {
  await libraryOnDevice()
  stub([offering], found)
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar canto' }))
  fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar en la biblioteca' }), { target: { value: 'sorpresa' } })
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar Canto sorpresa' }))
  const added = await article('Canto sorpresa')
  fireEvent.click(await within(added).findByText('Estrofa sorpresa'))
  fireEvent.click(within(added).getByRole('button', { name: 'Quitar Canto sorpresa' }))
  // Sin canto, la barra vuelve a ser la del servicio, con su salida.
  expect(await screen.findByRole('heading', { level: 1, name: 'Servicio dominical' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Volver al setlist' })).toBeInTheDocument()
})

test('the settings can also hide the bottom bar, for anyone who does not know about the tap', async () => {
  stub()
  page()
  await screen.findByText('Coro inventado')
  const settings = openSettings()
  fireEvent.click(settings.getByRole('button', { name: /Ocultar controles/ }))
  expect(screen.queryByRole('navigation', { name: 'Controles en vivo' })).not.toBeInTheDocument()
})

test('a capo too high up the neck is not suggested', async () => {
  stub([song('a', 'Primer canto')], preference('A'))
  page()
  expect(await screen.findByText('Suena en G')).toBeInTheDocument()
})

test('in the key of the service there is nothing to explain', async () => {
  stub([song('a', 'Primer canto', { key: 'A' })], preference('A'))
  page()
  await screen.findByText('Coro inventado')
  expect(screen.queryByText(/Suena en/)).not.toBeInTheDocument()
})

test('a saved key of another mode is not applied and the screen says why', async () => {
  stub([song('a', 'Primer canto', { key: 'A' })], preference('Em'))
  page()
  const first = await screen.findByRole('article', { name: 'Primer canto' })
  expect(await openSettings().findByText('Tu tono (Em) no es del mismo modo que el tono base (G); se muestra el tono del servicio.')).toBeInTheDocument()
  await waitFor(() => expect(within(first).getAllByText('A')).toHaveLength(1))
  expect(within(first).queryByText('Em')).not.toBeInTheDocument()
})

test.each([
  ['G', null, 'Tono base G'],
  ['G', 'G', 'Tono base G'],
  ['B', 'B', 'Tono base G · Servicio B'],
  ['B', 'G', 'Tono base G · Servicio B · Tu tono G'],
])('with the service in %s and my key %s, the key line says «%s»', async (service, mine, line) => {
  stub([song('a', 'Primer canto', { key: service })], preference(mine))
  page()
  await screen.findByRole('article', { name: 'Primer canto' })
  const settings = openSettings()
  expect(await settings.findByText(line)).toBeInTheDocument()
})

test('the note does not depend on the chords: it is there with them off', async () => {
  stub([song('a', 'Primer canto')])
  page()
  const first = await screen.findByRole('article', { name: 'Primer canto' })
  await within(first).findByText('Estrofa inventado')
  // Sin red, la nota queda pendiente en el dispositivo y se ve de inmediato.
  goOffline()
  const settings = openSettings()
  fireEvent.click(settings.getByRole('switch', { name: 'Acordes' }))
  expect(settings.queryByRole('button', { name: 'Subir medio tono' })).not.toBeInTheDocument()
  // El campo no está a la vista hasta pedirlo.
  expect(settings.queryByRole('textbox')).not.toBeInTheDocument()
  fireEvent.click(settings.getByRole('button', { name: 'Agregar nota' }))
  const input = settings.getByRole('textbox', { name: 'Nota personal' })
  expect(input).toHaveFocus()
  fireEvent.change(input, { target: { value: 'entrar suave' } })
  fireEvent.click(settings.getByRole('button', { name: 'Guardar nota' }))
  expect(await within(first).findByText('Nota: entrar suave')).toBeInTheDocument()
  expect(settings.queryByRole('textbox')).not.toBeInTheDocument()
  expect(settings.getByRole('button', { name: 'Editar nota' })).toBeInTheDocument()
  expect(localStorage.getItem('plan-lyrics.pending-preferences')).toContain('entrar suave')
})

test('a song without a base key offers only the note', async () => {
  const server = stub([song('a', 'Primer canto')], { '/api/songs/c-a/lyrics': { ...lyricsOf('inventado', '[G]Estrofa inventado'), key: null } })
  page()
  const first = await screen.findByRole('article', { name: 'Primer canto' })
  const tone = openSettings()
  fireEvent.click(await tone.findByRole('button', { name: 'Agregar nota' }))
  const input = tone.getByRole('textbox', { name: 'Nota personal' })
  expect(tone.queryByRole('button', { name: 'Subir medio tono' })).not.toBeInTheDocument()
  fireEvent.change(input, { target: { value: '  capo 2 ' } })
  fireEvent.click(tone.getByRole('button', { name: 'Guardar nota' }))
  expect(await within(first).findByText('Nota: capo 2')).toBeInTheDocument()
  await waitFor(() => expect(server.calls.filter(({ method }) => method === 'PUT')).toEqual([{ method: 'PUT', url: '/api/me/song-preferences/c-a', body: { key: null, note: 'capo 2' } }]))
})

const surprise = { id: 'c-x', title: 'Canto sorpresa', author: 'Autora Tres', lyrics: { key: 'D', sections: [{ ref: 'v', type: 'verso', typeName: 'Verso', label: null, text: 'Estrofa sorpresa', repeat: 1, chordPro: '[D]Estrofa sorpresa' }] } }
async function libraryOnDevice() {
  fakeCaches()
  await downloadLibrary(async () => [surprise] as never)
}
const found = { '/api/songs?q=sorpresa': [{ id: 'c-x', title: 'Canto sorpresa', author: 'Autora Tres' }] }
const goOffline = () => { vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false); fireEvent(window, new Event('offline')) }
async function addSurprise() {
  fireEvent.click((await openList()).getByRole('button', { name: 'Agregar canto' }))
  fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar en la biblioteca' }), { target: { value: 'sorpresa' } })
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar Canto sorpresa' }))
}

test('without network, a song from the downloaded library is added to my setlist with its lyrics and chords, and nothing is sent', async () => {
  await libraryOnDevice()
  const server = stub([song('a', 'Primer canto')])
  page()
  await screen.findByRole('article', { name: 'Primer canto' })
  goOffline()
  const before = server.calls.length
  await addSurprise()
  const added = await article('Canto sorpresa')
  expect(within(added).getByText('Agregado por ti')).toBeInTheDocument()
  expect(await within(added).findByText('Estrofa sorpresa')).toBeInTheDocument()
  expect(within(added).getAllByText('D')).toHaveLength(1)
  expect(listed()).toEqual(['Primer canto', 'Canto sorpresa'])
  expect(server.calls.slice(before)).toEqual([])
})

test('added songs stay on this device and can be moved and removed', async () => {
  await libraryOnDevice()
  const server = stub([song('a', 'Primer canto')], found)
  page()
  await addSurprise()
  await article('Canto sorpresa')
  cleanup()
  stub([song('a', 'Primer canto')])
  page()
  expect(await article('Canto sorpresa')).toBeInTheDocument()
  await openList()
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar mi orden' }))
  moveUp('Canto sorpresa')
  fireEvent.click(screen.getByRole('button', { name: 'Listo' }))
  expect(listed()).toEqual(['Canto sorpresa', 'Primer canto'])
  fireEvent.click(screen.getByRole('button', { name: 'Quitar Canto sorpresa' }))
  expect(listed()).toEqual(['Primer canto'])
  expect(server.calls.filter(({ method }) => method !== 'GET')).toEqual([])
})

test('a personal song is hidden once the official setlist has it', async () => {
  await libraryOnDevice()
  stub([song('a', 'Primer canto')], found)
  page()
  await addSurprise()
  await article('Canto sorpresa')
  cleanup()
  stub([song('a', 'Primer canto'), { ...song('x', 'Canto sorpresa'), song: { id: 'c-x', title: 'Canto sorpresa', author: 'Autora Tres' } }])
  page()
  await openList()
  expect(listed()).toEqual(['Primer canto', 'Canto sorpresa'])
  expect(screen.queryByText('Agregado por ti')).not.toBeInTheDocument()
})

test('with no downloaded library and no network, the sheet says how to add songs', async () => {
  vi.stubGlobal('caches', undefined)
  stub([song('a', 'Primer canto')])
  page()
  await screen.findByRole('article', { name: 'Primer canto' })
  goOffline()
  fireEvent.click((await openList()).getByRole('button', { name: 'Agregar canto' }))
  expect(await screen.findByText('Descarga la biblioteca en Canciones para agregar cantos sin conexión.')).toBeInTheDocument()
})

test('without access to the library, the sheet says so', async () => {
  vi.stubGlobal('caches', undefined)
  stub([song('a', 'Primer canto')], { '/api/songs?q=': () => new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 }) })
  page()
  fireEvent.click((await openList()).getByRole('button', { name: 'Agregar canto' }))
  expect(await screen.findByText('Necesitas acceso a la biblioteca para agregar cantos.')).toBeInTheDocument()
})

test('with network, the search uses the library on the server even if an older copy is downloaded', async () => {
  await libraryOnDevice()
  const server = stub([song('a', 'Primer canto')], { '/api/songs?q=nuevo': [{ id: 'c-n', title: 'Canto nuevo', author: 'Autor Cuatro' }] })
  page()
  fireEvent.click((await openList()).getByRole('button', { name: 'Agregar canto' }))
  fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar en la biblioteca' }), { target: { value: 'nuevo' } })
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar Canto nuevo' }))
  expect(await article('Canto nuevo')).toBeInTheDocument()
  expect(server.calls.some(({ url }) => url === '/api/songs?q=nuevo')).toBe(true)
})

test('going to another song shows only that one, from the top', async () => {
  stub()
  page()
  await screen.findByText('Coro segundo')
  document.documentElement.scrollTop = 500
  fireEvent.click(bar().getByRole('button', { name: 'Canto siguiente' }))
  expect(showing()).toBe('Segundo canto')
  expect(screen.getByText('Coro segundo')).toBeVisible()
  expect(screen.getByText('Coro inventado')).not.toBeVisible()
  expect(document.documentElement.scrollTop).toBe(0)
  expect(sessionStorage.getItem('plan-lyrics.live-at.s1')).toBe('b')
})

test('swiping sideways changes the song; scrolling up or down does not', async () => {
  stub()
  page()
  await screen.findByText('Coro segundo')
  const swipe = (x: number, y: number) => {
    const target = screen.getByRole('article')
    fireEvent.touchStart(target, { touches: [{ clientX: 300, clientY: 300 }] })
    fireEvent.touchEnd(target, { changedTouches: [{ clientX: 300 + x, clientY: 300 + y }] })
  }
  swipe(-20, -300)
  expect(showing()).toBe('Primer canto')
  swipe(-200, 10)
  expect(showing()).toBe('Segundo canto')
  swipe(200, 10)
  expect(showing()).toBe('Primer canto')
})

test('the bottom bar moves between songs and jumps to any of them', async () => {
  stub()
  page()
  await screen.findByText('Coro segundo')
  expect(bar().getByRole('button', { name: 'Canto anterior' })).toBeDisabled()
  fireEvent.click(bar().getByRole('button', { name: 'Canto siguiente' }))
  expect(showing()).toBe('Segundo canto')
  fireEvent.click(bar().getByRole('button', { name: 'Ir a un canto, ahora Segundo canto' }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '3. Canto sin letra' }))
  expect(showing()).toBe('Canto sin letra')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(bar().getByRole('button', { name: 'Canto siguiente' })).toBeDisabled()
})

test('the next song is not offered again under the lyrics: the list and the bar are enough', async () => {
  stub()
  page()
  await screen.findByText('Coro segundo')
  expect(screen.queryByRole('button', { name: /^Sigue:/ })).not.toBeInTheDocument()
})

test('the floating «Ajustes» button unfolds the key first, then how the lyrics look', async () => {
  stub([song('a', 'Primer canto', { order: [{ ref: 'coro', times: 2 }] })])
  page()
  await screen.findByText('Coro inventado')
  expect(screen.queryByRole('switch')).not.toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: 'Ajustes' })).toHaveLength(1)
  const settings = openSettings()
  const up = await settings.findByRole('button', { name: 'Subir medio tono' })
  const chords = settings.getByRole('switch', { name: 'Acordes' })
  expect(up.compareDocumentPosition(chords) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  fireEvent.click(settings.getByRole('switch', { name: 'Letra extendida' }))
  expect(screen.getAllByText('Coro inventado')).toHaveLength(2)
  expect(settings.getByText('Tamaño de la letra')).toBeInTheDocument()
  // Sin acordes no hay nada que transponer.
  fireEvent.click(chords)
  expect(chords).not.toBeChecked()
  expect(settings.queryByRole('button', { name: 'Subir medio tono' })).not.toBeInTheDocument()
  fireEvent.click(chords)
  expect(settings.getByRole('button', { name: 'Subir medio tono' })).toBeInTheDocument()
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Ajustes' })).toHaveFocus()
})

test('touching outside closes «Ajustes»', async () => {
  stub()
  page()
  await screen.findByRole('article', { name: 'Primer canto' })
  openSettings()
  fireEvent.click(screen.getByTestId('settings-backdrop'))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('my order is changed by dragging a row; there are no up and down buttons', async () => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const list = this.parentElement
    const top = this.tagName === 'LI' && list?.getAttribute('aria-label') === 'Mi orden' ? Array.from(list.children).indexOf(this) * 60 : 0
    return { top, height: this.tagName === 'LI' ? 60 : 0, bottom: top + 60, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect
  })
  stub()
  page()
  await openList()
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar mi orden' }))
  expect(screen.queryByRole('button', { name: /^(Subir|Bajar) / })).not.toBeInTheDocument()
  const handle = grip('Primer canto')
  fireEvent.pointerDown(handle, { pointerId: 1, pointerType: 'touch', button: 0, clientY: 30 })
  fireEvent.pointerMove(handle, { pointerId: 1, pointerType: 'touch', clientY: 30 + 130 })
  fireEvent.pointerUp(handle, { pointerId: 1, pointerType: 'touch' })
  fireEvent.click(screen.getByRole('button', { name: 'Listo' }))
  expect(listed()).toEqual(['Ofrenda', 'Segundo canto', 'Primer canto', 'Canto sin letra'])
})

// El nombre del servicio solo se ve cuando no hay canto que titular.
test.each([['Domingo 15', 'Domingo, 15 de noviembre'], ['Santa Cena', 'Santa Cena']])('the live header of «%s» is «%s»', async (title, shown) => {
  stub(initial(), { '/api/services/s1/setlist': { service: { id: 's1', title, date: '2026-11-15', slot: 'SINGLE', time: '10:00', status: 'PUBLISHED' }, version: 1, canEdit: false, canCreateSongs: false, entries: [offering] } })
  page()
  expect(await screen.findByRole('heading', { level: 1, name: shown })).toBeInTheDocument()
})

/** «Primer canto» marca 72 BPM; los demás no tienen. */
const withTempo = () => [{ ...song('a', 'Primer canto'), song: { id: 'c-a', title: 'Primer canto', author: '', bpm: 72 } } as Entry, offering, song('b', 'Segundo canto'), song('c', 'Canto sin letra')]

const tempo = () => (screen.getByRole('textbox', { name: 'BPM' }) as HTMLInputElement).value

test('the metronome is one fixed button, opened by hand, that starts at 80 and only sounds on Iniciar', async () => {
  engine.start.mockClear(); engine.stop.mockClear()
  const { calls } = stub()
  page()
  await screen.findByRole('navigation', { name: 'Controles en vivo' })
  // Ninguna de las canciones de esta prueba trae BPM: arranca en 80.
  expect(screen.queryByRole('group', { name: 'Metrónomo' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Metrónomo, 80 BPM' }))
  expect(tempo()).toBe('80')
  expect(engine.start).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Subir 5 BPM' }))
  fireEvent.click(screen.getByRole('button', { name: 'Iniciar' }))
  expect(engine.start).toHaveBeenCalledWith(85, expect.any(Function))
  expect(calls.filter(({ method, url }) => method !== 'GET' && !url.startsWith('/api/me/song-preferences'))).toEqual([])
})

test('each song with a BPM sets the tempo and stops it; a song without one keeps the previous tempo', async () => {
  engine.start.mockClear(); engine.stop.mockClear()
  stub(withTempo())
  page()
  await screen.findByRole('navigation', { name: 'Controles en vivo' })
  fireEvent.click(screen.getByRole('button', { name: 'Metrónomo, 72 BPM' }))
  fireEvent.click(screen.getByRole('button', { name: 'Iniciar' }))
  engine.stop.mockClear()
  fireEvent.click(bar().getByRole('button', { name: 'Canto siguiente' }))
  await waitFor(() => expect(showing()).toBe('Segundo canto'))
  expect(engine.stop).toHaveBeenCalled()
  // «Segundo canto» no tiene BPM: se queda en 72 y detenido.
  expect(screen.getByRole('button', { name: 'Metrónomo, 72 BPM' })).toBeTruthy()
  expect(tempo()).toBe('72')
  expect(screen.getByRole('button', { name: 'Iniciar' })).toBeTruthy()
})

test('with the controls hidden the metronome button stays, so it can still be stopped', async () => {
  engine.start.mockClear(); engine.stop.mockClear()
  stub(withTempo())
  page()
  await screen.findByRole('navigation', { name: 'Controles en vivo' })
  fireEvent.click(screen.getByRole('button', { name: 'Metrónomo, 72 BPM' }))
  fireEvent.click(screen.getByRole('button', { name: 'Iniciar' }))
  fireEvent.click(openSettings().getByRole('button', { name: /Ocultar controles/ }))
  expect(screen.queryByRole('navigation', { name: 'Controles en vivo' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Metrónomo, sonando a 72 BPM' })).toBeTruthy()
  engine.stop.mockClear()
  fireEvent.click(screen.getByRole('button', { name: 'Detener' }))
  expect(engine.stop).toHaveBeenCalled()
})
