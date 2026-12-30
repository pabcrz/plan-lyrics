import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { church, mount } from '../calendar/test-utils'
import { chorded, stubLyrics, type LyricsOptions } from '../lyrics/lyrics-test-utils'
import { AddSheet } from '../setlist/SetlistSheets'
import { EditSongPage } from './EditSongPage'
import { NewSongPage } from './NewSongPage'
import { SongsPage } from './SongsPage'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

// Solo datos ficticios.
function server({ canChoose = true, desktop = false, hidden = false, promote, propose, ...options }: LyricsOptions & { canChoose?: boolean; desktop?: boolean; hidden?: boolean; promote?: { status: number; body: unknown }; propose?: { status: number; body: unknown } } = {}) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: desktop, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }))
  stubLyrics({ song: { title: 'Canción de ejemplo', author: 'Autora Uno', bpm: null }, sections: chorded, ...options })
  const lyricsFetch = globalThis.fetch
  const writes: Array<{ url: string; body?: unknown }> = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
    if (init?.method && init.method !== 'GET') writes.push({ url, ...(init.body ? { body: JSON.parse(String(init.body)) as unknown } : {}) })
    if (url === '/api/active-church') return reply(200, church)
    if (url === '/api/songs/access') return reply(200, { canCreate: true, canChoose })
    if (url === '/api/songs/s1/general') return reply(promote?.status ?? 200, promote?.body ?? { id: 's1' })
    if (url === '/api/songs/s1/proposal') return reply(propose?.status ?? 201, propose?.body ?? { status: 'sent' })
    if (url === '/api/songs' || url === '/api/songs/s1/duplicate') return reply(201, { id: 'n1', title: 'Canto propio' })
    if (url.startsWith('/api/songs?')) return reply(200, [])
    if (url.endsWith('/church')) return reply(200, { inChurch: true, isNew: false, visible: !hidden, canEdit: true })
    return lyricsFetch(url, init)
  }))
  return writes
}
const app = (path: string) => mount(
  <Routes>
    <Route path="/canciones" element={<SongsPage />}>
      <Route path="nueva" element={<NewSongPage />} />
      <Route path=":songId/editar" element={<EditSongPage />} />
    </Route>
    <Route path="/canciones/:songId/letra" element={<p>Letra</p>} />
  </Routes>, path)
const choice = () => screen.findByRole('group', { name: '¿Para quién es?' })
const write = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

