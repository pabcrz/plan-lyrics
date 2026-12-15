import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useNavigate } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { church, mount } from '../calendar/test-utils'
import { NewSongPage } from './NewSongPage'
import { EditSongPage } from './EditSongPage'
import { fakeCaches } from './offline-library-test-utils'
import { SongsPage } from './SongsPage'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))
afterEach(() => { cleanup(); vi.unstubAllGlobals(); activeChurch = church })

// Solo datos ficticios.
type Row = { id: string; title: string; author: string; key?: string | null; hasLyrics?: boolean; hasChords?: boolean; lastUsed?: string | null; uses?: number; inChurch?: boolean; isNew?: boolean }
const library: Row[] = [
  { id: 's1', title: 'Canción de ejemplo', author: 'Autora Uno', key: 'G', hasLyrics: true, hasChords: true, lastUsed: '2026-01-04', uses: 3, inChurch: true, isNew: true },
  { id: 's2', title: 'Himno ficticio', author: 'Autor Dos', hasLyrics: true, hasChords: false, lastUsed: null, uses: 0, inChurch: true },
]
// Lo que solo está en General: la lista lo trae únicamente con `scope=general`.
const general: Row[] = [
  { id: 's3', title: 'Canto general', author: 'Autor Tres', hasLyrics: true, hasChords: false, lastUsed: null, uses: 0, inChurch: false },
  { id: 's4', title: 'Otro canto general', author: 'Autor Cuatro', hasLyrics: false, hasChords: false, lastUsed: null, uses: 0, inChurch: false },
]
// La iglesia activa; una prueba la cambia para quien no edita servicios.
let activeChurch = church

function stub(canCreate: boolean, post?: () => Response, write?: (method: string) => Response, church_post?: () => Response) {
  const calls: string[] = []
  const bodies: unknown[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
    calls.push(`${init?.method ?? 'GET'} ${url}`)
    if (init?.body) bodies.push(JSON.parse(String(init.body)))
    if (url === '/api/active-church') return reply(200, activeChurch)
    if (url === '/api/songs/access') return reply(200, { canCreate })
    if (url === '/api/songs/library') return reply(200, library.map(({ id, title, author }) => ({ id, title, author, lyrics: null })))
    if (url === '/api/me/song-preferences') return reply(200, [])
    const lyrics = library.find((song) => url === `/api/songs/${song.id}/lyrics`)
    if (lyrics) return reply(200, { title: lyrics.title, author: lyrics.author, bpm: null, version: 1, published: false, key: null, canEdit: canCreate, sections: [] })
    if (url.startsWith('/api/songs/s') && (init?.method === 'PATCH' || init?.method === 'DELETE')) return write?.(init.method) ?? (init.method === 'DELETE' ? new Response(null, { status: 204 }) : reply(200, { id: 's1', ...JSON.parse(String(init.body)) }))
    if (url === '/api/songs/church' && init?.method === 'POST') return church_post?.() ?? reply(200, { added: JSON.parse(String(init.body)).songIds.length })
    if (url === '/api/songs' && init?.method === 'POST') return post?.() ?? reply(201, { id: 's9', ...JSON.parse(String(init.body)) })
    if (url.startsWith('/api/songs?')) {
      const params = new URL(url, 'http://servidor.invalid').searchParams
      const q = (params.get('q') ?? '').toLowerCase()
      const offset = Number(params.get('offset') ?? 0)
      const filter = params.get('filter')
      const scope = params.get('scope')
      const rows = (scope === 'general' || scope === 'missing' ? [...library, ...general].filter((song) => scope === 'general' || song.inChurch === false) : library).filter((song) => `${song.title} ${song.author}`.toLowerCase().includes(q)
        && (filter === 'no-lyrics' ? song.hasLyrics === false : filter === 'no-chords' ? song.hasChords === false : true))
      return reply(200, rows.slice(offset, offset + 50))
    }
    return reply(404, {})
  }))
  return Object.assign(calls, { bodies })
}
const app = (path: string) => mount(
  <Routes>
    <Route path="/canciones" element={<SongsPage />}>
      <Route path="nueva" element={<NewSongPage />} />
      <Route path=":songId/editar" element={<EditSongPage />} />
    </Route>
    <Route path="/canciones/:songId/letra" element={<p>Letra</p>} />
  </Routes>, path)

