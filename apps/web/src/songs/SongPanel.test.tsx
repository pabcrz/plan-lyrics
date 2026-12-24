import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { church, mount } from '../calendar/test-utils'
import { LyricsEditPage } from '../lyrics/LyricsEditPage'
import { chorded, stubLyrics, type LyricsOptions } from '../lyrics/lyrics-test-utils'
import { EditSongPage } from './EditSongPage'
import { SongsPage } from './SongsPage'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

// Solo datos ficticios.
const library = [{ id: 's1', title: 'Canción de ejemplo', author: 'Autora Uno' }, { id: 's2', title: 'Otra canción inventada', author: '' }]
const desktop = (matches: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({ matches, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }))

/** La letra la sirve `stubLyrics`; aquí se agregan la biblioteca y el guardado de título y autor. */
function server(options: LyricsOptions & { songFailure?: Response } = {}) {
  const lyrics = stubLyrics({ song: { title: 'Canción de ejemplo', author: 'Autora Uno', bpm: null }, ...options })
  const lyricsFetch = globalThis.fetch
  const patches: unknown[] = []
  const marks: unknown[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
    if (url === '/api/active-church') return reply(200, church)
    if (url === '/api/songs/access') return reply(200, { canCreate: true })
    if (url.startsWith('/api/songs?')) return reply(200, library)
    if (url === '/api/songs/s1/church') {
      if (init?.method === 'PUT') { marks.push(JSON.parse(String(init.body))); return reply(200, { inChurch: true, ...JSON.parse(String(init.body)) }) }
      return reply(200, { inChurch: true, isNew: false, canEdit: true })
    }
    if (url === '/api/songs/s1' && init?.method === 'PATCH') {
      patches.push(JSON.parse(String(init.body)))
      return options.songFailure ?? reply(200, { id: 's1', ...JSON.parse(String(init.body)) })
    }
    // Cada canto responde con sus datos, como la API real.
    if (url === '/api/songs/s2/lyrics') return reply(200, { ...await (await lyricsFetch(url, init)).json(), title: library[1]!.title, author: library[1]!.author })
    return lyricsFetch(url, init)
  }))
  return { patches, marks, puts: lyrics.writes }
}

const app = (path = '/canciones') => mount(
  <Routes>
    <Route path="/canciones" element={<SongsPage />}>
      <Route path=":songId/editar" element={<EditSongPage />} />
    </Route>
    <Route path="/canciones/:songId/letra" element={<p>Vista de la letra</p>} />
    <Route path="/canciones/:songId/letra/editar" element={<LyricsEditPage />} />
  </Routes>, path)

async function open() {
  app()
  fireEvent.click(await screen.findByText('Canción de ejemplo'))
  await screen.findByRole('group', { name: 'Intro' })
}
const save = () => screen.getByRole('button', { name: 'Guardar' })

test('on desktop the panel edits title, author and lyrics together, with one Guardar', async () => {
  desktop(true)
  server()
  await open()
  expect(screen.getByLabelText('Título')).toHaveValue('Canción de ejemplo')
  expect(screen.getByLabelText('Autor (opcional)')).toHaveValue('Autora Uno')
  expect(screen.getByRole('button', { name: 'Pegar canto completo' })).toBeInTheDocument()
  expect(screen.getByRole('list', { name: 'Orden del canto' })).toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: 'Guardar' })).toHaveLength(1)
  expect(screen.queryByRole('button', { name: 'Guardar cambios' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Eliminar canción' })).toBeInTheDocument()
  expect(save()).toBeDisabled()
})

test('changing only the title sends only the song', async () => {
  desktop(true)
  const api = server()
  await open()
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Título nuevo' } })
  fireEvent.click(save())
  expect(await screen.findByText('Elige una canción')).toBeInTheDocument()
  expect(api.patches).toEqual([{ title: 'Título nuevo', author: 'Autora Uno', bpm: null }])
  expect(api.puts()).toHaveLength(0)
})

test('the title is still required in the panel', async () => {
  desktop(true)
  const api = server()
  await open()
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: ' ' } })
  fireEvent.click(save())
  expect(await screen.findByText('Escribe el título.')).toBeInTheDocument()
  expect(api.patches).toHaveLength(0)
})

