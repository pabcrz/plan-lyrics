import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { LyricsPage } from './LyricsPage'
import { chorded, mountAt, sample, stubLyrics } from './lyrics-test-utils'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))

afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

const page = (entry: Parameters<typeof mountAt>[1] = '/canciones/c1/letra', tools = true) => (tools && localStorage.setItem('plan-lyrics.lyrics-tools', 'open'), mountAt(
  <Routes>
    <Route path="/canciones/:songId/letra" element={<LyricsPage />} />
    <Route path="/canciones/:songId/letra/editar" element={<p>Pantalla de edición</p>} />
    <Route path="/canciones/:songId/editar" element={<p>Pantalla de editar canción</p>} />
    <Route path="*" element={<p>Otra pantalla</p>} />
  </Routes>, entry))

test('shows the sections in order with their name (type and numbering), repetitions and line breaks', async () => {
  stubLyrics({ published: true })
  page()
  const sections = await screen.findAllByRole('listitem')
  expect(sections).toHaveLength(3)
  expect(within(sections[0]).getByText('Intro')).toBeInTheDocument()
  // Un solo rótulo: el tipo con su numeración, nunca el tipo y la etiqueta por separado.
  expect(within(sections[1]).getByText('Verso 1')).toBeInTheDocument()
  expect(within(sections[1]).queryByText('Verso')).not.toBeInTheDocument()
  expect(sections[1].querySelector('p')?.textContent).toBe('Primera línea de una estrofa ficticia\nSegunda línea de la misma estrofa')
  expect(within(sections[2]).getByText('Coro')).toBeInTheDocument()
  expect(within(sections[2]).getByLabelText('Se canta 2 veces')).toBeInTheDocument()
  expect(within(sections[0]).queryByLabelText(/Se canta/)).not.toBeInTheDocument()
  expect(screen.getByText('Publicada')).toBeInTheDocument()
})

test('under the title it shows the author, the base key and the BPM, even without chords', async () => {
  stubLyrics({ key: 'Bbm', song: { title: 'Canción de ejemplo', author: 'Autora Uno', bpm: 72 } })
  page()
  const header = (await screen.findByRole('heading', { name: 'Canción de ejemplo' })).parentElement!
  expect(within(header).getByText('Autora Uno')).toBeInTheDocument()
  expect(within(header).getByText('Bbm')).toBeInTheDocument()
  expect(within(header).getByText('72 BPM')).toBeInTheDocument()
})

test('without author, key or BPM the header shows only the title', async () => {
  stubLyrics({ song: { title: 'Canción de ejemplo', author: '', bpm: null } })
  page()
  const header = (await screen.findByRole('heading', { name: 'Canción de ejemplo' })).parentElement!
  expect(header.textContent).not.toMatch(/BPM/)
  expect(within(header).queryByTestId('song-meta')).toBeNull()
})

test('says in words when the lyrics are not published', async () => {
  stubLyrics({ published: false })
  page()
  expect(await screen.findByText('Sin publicar')).toBeInTheDocument()
  expect(screen.queryByText('Publicada')).not.toBeInTheDocument()
})

