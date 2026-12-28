import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { mount } from '../calendar/test-utils'
import type { Church } from '../calendar/model'
import { ChurchSongsPage } from './ChurchSongsPage'
import { SharePage } from './SharePage'
import { SongListPage } from './SongListPage'
import type { SongPage } from './share-api'
import { stubShare } from './share-test-utils'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear() })

// Solo datos ficticios.
const songs = [{ id: 's1', title: 'Bendito ficticio', author: 'Autora Uno', visible: true }, { id: 's2', title: 'Himno inventado', author: '', visible: false }]
function server({ address = null as string | null, more = [] as SongPage['songs'], church, owner = false, fails = {} as Record<string, { status: number; body: unknown }> }: { address?: string | null; more?: SongPage['songs']; church?: Partial<Church>; owner?: boolean; fails?: Record<string, { status: number; body: unknown }> } = {}) {
  const page = { address, songs: [...songs, ...more].map((song) => ({ ...song })) }
  const writes: Array<{ url: string; body: Record<string, unknown> }> = []
  stubShare({ church, links: [], extra: (url, init) => {
    if (url === '/api/access') return { body: { owner } }
    if (init?.method === 'PUT') {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>
      writes.push({ url, body })
      if (fails[url]) return fails[url]
      if (url === '/api/song-page') { page.address = body.address as string | null; return { body } }
      const song = page.songs.find((item) => url === `/api/songs/${item.id}/church`)
      if (song) { song.visible = body.visible as boolean; return { body: { inChurch: true, isNew: false, visible: song.visible } } }
    }
    return url === '/api/song-page' ? { body: page } : undefined
  } })
  return writes
}
const app = (path = '/compartir') => mount(<Routes><Route path="/compartir" element={<SharePage />} /><Route path="/compartir/cantos" element={<ChurchSongsPage />} /></Routes>, path)