test('a new song goes to General unless the person picks their church', async () => {
  const writes = server()
  app('/canciones/nueva')
  const group = await choice()
  expect(within(group).getByRole('button', { name: 'General' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByText('La verán todas las iglesias.')).toBeInTheDocument()
  write('Título', 'Canto propio')
  fireEvent.click(within(group).getByRole('button', { name: 'Solo esta iglesia' }))
  expect(screen.getByText('Solo la verá Betel.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Guardar y escribir la letra' }))
  expect(await screen.findByText('Letra')).toBeInTheDocument()
  expect(writes).toEqual([{ url: '/api/songs', body: { title: 'Canto propio', author: '', forChurch: true } }])
})

test('without a choice to make, the question is not shown', async () => {
  server({ canChoose: false })
  app('/canciones/nueva')
  await screen.findByLabelText('Título')
  expect(screen.queryByRole('group', { name: '¿Para quién es?' })).not.toBeInTheDocument()
})

test('a song created from a setlist can stay in the church', async () => {
  server()
  const createSong = vi.fn(async () => ({ id: 'n1', title: 'Canto propio', author: '' }))
  mount(<AddSheet serviceId="s1" entries={[]} canCreateSongs onClose={() => undefined} createSong={createSong} onAddSong={async () => true} onAddMoment={async () => true} />, '/')
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar canción nueva' }))
  write('Título', 'Canto propio')
  fireEvent.click(within(await choice()).getByRole('button', { name: 'Solo esta iglesia' }))
  fireEvent.click(screen.getByRole('button', { name: 'Guardar y agregar' }))
  await waitFor(() => expect(createSong).toHaveBeenCalledWith({ title: 'Canto propio', author: '', forChurch: true }))
})

test('an arrangement of a General song asks for whom it is; one of a church song does not', async () => {
  const writes = server()
  app('/canciones/s1/editar')
  fireEvent.click(await screen.findByRole('button', { name: 'Duplicar como arreglo nuevo' }))
  fireEvent.click(within(await choice()).getByRole('button', { name: 'Solo esta iglesia' }))
  fireEvent.click(screen.getByRole('button', { name: 'Crear arreglo' }))
  expect(await screen.findByText('Letra')).toBeInTheDocument()
  expect(writes[0]!.body).toMatchObject({ forChurch: true })
  cleanup()
  server({ versionOf: { ofChurch: true } })
  app('/canciones/s1/editar')
  fireEvent.click(await screen.findByRole('button', { name: 'Duplicar como arreglo nuevo' }))
  await screen.findByRole('button', { name: 'Crear arreglo' })
  expect(screen.queryByRole('group', { name: '¿Para quién es?' })).not.toBeInTheDocument()
})

test.each([false, true])('a church song moves to General after saying who will see it, keeping what was being written (desktop: %s)', async (desktop) => {
  const writes = server({ desktop, published: true, versionOf: { ofChurch: true, toGeneral: 'ready' } })
  app('/canciones/s1/editar')
  expect(await screen.findByText('Este canto es solo de Betel.')).toBeInTheDocument()
  write('Título', 'Título a medias')
  fireEvent.click(screen.getByRole('button', { name: 'Pasar a General' }))
  const sheet = await screen.findByRole('dialog')
  expect(sheet).toHaveTextContent('No se puede deshacer')
  expect(sheet).toHaveTextContent('la lista pública de cantos y el cancionero')
  expect(writes).toEqual([])
  fireEvent.click(within(sheet).getByRole('button', { name: 'Pasar a General' }))
  await waitFor(() => expect(screen.queryByText('Este canto es solo de Betel.')).not.toBeInTheDocument())
  expect(writes).toEqual([{ url: '/api/songs/s1/general' }])
  expect(screen.getByLabelText('Título')).toHaveValue('Título a medias')
})

test('when General already has it, the person is told and nothing changes', async () => {
  server({ versionOf: { ofChurch: true, toGeneral: 'ready' }, promote: { status: 409, body: { error: 'Song exists' } } })
  app('/canciones/s1/editar')
  fireEvent.click(await screen.findByRole('button', { name: 'Pasar a General' }))
  const sheet = await screen.findByRole('dialog')
  expect(sheet).toHaveTextContent('la lista pública de cantos')
  expect(sheet).not.toHaveTextContent('cancionero')
  fireEvent.click(within(sheet).getByRole('button', { name: 'Pasar a General' }))
  expect(await within(sheet).findByRole('alert')).toHaveTextContent('General ya tiene un canto con ese título y autor')
})

test('an arrangement whose original is of the church says which goes first, and other people see no button', async () => {
  server({ versionOf: { ofChurch: true, toGeneral: 'original' } })
  app('/canciones/s1/editar')
  expect(await screen.findByText(/pasa primero el original/i)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Pasar a General' })).not.toBeInTheDocument()
  cleanup()
  server({ versionOf: { ofChurch: true } })
  app('/canciones/s1/editar')
  await screen.findByRole('button', { name: 'Eliminar canción' })
  expect(screen.queryByText(/es solo de Betel/)).not.toBeInTheDocument()
})

test('a song its church hides enters General hidden, and the general switch says so', async () => {
  server({ hidden: true, versionOf: { ofChurch: true, toGeneral: 'ready' } })
  app('/canciones/s1/editar')
  fireEvent.click(await screen.findByRole('button', { name: 'Pasar a General' }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Pasar a General' }))
  expect(await screen.findByRole('switch', { name: /Visible en la lista general/ })).not.toBeChecked()
  expect(screen.queryByRole('button', { name: 'Guardar cambios' })).not.toBeInTheDocument()
})

test.each([false, true])('who edits the church proposes its song and keeps what was being written (desktop: %s)', async (desktop) => {
  const writes = server({ desktop, versionOf: { ofChurch: true, propose: 'ready' } })
  app('/canciones/s1/editar')
  fireEvent.click(await screen.findByRole('button', { name: 'Proponer a General' }))
  write('Título', 'Título a medias')
  expect(writes).toEqual([])
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Enviar propuesta' }))
  expect(await screen.findByText('Propuesto a General.')).toBeInTheDocument()
  expect(writes).toEqual([{ url: '/api/songs/s1/proposal' }])
  expect(screen.queryByRole('button', { name: 'Proponer a General' })).not.toBeInTheDocument()
  expect(screen.getByLabelText('Título')).toHaveValue('Título a medias')
})

test('a rejected proposal says so and can be sent again; an arrangement waits for its original', async () => {
  server({ versionOf: { ofChurch: true, propose: 'rejected' } })
  app('/canciones/s1/editar')
  expect(await screen.findByText('La propuesta a General no se aceptó.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Proponer a General' })).toBeInTheDocument()
  cleanup()
  server({ versionOf: { ofChurch: true, propose: 'original' } })
  app('/canciones/s1/editar')
  expect(await screen.findByText(/primero debe entrar el original/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Proponer a General' })).not.toBeInTheDocument()
})

test('when the original left General meanwhile, the person is told which goes first and keeps what was being written', async () => {
  server({ versionOf: { ofChurch: true, propose: 'ready' }, propose: { status: 409, body: { error: 'Original in church' } } })
  app('/canciones/s1/editar')
  fireEvent.click(await screen.findByRole('button', { name: 'Proponer a General' }))
  write('Título', 'Título a medias')
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Enviar propuesta' }))
  expect(await screen.findByText(/primero debe entrar el original/)).toBeInTheDocument()
  expect(screen.queryByText(/Inténtalo de nuevo/)).not.toBeInTheDocument()
  expect(screen.getByLabelText('Título')).toHaveValue('Título a medias')
})