test('changing only the lyrics sends only the lyrics', async () => {
  desktop(true)
  const api = server()
  await open()
  fireEvent.change(screen.getAllByLabelText('Texto')[0], { target: { value: 'Texto nuevo inventado' } })
  fireEvent.click(save())
  expect(await screen.findByText('Elige una canción')).toBeInTheDocument()
  expect(api.patches).toHaveLength(0)
  expect(api.puts()).toHaveLength(1)
})

test('changing both sends both', async () => {
  desktop(true)
  const api = server()
  await open()
  fireEvent.change(screen.getByLabelText('Autor (opcional)'), { target: { value: '' } })
  fireEvent.change(screen.getAllByLabelText('Texto')[0], { target: { value: 'Texto nuevo inventado' } })
  fireEvent.click(save())
  expect(await screen.findByText('Elige una canción')).toBeInTheDocument()
  expect(api.patches).toEqual([{ title: 'Canción de ejemplo', author: '', bpm: null }])
  expect(api.puts()).toHaveLength(1)
})

test('when the song saves and the lyrics do not, it says so and keeps the edits', async () => {
  desktop(true)
  const api = server({ writeStatus: 500 })
  await open()
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Título nuevo' } })
  fireEvent.change(screen.getAllByLabelText('Texto')[0], { target: { value: 'Texto nuevo inventado' } })
  fireEvent.click(save())
  expect(await screen.findByText(/Se guardaron el título y el autor, pero no la letra\./)).toBeInTheDocument()
  expect(screen.getByLabelText('Título')).toHaveValue('Título nuevo')
  expect(screen.getAllByLabelText('Texto')[0]).toHaveValue('Texto nuevo inventado')
  expect(api.patches).toHaveLength(1)
  // Al reintentar, la canción ya está guardada: solo va la letra.
  fireEvent.click(save())
  await waitFor(() => expect(api.puts()).toHaveLength(2))
  expect(api.patches).toHaveLength(1)
})

test('when the song does not save, the lyrics are not sent and the edits stay', async () => {
  desktop(true)
  const api = server({ songFailure: new Response(JSON.stringify({ error: 'Song exists' }), { status: 409 }) })
  await open()
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Repetido' } })
  fireEvent.change(screen.getAllByLabelText('Texto')[0], { target: { value: 'Texto nuevo inventado' } })
  fireEvent.click(save())
  expect(await screen.findByText(/Ya existe una canción con ese título y autor\..*No se guardó nada/)).toBeInTheDocument()
  expect(api.puts()).toHaveLength(0)
  expect(screen.getAllByLabelText('Texto')[0]).toHaveValue('Texto nuevo inventado')
})

test('saving a song whose title and author match another one is not refused: it saves and says which one is the same', async () => {
  desktop(true)
  const same = { id: 's2', title: 'Canción de ejemplo', author: '' }
  server({ songFailure: new Response(JSON.stringify({ id: 's1', title: 'Canción de ejemplo', author: '', sameAs: same }), { status: 200 }) })
  await open()
  fireEvent.change(screen.getByLabelText('Autor (opcional)'), { target: { value: '' } })
  fireEvent.click(save())
  expect(await screen.findByText(/Guardado\. Ya hay otra canción con ese título y autor: Canción de ejemplo\./)).toBeInTheDocument()
  expect(screen.queryByText(/Ya existe una canción/)).not.toBeInTheDocument()
})

