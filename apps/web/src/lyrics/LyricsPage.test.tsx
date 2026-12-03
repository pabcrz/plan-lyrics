import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { LyricsPage } from './LyricsPage'
import { chorded, mountAt, sample, stubLyrics } from './lyrics-test-utils'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))

afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

const page = (entry: Parameters<typeof mountAt>[1] = '/canciones/c1/letra') => mountAt(
  <Routes>
    <Route path="/canciones/:songId/letra" element={<LyricsPage />} />
    <Route path="/canciones/:songId/letra/editar" element={<p>Pantalla de edición</p>} />
    <Route path="*" element={<p>Otra pantalla</p>} />
  </Routes>, entry)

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

test('offers editing only to whoever can edit the library', async () => {
  stubLyrics({ canEdit: true })
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Editar letra y acordes' }))
  expect(await screen.findByText('Pantalla de edición')).toBeInTheDocument()
})

test('a member who cannot edit sees no editing action and is told why', async () => {
  stubLyrics({ canEdit: false })
  page()
  await screen.findAllByRole('listitem')
  expect(screen.queryByRole('button', { name: /letra$/i })).not.toBeInTheDocument()
  expect(screen.getByText('Solo quien edita la biblioteca puede cambiar la letra y los acordes.')).toBeInTheDocument()
})

test('a song without lyrics shows an empty state, with the way to write them only for editors', async () => {
  stubLyrics({ sections: [], canEdit: true })
  page()
  expect(await screen.findByText('Esta canción aún no tiene letra')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Escribir letra' })).toBeInTheDocument()
  cleanup()
  stubLyrics({ sections: [], canEdit: false })
  page()
  expect(await screen.findByText('Esta canción aún no tiene letra')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Escribir letra' })).not.toBeInTheDocument()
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

test('confirms a save that comes from the editor', async () => {
  stubLyrics()
  page({ pathname: '/canciones/c1/letra', state: { saved: true } })
  expect(await screen.findByText('Letra guardada')).toBeInTheDocument()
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

test('duplicates the song as a new arrangement and opens it; a taken title is explained', async () => {
  const server = stubLyrics()
  page({ pathname: '/canciones/c1/letra', state: { title: 'Canto inventado' } })
  fireEvent.click(await screen.findByRole('button', { name: 'Duplicar como arreglo nuevo' }))
  const sheet = await screen.findByRole('dialog')
  expect(within(sheet).getByLabelText('Título')).toHaveValue('Canto inventado (arreglo)')
  fireEvent.change(within(sheet).getByLabelText('Título'), { target: { value: 'Repetido' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Crear arreglo' }))
  expect(await within(sheet).findByRole('alert')).toHaveTextContent('Ya existe una canción con ese título y autor')
  fireEvent.change(within(sheet).getByLabelText('Título'), { target: { value: 'Canto acústico' } })
  fireEvent.change(within(sheet).getByLabelText(/Autor/), { target: { value: 'Autora Inventada' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Crear arreglo' }))
  expect(await screen.findByRole('heading', { name: 'Canto acústico' })).toBeInTheDocument()
  expect(server.calls.filter((call) => call.method === 'POST').at(-1)).toMatchObject({ url: '/api/songs/c1/duplicate', body: { title: 'Canto acústico', author: 'Autora Inventada' } })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('whoever cannot edit the library gets no duplicate', async () => {
  stubLyrics({ canEdit: false })
  page()
  await screen.findAllByRole('listitem')
  expect(screen.queryByRole('button', { name: 'Duplicar como arreglo nuevo' })).not.toBeInTheDocument()
})