test('the page is off until the administrator picks its address, after knowing what becomes public', async () => {
  const writes = server()
  app()
  fireEvent.click(await screen.findByRole('button', { name: 'Activar enlace' }))
  const sheet = await screen.findByRole('dialog')
  expect(sheet).toHaveTextContent('Cualquiera con el enlace verá el nombre de tu iglesia y sus cantos visibles, también los que solo tiene tu iglesia.')
  const field = within(sheet).getByLabelText('Dirección')
  expect(field).toHaveValue('betel')
  fireEvent.change(field, { target: { value: 'Iglesia Ñandú' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Activar enlace' }))
  expect(await screen.findByText(`${window.location.origin}/cantos/iglesia-nandu`)).toBeInTheDocument()
  expect(writes).toEqual([{ url: '/api/song-page', body: { address: 'iglesia-nandu' } }])
  expect(screen.getByText('1 canto visible · 1 oculto')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Copiar enlace' })).toBeInTheDocument()
})

test('an address that is too short is not sent, and a taken one says so', async () => {
  const writes = server({ fails: { '/api/song-page': { status: 409, body: { error: 'Address taken' } } } })
  app()
  fireEvent.click(await screen.findByRole('button', { name: 'Activar enlace' }))
  const sheet = await screen.findByRole('dialog')
  fireEvent.change(within(sheet).getByLabelText('Dirección'), { target: { value: 'a!' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Activar enlace' }))
  expect(await within(sheet).findByText(/entre 3 y 60/)).toBeInTheDocument()
  expect(writes).toEqual([])
  fireEvent.change(within(sheet).getByLabelText('Dirección'), { target: { value: 'betel' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Activar enlace' }))
  expect(await within(sheet).findByText('Otra iglesia ya usa esa dirección. Elige otra.')).toBeInTheDocument()
})

test('changing the address warns that the shared one stops working, and it can be turned off', async () => {
  const writes = server({ address: 'betel' })
  app()
  fireEvent.click(await screen.findByRole('button', { name: 'Cambiar o desactivar' }))
  const sheet = await screen.findByRole('dialog')
  expect(sheet).toHaveTextContent('Si la cambias o la desactivas, el enlace que ya compartiste deja de funcionar.')
  fireEvent.click(within(sheet).getByRole('button', { name: 'Desactivar enlace' }))
  await waitFor(() => expect(writes).toEqual([{ url: '/api/song-page', body: { address: null } }]))
  expect(await screen.findByRole('button', { name: 'Activar enlace' })).toBeInTheDocument()
})

test('an editor chooses the songs but not the address; the general link is only for the owner', async () => {
  server({ church: { canConfigure: false } })
  app()
  expect(await screen.findByText('Solo quien administra la iglesia puede activar este enlace.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Activar enlace' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Elegir cantos/ })).toBeInTheDocument()
  expect(screen.queryByText(/\/cancionero$/)).not.toBeInTheDocument()
  cleanup()
  server({ owner: true })
  app()
  expect(await screen.findByText(`${window.location.origin}/cancionero`)).toBeInTheDocument()
})

test('each song is shown or hidden with its switch, and a failure puts it back', async () => {
  const writes = server({ address: 'betel' })
  app('/compartir/cantos')
  const first = await screen.findByRole('switch', { name: /Bendito ficticio/ })
  expect(first).toBeChecked()
  expect(screen.getByRole('switch', { name: /Himno inventado/ })).not.toBeChecked()
  fireEvent.click(first)
  await waitFor(() => expect(first).not.toBeChecked())
  expect(writes).toEqual([{ url: '/api/songs/s1/church', body: { visible: false } }])
  cleanup()
  server({ address: 'betel', fails: { '/api/songs/s1/church': { status: 503, body: { error: 'x' } } } })
  app('/compartir/cantos')
  fireEvent.click(await screen.findByRole('switch', { name: /Bendito ficticio/ }))
  expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo guardar')
  expect(screen.getByRole('switch', { name: /Bendito ficticio/ })).toBeChecked()
})

test('a song still to be registered says it is not on the page yet and is not counted as shown', async () => {
  server({ address: 'betel', more: [{ id: 's3', title: 'Título escrito', author: '', visible: true, pending: true }] })
  app('/compartir/cantos')
  expect(await screen.findByRole('switch', { name: /Título escrito/ })).toBeChecked()
  expect(screen.getByText(/^Por registrar\. Saldrá en el enlace/)).toBeInTheDocument()
  expect(screen.getByText('1 canto visible · 1 por registrar · 1 oculto')).toBeInTheDocument()
})

test('a list asked before a change and answered after it does not undo the switch', async () => {
  server({ address: 'betel' })
  const answers = globalThis.fetch
  const late: Array<() => void> = []
  let asked = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const response = await answers(url, init)
    if (url !== '/api/song-page' || init?.method === 'PUT' || ++asked !== 2) return response
    const old = await response.text()
    return new Promise<Response>((resolve) => late.push(() => resolve(new Response(old))))
  }))
  app()
  fireEvent.click(await screen.findByRole('button', { name: 'Elegir cantos' }))
  const first = await screen.findByRole('switch', { name: /Bendito ficticio/ })
  await waitFor(() => expect(late).toHaveLength(1))
  fireEvent.click(first)
  await waitFor(() => expect(first).not.toBeChecked())
  late[0]!()
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(screen.getByRole('switch', { name: /Bendito ficticio/ })).not.toBeChecked()
})

const publicPage = (client = new QueryClient()) => render(
  <QueryClientProvider client={client}><MemoryRouter initialEntries={['/cantos/betel']}><Routes><Route path="/cantos" element={<p>General</p>} /><Route path="/cantos/:address" element={<SongListPage />} /></Routes></MemoryRouter></QueryClientProvider>)
const answer = (url: string) => new Response(JSON.stringify(url.endsWith('/lyrics') ? { sections: [{ name: 'Verso', text: 'Línea pública', repeat: 1 }] } : { church: 'Betel', songs: [{ id: 's1', title: 'Bendito ficticio', hasLyrics: true }] }))

test('the public page names the church and asks only for its songs and lyrics', async () => {
  const fetcher = vi.fn(async (url: string) => answer(url))
  vi.stubGlobal('fetch', fetcher)
  publicPage()
  expect(await screen.findByRole('heading', { level: 1, name: 'Cantos de Betel' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Bendito ficticio' }))
  expect(await screen.findByText('Línea pública')).toBeInTheDocument()
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual(['/api/public/churches/betel/songs', '/api/public/churches/betel/songs/s1/lyrics'])
})

test('a page that was turned off shows nothing and leaves no copy on the device; without connection the copy stays', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => answer(url)))
  publicPage()
  await screen.findByText('Bendito ficticio')
  cleanup()
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
  publicPage()
  expect(await screen.findByText('Copia guardada en este dispositivo')).toBeInTheDocument()
  cleanup()
  // Lo que otra visita dejó en la caché de consultas tampoco se sigue mostrando.
  const client = new QueryClient()
  client.setQueryData(['church-songs', 'betel'], { church: 'Betel', songs: [{ id: 's1', title: 'Bendito ficticio' }], copy: false })
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
  publicPage(client)
  expect(await screen.findByText('Este enlace no está disponible')).toBeInTheDocument()
  expect(screen.queryByText('Bendito ficticio')).not.toBeInTheDocument()
  expect(JSON.stringify(localStorage)).not.toContain('Bendito')
})