test('a published lyric asks before saving, and a version conflict is explained, from the panel', async () => {
  desktop(true)
  const api = server({ published: true, writeStatus: 409 })
  await open()
  fireEvent.change(screen.getAllByLabelText('Texto')[0], { target: { value: 'Texto nuevo inventado' } })
  fireEvent.click(save())
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Guardar y mantener publicada' }))
  expect(await screen.findByText('La letra cambió mientras la editabas')).toBeInTheDocument()
  expect(api.puts()).toHaveLength(1)
  expect(screen.getAllByLabelText('Texto')[0]).toHaveValue('Texto nuevo inventado')
})

test('switching songs or starting a new one with unsaved changes asks first, and keeps the edits until discarded', async () => {
  desktop(true)
  server()
  await open()
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Título cambiado' } })
  fireEvent.click(screen.getByText('Otra canción inventada'))
  const sheet = await screen.findByRole('dialog', { name: '¿Cambiar sin guardar?' })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Seguir editando' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '¿Cambiar sin guardar?' })).not.toBeInTheDocument())
  expect(screen.getByLabelText('Título')).toHaveValue('Título cambiado')
  fireEvent.click(screen.getAllByRole('button', { name: /Nueva/ })[0]!)
  fireEvent.click(within(await screen.findByRole('dialog', { name: '¿Cambiar sin guardar?' })).getByRole('button', { name: 'Seguir editando' }))
  fireEvent.click(screen.getByText('Otra canción inventada'))
  fireEvent.click(within(await screen.findByRole('dialog', { name: '¿Cambiar sin guardar?' })).getByRole('button', { name: 'Descartar cambios' }))
  await waitFor(() => expect(screen.getByLabelText('Título')).toHaveValue('Otra canción inventada'))
})

test('with unsaved changes, the main navigation asks first and closing the tab is held back', async () => {
  desktop(true)
  server()
  await open()
  const unload = () => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented }
  expect(unload()).toBe(false)
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Título cambiado' } })
  expect(unload()).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Inicio' }))
  fireEvent.click(within(await screen.findByRole('dialog', { name: '¿Cambiar sin guardar?' })).getByRole('button', { name: 'Seguir editando' }))
  expect(screen.getByLabelText('Título')).toHaveValue('Título cambiado')
})

test('switching songs without changes opens the other song right away', async () => {
  desktop(true)
  server()
  await open()
  fireEvent.click(screen.getByText('Otra canción inventada'))
  await waitFor(() => expect(screen.getByLabelText('Título')).toHaveValue('Otra canción inventada'))
  expect(screen.queryByRole('dialog', { name: '¿Cambiar sin guardar?' })).not.toBeInTheDocument()
})