test('uses the song title that the setlist passes, and goes back to where the person came from', async () => {
  stubLyrics()
  page({ pathname: '/canciones/c1/letra', state: { title: 'Canción de ejemplo', back: '/servicios/s1/setlist' } })
  expect(await screen.findByRole('heading', { name: 'Canción de ejemplo' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Volver' }))
  expect(await screen.findByText('Otra pantalla')).toBeInTheDocument()
})

test('ignores a back destination that leaves the app', async () => {
  stubLyrics()
  page({ pathname: '/canciones/c1/letra', state: { title: 'x', back: '//ejemplo.test' } })
  await screen.findAllByRole('listitem')
  fireEvent.click(screen.getByRole('button', { name: 'Volver' }))
  expect(await screen.findByText('Otra pantalla')).toBeInTheDocument()
})

test('offers editing only to whoever can edit the library, with one action that opens «Editar canción»', async () => {
  stubLyrics({ canEdit: true })
  page()
  await screen.findAllByRole('listitem')
  expect(screen.queryByRole('button', { name: 'Editar letra y acordes' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Duplicar como arreglo nuevo' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Editar canción' }))
  expect(await screen.findByText('Pantalla de editar canción')).toBeInTheDocument()
})

test('the tone, note and view controls start folded behind «Tono y vista», and the choice is remembered', async () => {
  stubLyrics({ key: 'G', song: { title: 'Canción de ejemplo', author: 'Autora Uno', bpm: 72 } })
  page('/canciones/c1/letra', false)
  await screen.findAllByRole('listitem')
  const toggle = screen.getByRole('button', { name: /Tono y vista/ })
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('group', { name: 'Tonalidad' })).not.toBeInTheDocument()
  expect(screen.queryByRole('switch', { name: /acordes/i })).not.toBeInTheDocument()
  fireEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('button', { name: 'Comprimida' })).toBeInTheDocument()
  cleanup()
  stubLyrics({ key: 'G', song: { title: 'Canción de ejemplo', author: 'Autora Uno', bpm: 72 } })
  page('/canciones/c1/letra', false)
  await screen.findAllByRole('listitem')
  expect(screen.getByRole('button', { name: /Tono y vista/ })).toHaveAttribute('aria-expanded', 'true')
})

test('a member who cannot edit sees no editing action', async () => {
  stubLyrics({ canEdit: false })
  page()
  await screen.findAllByRole('listitem')
  expect(screen.queryByRole('button', { name: /letra$/i })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Editar canción' })).not.toBeInTheDocument()
})

test('for rehearsing, the reference links open with one tap and the editing action is a quiet one in the header', async () => {
  stubLyrics({ canEdit: true, song: { title: 'Canción de ejemplo', author: 'Autora Uno', bpm: 72, links: ['https://youtu.be/ejemplo', 'https://open.spotify.com/track/ejemplo'] } })
  page()
  await screen.findAllByRole('listitem')
  expect(screen.getByRole('link', { name: 'Escuchar en YouTube' })).toHaveAttribute('href', 'https://youtu.be/ejemplo')
  expect(screen.getByRole('link', { name: 'Escuchar en Spotify' })).toHaveAttribute('href', 'https://open.spotify.com/track/ejemplo')
  expect(screen.getByText('72 BPM')).toBeInTheDocument()
  expect(within(screen.getByRole('heading', { name: 'Letra' }).parentElement!).getByRole('button', { name: 'Editar canción' })).toBeInTheDocument()
})

test("the service's link replaces the song's links, and a song without links shows none", async () => {
  stubLyrics({ song: { title: 'Canción de ejemplo', author: 'Autora Uno', bpm: null, links: ['https://youtu.be/ejemplo'] } })
  page({ pathname: '/canciones/c1/letra', state: { link: 'https://open.spotify.com/track/servicio' } })
  await screen.findAllByRole('listitem')
  expect(screen.getByRole('link', { name: 'Escuchar en Spotify' })).toHaveAttribute('href', 'https://open.spotify.com/track/servicio')
  expect(screen.queryByRole('link', { name: 'Escuchar en YouTube' })).not.toBeInTheDocument()
  cleanup()
  stubLyrics({ song: { title: 'Canción de ejemplo', author: 'Autora Uno', bpm: null } })
  page()
  await screen.findAllByRole('listitem')
  expect(screen.queryByRole('link', { name: /Escuchar en/ })).not.toBeInTheDocument()
})

test('a song without lyrics shows an empty state, with the way to write them only for editors', async () => {
  stubLyrics({ sections: [], canEdit: true })
  page()
  expect(await screen.findByText('Esta canción aún no tiene letra')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Editar canción' })).toBeInTheDocument()
  cleanup()
  stubLyrics({ sections: [], canEdit: false })
  page()
  expect(await screen.findByText('Esta canción aún no tiene letra')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Editar canción' })).not.toBeInTheDocument()
})

test('explains a refused read, a missing song and a failure, and lets the person retry', async () => {
  stubLyrics({ readStatus: 403 })
  page()
  expect(await screen.findByText('Tu cuenta no tiene acceso a las letras')).toBeInTheDocument()
  cleanup()
  stubLyrics({ readStatus: 404 })
  page()
  expect(await screen.findByText('No encontramos esta canción')).toBeInTheDocument()
  cleanup()
  stubLyrics({ readStatus: 500 })
  page()
  expect(await screen.findByText('No se pudo cargar la letra')).toBeInTheDocument()
  await waitFor(() => expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument())
})

const arranged = { sections: chorded, sample, order: [{ section: 2, times: 2 }, { section: 1, times: 1 }, { section: 2, times: 1 }, { section: 2, times: 1 }] }
const titles = () => within(screen.getByRole('list', { name: 'Secciones de la letra' })).getAllByRole('listitem').map((item) => item.querySelector('div')?.textContent)

test('shows the song in its order, compressed or written out, and remembers the choice', async () => {
  stubLyrics(arranged)
  page()
  await screen.findByRole('list', { name: 'Secciones de la letra' })
  expect(titles()).toEqual(['Coro×2', 'Verso 1', 'Coro×2'])
  fireEvent.click(screen.getByRole('button', { name: 'Extendida' }))
  expect(titles()).toEqual(['Coro', 'Coro', 'Verso 1', 'Coro', 'Coro'])
  cleanup()
  stubLyrics(arranged)
  page()
  await screen.findByRole('list', { name: 'Secciones de la letra' })
  expect(titles()).toHaveLength(5)
})

test('the chords can be hidden; whoever only sings starts without them', async () => {
  stubLyrics({ sections: chorded, key: 'G' })
  page()
  await screen.findByText('Em')
  fireEvent.click(screen.getByRole('switch', { name: 'Ver acordes' }))
  expect(screen.queryByText('Em')).not.toBeInTheDocument()
  expect(screen.queryByRole('group', { name: 'Tonalidad' })).not.toBeInTheDocument()
  expect(screen.getByText(/Primera línea de una estrofa ficticia/)).toBeInTheDocument()
  cleanup()
  localStorage.clear()
  stubLyrics({ sections: chorded, key: 'G', myRoles: ['Voces'] })
  page()
  await waitFor(() => expect(screen.getByRole('switch', { name: 'Ver acordes' })).toHaveAttribute('aria-checked', 'false'))
})

test.each([
  [['Batería', 'Voces'], 'false'],
  [['Proyección'], 'false'],
  [['Voces', 'Guitarra'], 'true'],
])('with the roles %j the chords switch starts as %s', async (myRoles, checked) => {
  stubLyrics({ sections: chorded, key: 'G', myRoles })
  page()
  const chords = await screen.findByRole('switch', { name: 'Ver acordes' })
  await waitFor(() => expect(chords).toHaveAttribute('aria-checked', checked))
})

const referenced = chorded.map((section, index) => ({ ...section, ref: ['intro', 'estrofa', 'coro'][index] }))

test('opened from a service with its own order, shows the song that way; what no longer exists falls back', async () => {
  stubLyrics({ sections: referenced })
  page({ pathname: '/canciones/c1/letra', state: { order: [{ ref: 'coro', times: 3 }, { ref: 'borrada', times: 1 }, { ref: 'estrofa', times: 1 }] } })
  await screen.findByRole('list', { name: 'Secciones de la letra' })
  expect(titles()).toEqual(['Coro×3', 'Verso 1'])
  expect(screen.getByText('Orden propio de este servicio.')).toBeInTheDocument()
  cleanup()
  stubLyrics({ sections: referenced })
  page({ pathname: '/canciones/c1/letra', state: { order: [{ ref: 'borrada', times: 1 }] } })
  await screen.findByRole('list', { name: 'Secciones de la letra' })
  expect(titles()).toHaveLength(3)
  expect(screen.queryByText('Orden propio de este servicio.')).not.toBeInTheDocument()
})

test('whoever cannot edit the library gets no duplicate', async () => {
  stubLyrics({ canEdit: false })
  page()
  await screen.findAllByRole('listitem')
  expect(screen.queryByRole('button', { name: 'Duplicar como arreglo nuevo' })).not.toBeInTheDocument()
})

test('the metronome takes the tempo of the song and does not play by itself', async () => {
  stubLyrics({ song: { title: 'Canción de ejemplo', author: '', bpm: 72 } })
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Metrónomo, 72 BPM' }))
  expect(screen.getByRole('textbox', { name: 'BPM' })).toHaveValue('72')
  expect(screen.getByRole('button', { name: 'Iniciar' })).toBeInTheDocument()
})

test('without a BPM the metronome starts at 80', async () => {
  stubLyrics({ song: { title: 'Canción de ejemplo', author: '', bpm: null } })
  page()
  expect(await screen.findByRole('button', { name: 'Metrónomo, 80 BPM' })).toBeInTheDocument()
})