/** El botón «atrás» del teléfono o del navegador. */
function Back() {
  const navigate = useNavigate()
  return <button type="button" onClick={() => void navigate(-1)}>Atrás del sistema</button>
}

test('the search survives opening a song and coming back; one more back clears it', async () => {
  stub(false)
  mount(
    <>
      <Routes>
        <Route path="/" element={<p>Inicio</p>} />
        <Route path="/canciones" element={<SongsPage />} />
        <Route path="/canciones/:songId/letra" element={<p>Letra</p>} />
      </Routes>
      <Back />
    </>, '/canciones')
  expect(await screen.findByText('Canción de ejemplo')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Buscar canciones'), { target: { value: 'himno' } })
  await waitFor(() => expect(screen.queryByText('Canción de ejemplo')).toBeNull())
  fireEvent.click(screen.getByText('Himno ficticio'))
  expect(await screen.findByText('Letra')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Atrás del sistema' }))
  // De regreso, la búsqueda sigue escrita y la lista sigue filtrada.
  expect(((await screen.findByLabelText('Buscar canciones')) as HTMLInputElement).value).toBe('himno')
  expect(await screen.findByText('Himno ficticio')).toBeTruthy()
  expect(screen.queryByText('Canción de ejemplo')).toBeNull()
  // Otro atrás limpia la búsqueda y deja la lista completa, sin salir de Canciones.
  fireEvent.click(screen.getByRole('button', { name: 'Atrás del sistema' }))
  await waitFor(() => expect((screen.getByLabelText('Buscar canciones') as HTMLInputElement).value).toBe(''))
  expect(await screen.findByText('Canción de ejemplo')).toBeTruthy()
})

test('each song in the list shows its base key, and nothing when it has none', async () => {
  stub(false)
  app('/canciones')
  const keyed = (await screen.findByText('Canción de ejemplo')).closest('li')!
  expect(within(keyed).getByText('G')).toBeTruthy()
  expect(within(screen.getByText('Himno ficticio').closest('li')!).queryByText(/^[A-G](#|b)?m?$/)).toBeNull()
})

test('lists and searches the library, and opening a song goes to its lyrics', async () => {
  stub(false)
  app('/canciones')
  expect(await screen.findByText('Canción de ejemplo')).toBeTruthy()
  expect(screen.getByText('2 canciones')).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Nueva/ })).toBeNull()
  fireEvent.change(screen.getByLabelText('Buscar canciones'), { target: { value: 'himno' } })
  await waitFor(() => expect(screen.queryByText('Canción de ejemplo')).toBeNull())
  fireEvent.click(screen.getByText('Himno ficticio'))
  expect(await screen.findByText('Letra')).toBeTruthy()
})

test('a library editor creates a song and lands on its lyrics', async () => {
  const calls = stub(true)
  app('/canciones')
  fireEvent.click(await screen.findByRole('button', { name: 'Nueva canción' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Guardar y escribir la letra' }))
  expect(screen.getByText('Escribe el título.')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: ' Tema inventado ' } })
  fireEvent.change(screen.getByLabelText('Autor (opcional)'), { target: { value: 'Autora Tres' } })
  fireEvent.change(screen.getByLabelText('BPM (opcional)'), { target: { value: '7' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar y escribir la letra' }))
  expect(await screen.findByText('Escribe un número entero de 20 a 300, o déjalo vacío.')).toBeTruthy()
  expect(calls).not.toContain('POST /api/songs')
  fireEvent.change(screen.getByLabelText('BPM (opcional)'), { target: { value: '72' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar y escribir la letra' }))
  expect(await screen.findByText('Letra')).toBeTruthy()
  expect(calls.bodies).toContainEqual({ title: 'Tema inventado', author: 'Autora Tres', bpm: 72 })
})

test('a duplicate song is explained, and without access the form is read-only', async () => {
  stub(true, () => new Response(JSON.stringify({ error: 'Song exists', existing: library[0] }), { status: 409 }))
  app('/canciones/nueva')
  fireEvent.change(await screen.findByLabelText('Título'), { target: { value: 'Canción de ejemplo' } })
  fireEvent.change(screen.getByLabelText('Autor (opcional)'), { target: { value: 'Autora Uno' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar y escribir la letra' }))
  expect(await screen.findByText(/Ya existe una canción con ese título y autor/)).toBeTruthy()
  cleanup()
  stub(false)
  app('/canciones/nueva')
  expect(await screen.findByText('Solo lectura')).toBeTruthy()
})

test('an editor renames a song from its edit panel, and the list rows carry no edit button', async () => {
  const calls = stub(true)
  app('/canciones/s1/editar')
  fireEvent.change(await screen.findByLabelText('Autor (opcional)'), { target: { value: 'Autora Uno Bis' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  expect(await screen.findByText('Cambios guardados')).toBeTruthy()
  expect(calls).toContain('PATCH /api/songs/s1')
  cleanup()
  stub(false)
  app('/canciones')
  await screen.findByText('Himno ficticio')
  expect(screen.queryByRole('button', { name: /^Editar/ })).toBeNull()
})

test('an editor adds several reference links to a song, one at a time', async () => {
  const calls = stub(true)
  app('/canciones/s1/editar')
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar enlace' }))
  fireEvent.change(screen.getByLabelText('Enlace 1'), { target: { value: 'https://evil.example/x' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  expect(await screen.findByText('Pega un enlace de YouTube o Spotify.')).toBeTruthy()
  expect(calls).not.toContain('PATCH /api/songs/s1')
  fireEvent.change(screen.getByLabelText('Enlace 1'), { target: { value: 'https://youtu.be/ejemplo' } })
  fireEvent.click(screen.getByRole('button', { name: 'Agregar enlace' }))
  fireEvent.change(screen.getByLabelText('Enlace 2'), { target: { value: 'https://spotify.link/ejemplo' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  expect(await screen.findByText('Cambios guardados')).toBeTruthy()
  expect(calls.bodies.at(-1)).toMatchObject({ links: ['https://youtu.be/ejemplo', 'https://spotify.link/ejemplo'] })
  // Ya guardados, cada uno se ve con su plataforma; el campo solo aparece al pedirlo.
  expect(screen.getByRole('link', { name: 'Abrir en YouTube' }).getAttribute('href')).toBe('https://youtu.be/ejemplo')
  expect(screen.queryByLabelText('Spotify')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Editar enlace 2, Spotify' }))
  expect((screen.getByLabelText('Spotify') as HTMLInputElement).value).toBe('https://spotify.link/ejemplo')
})

test('deleting a song asks first and explains when it is in use', async () => {
  const used = new Response(JSON.stringify({ error: 'Song in use' }), { status: 409 })
  const calls = stub(true, undefined, (method) => (method === 'DELETE' && calls.filter((call) => call === 'DELETE /api/songs/s1').length === 1 ? used : new Response(null, { status: 204 })))
  app('/canciones/s1/editar')
  fireEvent.click(await screen.findByRole('button', { name: 'Eliminar canción' }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Eliminar canción' }))
  expect(await screen.findByText('No se puede eliminar: está en el setlist de algún servicio.')).toBeTruthy()
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Eliminar canción' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(await screen.findByText('Himno ficticio')).toBeTruthy()
})

test('on desktop an editor picks a song and edits it beside the list, keeping the search', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }))
  const calls = stub(true)
  app('/canciones')
  expect(await screen.findByText('Elige una canción')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Buscar canciones'), { target: { value: 'ejemplo' } })
  fireEvent.click(await screen.findByText('Canción de ejemplo'))
  expect((await screen.findByLabelText('Título') as HTMLInputElement).value).toBe('Canción de ejemplo')
  expect((screen.getByLabelText('Buscar canciones') as HTMLInputElement).value).toBe('ejemplo')
  expect(screen.getByRole('button', { name: /^Canción de ejemplo\s*G\s*Autora Uno/ }).getAttribute('aria-current')).toBe('true')
  fireEvent.change(screen.getByLabelText('BPM (opcional)'), { target: { value: '72' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
  await waitFor(() => expect(calls).toContain('PATCH /api/songs/s1'))
  expect(calls.bodies).toContainEqual({ title: 'Canción de ejemplo', author: 'Autora Uno', bpm: 72 })
  expect(await screen.findByText('Elige una canción')).toBeTruthy()
  cleanup()
  stub(false)
  app('/canciones')
  fireEvent.click(await screen.findByText('Himno ficticio'))
  expect(await screen.findByText('Letra')).toBeTruthy()
})

test('an empty library invites an editor to add the first song, and tells a reader who edits it', async () => {
  const kept = library.splice(0, library.length)
  const keptGeneral = general.splice(0, general.length)
  try {
    stub(true)
    app('/canciones?lista=general')
    expect(await screen.findByText('Agrega la primera con «Nueva».')).toBeTruthy()
    cleanup()
    stub(false)
    app('/canciones?lista=general')
    expect(await screen.findByText('La biblioteca la edita quien tenga ese acceso.')).toBeTruthy()
    cleanup()
    // La lista de la iglesia vacía no es la biblioteca vacía: manda a «General» o a los setlists.
    stub(true)
    app('/canciones')
    expect(await screen.findByText('Mi iglesia aún no tiene cantos')).toBeTruthy()
  } finally { library.push(...kept); general.push(...keptGeneral) }
})

test('the library is ordered by use, either way, and each song says how long ago it was used', async () => {
  const calls = stub(false)
  app('/canciones')
  await screen.findByText('Canción de ejemplo')
  expect(calls.some((call) => call.includes('sort=title') && call.includes('dir=asc'))).toBe(true)
  expect(screen.getByRole('button', { name: 'A–Z' }).getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(screen.getByRole('button', { name: 'Más usadas' }))
  await waitFor(() => expect(calls.some((call) => call.includes('sort=uses') && call.includes('dir=desc'))).toBe(true))
  fireEvent.click(screen.getByRole('button', { name: 'Menos usadas' }))
  await waitFor(() => expect(calls.some((call) => call.includes('sort=uses') && call.includes('dir=asc'))).toBe(true))
  fireEvent.click(screen.getByRole('button', { name: 'Invertir orden' }))
  await waitFor(() => expect(calls.at(-1)).toContain('dir=desc'))
  expect(screen.getByRole('button', { name: 'Invertir orden' }).getAttribute('aria-pressed')).toBe('true')
  // Sorted by use the row also says how many times.
  expect(screen.getAllByText(/^\d+ veces?, la última /).length).toBeGreaterThan(0)
})

test('a library with more than a page offers «Cargar más» until it runs out', async () => {
  const kept = library.splice(0, library.length, ...Array.from({ length: 60 }, (_, index) => ({ id: `m${index}`, title: `Tema ${String(index).padStart(2, '0')}`, author: 'Autor' })))
  try {
    const calls = stub(false)
    app('/canciones')
    expect(await screen.findByText('50 canciones o más')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
    expect(await screen.findByText('60 canciones')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Cargar más' })).toBeNull()
    expect(calls.some((call) => call.includes('offset=50'))).toBe(true)
  } finally {
    library.splice(0, library.length, ...kept)
  }
})

test('each song shows title, author and how long ago this church used it, and nothing else', async () => {
  stub(false)
  app('/canciones')
  const used = (await screen.findByText('Canción de ejemplo')).closest('li')!
  expect(within(used).getByText('Autora Uno')).toBeTruthy()
  expect(within(used).getByText(/^Usada hace \d+ meses$/)).toBeTruthy()
  expect(within(used).getByText(/^\d+ meses$/)).toBeTruthy()
  expect(within(screen.getByText('Himno ficticio').closest('li')!).getByText('Sin usar')).toBeTruthy()
  expect(screen.queryByText(/Programada|Sin letra|Sin acordes/)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Sin letra' })).toBeNull()
})

test('the author is optional when creating and editing; the title is still required', async () => {
  const calls = stub(true)
  app('/canciones/nueva')
  expect(await screen.findByLabelText('Autor (opcional)')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Guardar y escribir la letra' }))
  expect(screen.getByText('Escribe el título.')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Tema sin autor' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar y escribir la letra' }))
  expect(await screen.findByText('Letra')).toBeTruthy()
  expect(screen.queryByText('Escribe el autor.')).toBeNull()
  expect(calls.bodies).toContainEqual({ title: 'Tema sin autor', author: '' })
  cleanup()
  const edits = stub(true)
  app('/canciones/s1/editar')
  fireEvent.change(await screen.findByLabelText('Autor (opcional)'), { target: { value: '  ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  await waitFor(() => expect(edits).toContain('PATCH /api/songs/s1'))
  expect(edits.bodies).toContainEqual({ title: 'Canción de ejemplo', author: '', bpm: null })
})

test('a song without author shows only its title in the list', async () => {
  const kept = library[1].author
  library[1].author = ''
  try {
    stub(false)
    app('/canciones')
    const row = (await screen.findByText('Himno ficticio')).closest('li')!
    expect(row.querySelectorAll('small')).toHaveLength(0)
  } finally {
    library[1].author = kept
  }
})

test('downloading the library saves every song in one request and says when and how many', async () => {
  const calls = stub(false)
  fakeCaches()
  app('/canciones')
  fireEvent.click(await screen.findByRole('button', { name: 'Descargar biblioteca' }))
  expect(await screen.findByText(/^Biblioteca guardada · .+ · 2 cantos$/)).toBeTruthy()
  expect(calls.filter((call) => call === 'GET /api/songs/library')).toHaveLength(1)
  expect(screen.getByRole('button', { name: 'Actualizar biblioteca' })).toBeTruthy()
})

test('when the browser cannot keep the library, or saving fails, the screen says so', async () => {
  stub(false)
  vi.stubGlobal('caches', undefined)
  app('/canciones')
  fireEvent.click(await screen.findByRole('button', { name: 'Descargar biblioteca' }))
  expect(await screen.findByText('Este navegador no puede guardar la biblioteca.')).toBeTruthy()
  cleanup()
  stub(false)
  fakeCaches().failPut = true
  app('/canciones')
  fireEvent.click(await screen.findByRole('button', { name: 'Descargar biblioteca' }))
  expect(await screen.findByText('No se pudo guardar la biblioteca; se conserva la copia anterior.')).toBeTruthy()
})

test('the list opens on «Mi iglesia» and «General» shows the rest of the library, marking what the church already has', async () => {
  const calls = stub(false)
  app('/canciones')
  expect(await screen.findByText('Canción de ejemplo')).toBeTruthy()
  expect(calls.some((call) => call.includes('scope=church'))).toBe(true)
  expect(screen.getByRole('button', { name: 'Mi iglesia' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.queryByText('Canto general')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'General' }))
  expect(await screen.findByText('Canto general')).toBeTruthy()
  expect(calls.some((call) => call.includes('scope=general'))).toBe(true)
  expect(within(screen.getByText('Canción de ejemplo').closest('li')!).getByText('En Mi iglesia')).toBeTruthy()
  expect(within(screen.getByText('Canto general').closest('li')!).queryByText('En Mi iglesia')).toBeNull()
})

test('a song the church marked as new shows «Nuevo»', async () => {
  stub(false)
  app('/canciones')
  expect(within((await screen.findByText('Canción de ejemplo')).closest('li')!).getByText('Nuevo')).toBeTruthy()
  expect(within(screen.getByText('Himno ficticio').closest('li')!).queryByText('Nuevo')).toBeNull()
})

const selecting = async () => {
  app('/canciones?lista=general')
  expect(await screen.findByText('Canto general')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Seleccionar' }))
}

test('whoever edits the church can select songs; a member cannot', async () => {
  stub(false)
  app('/canciones?lista=general')
  expect(await screen.findByText('Canto general')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Seleccionar' })).toBeTruthy()
  cleanup()
  activeChurch = { ...church, canEdit: false }
  app('/canciones?lista=general')
  expect(await screen.findByText('Canto general')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Seleccionar' })).toBeNull()
})

test('marking songs of General and pressing «Agregar a Mi iglesia» sends every id in one request', async () => {
  const calls = stub(false)
  await selecting()
  // Lo que ya está en Mi iglesia no se puede marcar.
  expect((screen.getByRole('checkbox', { name: /Canción de ejemplo/ }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getByRole('checkbox', { name: /Canto general/ }))
  fireEvent.click(screen.getByRole('checkbox', { name: /Otro canto general/ }))
  expect(screen.getByText('2 seleccionados')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Agregar a Mi iglesia' }))
  expect(await screen.findByText('Se agregaron 2 cantos a Mi iglesia.')).toBeTruthy()
  expect(calls.filter((call) => call === 'POST /api/songs/church')).toHaveLength(1)
  expect(calls.bodies.at(-1)).toEqual({ songIds: ['s3', 's4'] })
  expect(screen.getByRole('button', { name: 'Seleccionar' })).toBeTruthy()
})

test('«Seleccionar todo» marks the loaded songs that are not in Mi iglesia yet', async () => {
  stub(false)
  await selecting()
  fireEvent.click(screen.getByRole('button', { name: 'Seleccionar todo' }))
  expect(screen.getByText('2 seleccionados')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  expect(screen.queryByText('2 seleccionados')).toBeNull()
})

test('when adding fails the selection is kept and the screen says so', async () => {
  stub(false, undefined, undefined, () => new Response('{}', { status: 500 }))
  await selecting()
  fireEvent.click(screen.getByRole('checkbox', { name: /Canto general/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Agregar a Mi iglesia' }))
  expect(await screen.findByText('No se pudo agregar. Inténtalo de nuevo.')).toBeTruthy()
  expect(screen.getByText('1 seleccionado')).toBeTruthy()
})

test('a song marked before searching is not sent when it is no longer on screen', async () => {
  const calls = stub(false)
  await selecting()
  fireEvent.click(screen.getByRole('checkbox', { name: /Canto general/ }))
  fireEvent.change(screen.getByLabelText('Buscar canciones'), { target: { value: 'otro' } })
  await waitFor(() => expect(screen.queryByText('Canto general')).toBeNull())
  expect(screen.getByText('0 seleccionados')).toBeTruthy()
  fireEvent.click(await screen.findByRole('checkbox', { name: /Otro canto general/ }))
  expect(screen.getByText('1 seleccionado')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Agregar a Mi iglesia' }))
  expect(await screen.findByText('Se agregó 1 canto a Mi iglesia.')).toBeTruthy()
  expect(calls.bodies.at(-1)).toEqual({ songIds: ['s4'] })
})

test('inside General a filter shows only the songs Mi iglesia does not have', async () => {
  const calls = stub(false)
  app('/canciones?lista=general')
  expect(await screen.findByText('Canto general')).toBeTruthy()
  expect(screen.getByText('Canción de ejemplo')).toBeTruthy()
  const filter = screen.getByRole('button', { name: 'Faltan en Mi iglesia' })
  expect(filter.getAttribute('aria-pressed')).toBe('false')
  fireEvent.click(filter)
  await waitFor(() => expect(screen.queryByText('Canción de ejemplo')).toBeNull())
  expect(calls.some((call) => call.includes('scope=missing'))).toBe(true)
  expect(await screen.findByText('Canto general')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Faltan en Mi iglesia' }).getAttribute('aria-pressed')).toBe('true')
})

test('the «Faltan en Mi iglesia» filter exists only in General and is dropped when going back to Mi iglesia', async () => {
  const calls = stub(false)
  app('/canciones?lista=general&faltan=1')
  expect(await screen.findByText('Canto general')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Mi iglesia' }))
  expect(await screen.findByText('Canción de ejemplo')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Faltan en Mi iglesia' })).toBeNull()
  expect(calls.at(-1)).toContain('scope=church')
})

test('with the «Faltan en Mi iglesia» filter and nothing left, the screen says General is all in Mi iglesia', async () => {
  const kept = general.splice(0, general.length)
  try {
    stub(false)
    app('/canciones?lista=general&faltan=1')
    expect(await screen.findByText('Ya tienes todo General en Mi iglesia')).toBeTruthy()
  } finally { general.push(...kept) }
})

test('after adding songs from General, Mi iglesia and the missing filter show the new state without reloading', async () => {
  const inChurch = new Set<string>(['s1'])
  let churchReads = 0
  const all: Row[] = [...library, ...general]
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
    if (url === '/api/active-church') return reply(200, church)
    if (url === '/api/songs/access') return reply(200, { canCreate: false })
    if (url === '/api/songs/church' && init?.method === 'POST') {
      for (const id of (JSON.parse(String(init.body)) as { songIds: string[] }).songIds) inChurch.add(id)
      return reply(200, { added: 1 })
    }
    if (url.startsWith('/api/songs?')) {
      const scope = new URL(url, 'http://servidor.invalid').searchParams.get('scope')
      if (scope === 'church') churchReads += 1
      const rows = all.map((song) => ({ ...song, inChurch: inChurch.has(song.id) }))
        .filter((song) => scope === 'church' ? song.inChurch : scope === 'missing' ? !song.inChurch : true)
      return reply(200, rows)
    }
    return reply(404, {})
  }))
  app('/canciones')
  expect(await screen.findByText('Canción de ejemplo')).toBeTruthy()
  expect(screen.queryByText('Canto general')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'General' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Faltan en Mi iglesia' }))
  expect(await screen.findByText('Canto general')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Seleccionar' }))
  fireEvent.click(screen.getByRole('checkbox', { name: /Canto general/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Agregar a Mi iglesia' }))
  expect(await screen.findByText('Se agregó 1 canto a Mi iglesia.')).toBeTruthy()
  // La lista de Mi iglesia, que no se está viendo, se descarta sin pedirla ahora: al abrirla carga de cero, nunca se enseña vieja.
  expect(churchReads).toBe(1)
  // El filtro «Faltan» ya no lo muestra y Mi iglesia sí.
  await waitFor(() => expect(screen.queryByText('Canto general')).toBeNull())
  fireEvent.click(screen.getByRole('button', { name: 'Mi iglesia' }))
  expect(await screen.findByText('Canto general')).toBeTruthy()
})

test('changing between Mi iglesia and General never shows the rows of the other list while the new one loads', async () => {
  let release: (() => void) | undefined
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
    if (url === '/api/active-church') return reply(200, church)
    if (url === '/api/songs/access') return reply(200, { canCreate: false })
    if (url.startsWith('/api/songs?')) {
      if (url.includes('scope=general')) await new Promise<void>((resolve) => { release = resolve })
      return reply(200, url.includes('scope=general') ? [...library, ...general] : library)
    }
    return reply(404, {})
  }))
  app('/canciones')
  expect(await screen.findByText('Himno ficticio')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'General' }))
  expect(await screen.findByText('Cargando canciones…')).toBeTruthy()
  expect(screen.queryByText('Himno ficticio')).toBeNull()
  release?.()
  expect(await screen.findByText('Canto general')).toBeTruthy()
})