test('on mobile «Editar canción» edits the song and only shows the lyrics; the lyrics editor is its own screen', async () => {
  desktop(false)
  server()
  app('/canciones/s1/editar')
  expect(await screen.findByLabelText('Título')).toHaveValue('Canción de ejemplo')
  expect(screen.getByLabelText('Autor (opcional)')).toHaveValue('Autora Uno')
  expect(screen.getByLabelText('BPM (opcional)')).toHaveValue('')
  expect(screen.getByText('Tonalidad base de la canción')).toBeInTheDocument()
  expect(screen.getByText('Texto inventado del coro')).toBeInTheDocument()
  expect(screen.queryByLabelText('Texto')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Pegar canto completo' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Guardar cambios' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Editar letra y acordes' }))
  expect(await screen.findByRole('group', { name: 'Intro' })).toBeInTheDocument()
  expect(screen.queryByLabelText('Título')).not.toBeInTheDocument()
})

test('going back steps one screen at a time, however many times the lyrics editor was opened', async () => {
  desktop(false)
  server()
  app('/canciones/s1/editar')
  for (let round = 0; round < 3; round++) {
    fireEvent.click(await screen.findByRole('button', { name: 'Editar letra y acordes' }))
    await screen.findByRole('group', { name: 'Intro' })
    fireEvent.click(screen.getByRole('button', { name: 'Volver' }))
    await screen.findByLabelText('Título')
  }
  // Guardar la letra también regresa a «Editar canción», sin apilarla; desde ahí, atrás va a la letra.
  fireEvent.click(screen.getByRole('button', { name: 'Editar letra y acordes' }))
  fireEvent.change((await screen.findAllByLabelText('Texto'))[0], { target: { value: 'Texto nuevo inventado' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
  expect(await screen.findByLabelText('Título')).toHaveValue('Canción de ejemplo')
  expect(screen.getByText('Letra guardada')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Volver' }))
  expect(await screen.findByText('Vista de la letra')).toBeInTheDocument()
})

test('saves the tempo and the base key with the song, stays on the screen and checks the tempo', async () => {
  desktop(false)
  const api = server({ key: 'G' })
  app('/canciones/s1/editar')
  fireEvent.change(await screen.findByLabelText('BPM (opcional)'), { target: { value: '7' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  expect(await screen.findByText('Escribe un número entero de 20 a 300, o déjalo vacío.')).toBeInTheDocument()
  expect(api.patches).toHaveLength(0)
  fireEvent.change(screen.getByLabelText('BPM (opcional)'), { target: { value: '72' } })
  fireEvent.click(screen.getByRole('button', { name: 'Menor' }))
  fireEvent.click(screen.getByRole('button', { name: 'Em' }))
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  expect(await screen.findByText('Cambios guardados')).toBeInTheDocument()
  expect(api.patches).toEqual([{ title: 'Canción de ejemplo', author: 'Autora Uno', bpm: 72, key: 'Em' }])
  expect(screen.getByRole('button', { name: 'Editar letra y acordes' })).toBeInTheDocument()
  // Tocar de nuevo la tonalidad la quita; sin cambios en la tonalidad, no se manda.
  fireEvent.click(screen.getByRole('button', { name: 'Em' }))
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  await waitFor(() => expect(api.patches).toHaveLength(2))
  expect(api.patches[1]).toEqual({ title: 'Canción de ejemplo', author: 'Autora Uno', bpm: 72, key: null })
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Otro título' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  await waitFor(() => expect(api.patches).toHaveLength(3))
  expect(api.patches[2]).toEqual({ title: 'Otro título', author: 'Autora Uno', bpm: 72 })
})

test('whoever edits General changes the general list and the one of their church apart, each only when it changes', async () => {
  desktop(false)
  const api = server()
  app('/canciones/s1/editar')
  const visible = await screen.findByRole('switch', { name: /Visible en la lista general/ })
  expect(visible).toBeChecked()
  fireEvent.click(visible)
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  await waitFor(() => expect(api.patches).toHaveLength(1))
  expect(api.patches[0]).toEqual({ title: 'Canción de ejemplo', author: 'Autora Uno', bpm: null, visibleToCongregation: false })
  expect(api.marks).toEqual([])
  fireEvent.click(screen.getByRole('switch', { name: /Visible para la congregación de Betel/ }))
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Otro título' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  await waitFor(() => expect(api.patches).toHaveLength(2))
  expect(api.patches[1]).not.toHaveProperty('visibleToCongregation')
  await waitFor(() => expect(api.marks).toEqual([{ visible: false }]))
})

test.each([false, true])('from a church only its own visibility is offered, for a General song or its own (desktop: %s)', async (wide) => {
  for (const versionOf of [{ makesCopy: true }, { ofChurch: true }]) {
    desktop(wide)
    const api = server({ versionOf })
    app('/canciones/s1/editar')
    const visible = await screen.findByRole('switch', { name: /Visible para la congregación de Betel/ })
    expect(visible).toBeChecked()
    expect(screen.queryByRole('switch', { name: /lista general/ })).not.toBeInTheDocument()
    fireEvent.click(visible)
    fireEvent.click(screen.getByRole('button', { name: wide ? 'Guardar' : 'Guardar cambios' }))
    await waitFor(() => expect(api.marks).toEqual([{ visible: false }]))
    expect(api.patches[0]).not.toHaveProperty('visibleToCongregation')
    cleanup()
  }
})

test('the switch «Canto nuevo» starts off and is saved on the church only when it changes', async () => {
  desktop(false)
  const api = server()
  app('/canciones/s1/editar')
  const isNew = await screen.findByRole('switch', { name: /Canto nuevo/ })
  expect(isNew).not.toBeChecked()
  fireEvent.click(isNew)
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  await waitFor(() => expect(api.marks).toHaveLength(1))
  expect(api.marks[0]).toEqual({ isNew: true })
  expect(api.patches[0]).toEqual({ title: 'Canción de ejemplo', author: 'Autora Uno', bpm: null })
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Otro título' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  await waitFor(() => expect(api.patches).toHaveLength(2))
  expect(api.marks).toHaveLength(1)
})

test('leaving with unsaved changes asks first', async () => {
  desktop(false)
  const api = server()
  app('/canciones/s1/editar')
  fireEvent.change(await screen.findByLabelText('Título'), { target: { value: 'Cambio sin guardar' } })
  fireEvent.click(screen.getByRole('button', { name: 'Volver' }))
  const dialog = await screen.findByRole('dialog', { name: '¿Salir sin guardar?' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Seguir editando' }))
  expect(screen.getByLabelText('Título')).toHaveValue('Cambio sin guardar')
  fireEvent.click(screen.getByRole('button', { name: 'Volver' }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Descartar cambios' }))
  expect(await screen.findByText('Vista de la letra')).toBeInTheDocument()
  expect(api.patches).toHaveLength(0)
})

test('duplicates the song as a new arrangement and opens it; a taken title is explained', async () => {
  desktop(false)
  server()
  app('/canciones/s1/editar')
  fireEvent.click(await screen.findByRole('button', { name: 'Duplicar como arreglo nuevo' }))
  const sheet = await screen.findByRole('dialog')
  expect(within(sheet).getByLabelText('Título')).toHaveValue('Canción de ejemplo (arreglo)')
  fireEvent.change(within(sheet).getByLabelText('Título'), { target: { value: 'Repetido' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Crear arreglo' }))
  expect(await within(sheet).findByRole('alert')).toHaveTextContent('Ya existe una canción con ese título y autor')
  fireEvent.change(within(sheet).getByLabelText('Título'), { target: { value: 'Canto acústico' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Crear arreglo' }))
  expect(await screen.findByText('Vista de la letra')).toBeInTheDocument()
})

const roots = (body: unknown) => (body as { key: string; sections: Array<{ chordPro: string | null }> })

test('on mobile, changing the base key of a song with chords can move them too', async () => {
  desktop(false)
  const api = server({ key: 'G', sections: chorded })
  app('/canciones/s1/editar')
  await screen.findByLabelText('Título')
  fireEvent.click(screen.getByRole('button', { name: 'A' }))
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  expect(api.patches).toEqual([])
  fireEvent.click(await screen.findByRole('button', { name: 'Transportar los acordes' }))
  expect(await screen.findByText('Cambios guardados')).toBeInTheDocument()
  expect(api.patches).toEqual([{ title: 'Canción de ejemplo', author: 'Autora Uno', bpm: null }])
  expect(roots(api.puts()[0]!.body).key).toBe('A')
  expect(roots(api.puts()[0]!.body).sections.map((section) => section.chordPro)).toEqual([
    '[A]Línea inventada [E]de la introducción', '[A]Primera línea [F#m]de una estrofa ficticia\nSegunda línea de la misma estrofa', null,
  ])
  expect(screen.getAllByText('F#m')).not.toHaveLength(0)
})

test('on mobile, the base key alone can still be corrected without touching the chords', async () => {
  desktop(false)
  const api = server({ key: 'G', sections: chorded })
  app('/canciones/s1/editar')
  await screen.findByLabelText('Título')
  fireEvent.click(screen.getByRole('button', { name: 'A' }))
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Solo corregir el tono' }))
  expect(await screen.findByText('Cambios guardados')).toBeInTheDocument()
  expect(api.patches).toEqual([{ title: 'Canción de ejemplo', author: 'Autora Uno', bpm: null, key: 'A' }])
  expect(api.puts()).toHaveLength(0)
})

test('on desktop, changing the base key with chords asks whether to move them', async () => {
  desktop(true)
  const api = server({ key: 'G', sections: chorded })
  await open()
  fireEvent.click(screen.getByRole('button', { name: 'A' }))
  fireEvent.click(save())
  fireEvent.click(await screen.findByRole('button', { name: 'Transportar los acordes' }))
  expect(await screen.findByText('Elige una canción')).toBeInTheDocument()
  expect(roots(api.puts()[0]!.body).key).toBe('A')
  expect(roots(api.puts()[0]!.body).sections[0]!.chordPro).toBe('[A]Línea inventada [E]de la introducción')
})

test('transposing to C# keeps the chosen name and spells the chords with sharps', async () => {
  desktop(false)
  const api = server({ key: 'G', sections: chorded })
  app('/canciones/s1/editar')
  await screen.findByLabelText('Título')
  fireEvent.click(screen.getByRole('button', { name: 'C#' }))
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Transportar los acordes' }))
  expect(await screen.findByText('Cambios guardados')).toBeInTheDocument()
  expect(roots(api.puts()[0]!.body).key).toBe('C#')
  expect(roots(api.puts()[0]!.body).sections[0]!.chordPro).toBe('[C#]Línea inventada [G#]de la introducción')
})

test('on desktop, a published song still confirms after choosing what to do with the chords', async () => {
  desktop(true)
  const api = server({ key: 'G', sections: chorded, published: true })
  await open()
  fireEvent.click(screen.getByRole('button', { name: 'A' }))
  fireEvent.click(save())
  fireEvent.click(await screen.findByRole('button', { name: 'Solo corregir el tono' }))
  expect(api.puts()).toHaveLength(0)
  fireEvent.click(await screen.findByRole('button', { name: 'Guardar y mantener publicada' }))
  expect(await screen.findByText('Elige una canción')).toBeInTheDocument()
  expect(roots(api.puts()[0]!.body).key).toBe('A')
  expect(roots(api.puts()[0]!.body).sections[0]!.chordPro).toBe('[G]Línea inventada [D]de la introducción')
})

test.each([['desktop', true], ['phone', false]])('a song the director typed can be confirmed as it is on %s', async (_name, wide) => {
  const { patches } = server({ song: { title: 'Canción de ejemplo', author: '', bpm: null, pending: true } })
  desktop(wide)
  app('/canciones/s1/editar')
  expect(await screen.findByText('Canto por registrar')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar así' }))
  await waitFor(() => expect(screen.queryByText('Canto por registrar')).toBeNull())
  expect(patches).toEqual([{ title: 'Canción de ejemplo', author: '' }])
})

test('when the mark of the church cannot be saved, the song is not saved either, so trying again works', async () => {
  desktop(false)
  const api = server({ versionOf: { makesCopy: true } })
  const answers = globalThis.fetch
  let fails = true
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => (fails && url === '/api/songs/s1/church' && init?.method === 'PUT' ? new Response('{}', { status: 503 }) : answers(url, init))))
  app('/canciones/s1/editar')
  fireEvent.click(await screen.findByRole('switch', { name: /Visible para la congregación de Betel/ }))
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Otro título' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  await screen.findByRole('alert')
  expect(api.patches).toEqual([])
  fails = false
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  await waitFor(() => expect([api.marks, api.patches.length]).toEqual([[{ visible: false }], 1]))
})
