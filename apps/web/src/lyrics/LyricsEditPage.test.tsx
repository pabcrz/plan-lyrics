import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { LyricsEditPage } from './LyricsEditPage'
import { chorded, mountAt, sample, stubLyrics, type LyricsOptions } from './lyrics-test-utils'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))

afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

function page(options: LyricsOptions = {}) {
  const server = stubLyrics(options)
  mountAt(
    <Routes>
      <Route path="/canciones/:songId/letra/editar" element={<LyricsEditPage />} />
      <Route path="/canciones/:songId/letra" element={<p>Vista de la letra</p>} />
    </Routes>, { pathname: '/canciones/c1/letra/editar', state: { title: 'Canción de ejemplo', back: '/servicios/s1/setlist' } })
  return server
}

const cards = () => Array.from(document.querySelectorAll<HTMLElement>('[data-section]'))
/** Las secciones llegan plegadas: se abre una tocando su nombre. */
const open = (name: string) => {
  const header = within(screen.getByRole('group', { name })).getByRole('button', { name: new RegExp(`^${name}`), expanded: undefined })
  if (header.getAttribute('aria-expanded') !== 'true') fireEvent.click(header)
}
/** Una sola lista: cada fila es una entrada del orden del canto; la primera de cada sección es su tarjeta, las demás son filas de repetición. */
const song = () => screen.getByRole('list', { name: 'Orden del canto' })
const rows = () => within(song()).getAllByRole('listitem')
const entries = () => rows().map((row, at) => {
  const name = within(row).queryByRole('group')?.getAttribute('aria-label') ?? row.getAttribute('aria-label')!.replace(', otra vez', '')
  return `${at + 1}. ${name}${within(row).getByRole('status').textContent}`
})
const save = () => screen.getByRole('button', { name: 'Guardar' })
const ready = async () => { await screen.findByRole('group', { name: 'Verso 1' }) }
const typeIn = (label: string | RegExp, value: string, index = 0) => fireEvent.change(screen.getAllByLabelText(label)[index], { target: { value } })

test('loads every section into a card with its type, numbering, repetitions and text', async () => {
  page()
  await ready()
  expect(cards()).toHaveLength(3)
  const second = within(cards()[1])
  expect(second.getByLabelText('Tipo')).toHaveValue('verso')
  expect(second.getByLabelText(/Número/)).toHaveValue('1')
  expect(second.getByLabelText(/Número/)).toHaveAttribute('placeholder', 'Por ejemplo, 2')
  expect(second.getByLabelText('Texto')).toHaveValue(sample[1].text)
  expect(within(cards()[2]).getByText('×2')).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Orden del canto' })).not.toBeInTheDocument()
})

test('keeps Guardar disabled until something changes and Descartar restores what was loaded', async () => {
  page()
  await ready()
  expect(save()).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Descartar cambios' })).not.toBeInTheDocument()
  typeIn('Texto', 'Otro texto inventado', 0)
  expect(save()).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: 'Descartar cambios' }))
  expect(screen.getAllByLabelText('Texto')[0]).toHaveValue(sample[0].text)
  expect(save()).toBeDisabled()
})

test('saves the sections in order with the version that was read', async () => {
  const server = page()
  await ready()
  typeIn('Texto', 'Texto nuevo de la intro', 0)
  open('Coro')
  await within(cards()[2]).findByRole('option', { name: 'Puente' })
  fireEvent.change(within(cards()[2]).getByLabelText('Tipo'), { target: { value: 'puente' } })
  fireEvent.click(screen.getByRole('button', { name: 'Más veces: entrada 3' }))
  fireEvent.click(save())
  await screen.findByText('Vista de la letra')
  expect(server.writes()).toHaveLength(1)
  expect(server.writes()[0].body).toEqual({
    version: 3, published: false,
    sections: [
      { type: 'intro', label: null, text: 'Texto nuevo de la intro', chordPro: null, repeat: 1 },
      { type: 'verso', label: '1', text: sample[1].text, chordPro: null, repeat: 1 },
      { type: 'puente', label: null, text: 'Texto inventado del coro', chordPro: null, repeat: 1 },
    ],
    order: [{ section: 0, times: 1 }, { section: 1, times: 1 }, { section: 2, times: 3 }],
  })
})

test('builds the order in one list: repeat a section in another row, move it from its handle and remove it, from 1 to 8 times', async () => {
  const server = page()
  await ready()
  expect(entries()).toEqual(['1. Intro×1', '2. Verso 1×1', '3. Coro×2'])
  expect(screen.getByRole('button', { name: 'Menos veces: entrada 1' })).toBeDisabled()
  open('Coro')
  fireEvent.click(screen.getByRole('button', { name: 'Repetir Coro' }))
  // La repetición es una fila corta, sin texto propio: la letra se escribe una sola vez.
  expect(entries()).toEqual(['1. Intro×1', '2. Verso 1×1', '3. Coro×2', '4. Coro×1'])
  expect(within(rows()[3]).queryByLabelText('Texto')).toBeNull()
  expect(cards()).toHaveLength(3)
  for (let times = 0; times < 7; times += 1) fireEvent.click(screen.getByRole('button', { name: 'Más veces: entrada 4' }))
  expect(screen.getByRole('button', { name: 'Más veces: entrada 4' })).toBeDisabled()
  expect(screen.queryByRole('button', { name: /^(Subir|Bajar) entrada/ })).toBeNull()
  fireEvent.keyDown(screen.getByRole('button', { name: /^Mover entrada 4\./ }), { key: 'ArrowUp' })
  await waitFor(() => expect(screen.getByRole('button', { name: /^Mover entrada 3\./ })).toHaveFocus())
  expect(entries()).toEqual(['1. Intro×1', '2. Verso 1×1', '3. Coro×8', '4. Coro×2'])
  fireEvent.click(screen.getByRole('button', { name: 'Quitar entrada 4' }))
  expect(entries()).toEqual(['1. Intro×1', '2. Verso 1×1', '3. Coro×8'])
  expect(cards()).toHaveLength(3)
  fireEvent.click(save())
  await screen.findByText('Vista de la letra')
  expect(server.writes()[0].body?.order).toEqual([{ section: 0, times: 1 }, { section: 1, times: 1 }, { section: 2, times: 8 }])
})

test('a section left out of the order stays at the end, says so, and goes back in with one tap', async () => {
  page({ order: [{ section: 0, times: 1 }, { section: 2, times: 2 }] })
  await ready()
  expect(entries()).toEqual(['1. Intro×1', '2. Coro×2'])
  expect(cards().map((card) => card.getAttribute('aria-label'))).toEqual(['Intro', 'Coro', 'Verso 1'])
  expect(within(cards()[2]).getByText('Fuera del orden, no se mostrará')).toBeInTheDocument()
  open('Verso 1')
  fireEvent.click(screen.getByRole('button', { name: 'Agregar Verso 1 al orden' }))
  expect(entries()).toEqual(['1. Intro×1', '2. Coro×2', '3. Verso 1×1'])
  expect(screen.queryByText('Fuera del orden, no se mostrará')).not.toBeInTheDocument()
})

test('duplicating a section makes an independent copy with its own name at the end of the order', async () => {
  const server = page({ sections: chorded, key: 'G' })
  await ready()
  open('Verso 1')
  fireEvent.click(screen.getByRole('button', { name: 'Duplicar Verso 1' }))
  expect(cards()).toHaveLength(4)
  // Las tarjetas siguen el orden del canto: la copia entra al final.
  expect(within(cards()[3]).getByLabelText(/Número/)).toHaveValue('2')
  expect(entries().at(-1)).toBe('4. Verso 2×1')
  fireEvent.click(save())
  await screen.findByText('Vista de la letra')
  const body = server.writes()[0].body!
  expect(body.sections[2]).toEqual({ ...body.sections[1], label: '2' })
  expect(body.order?.at(-1)).toEqual({ section: 2, times: 1 })
})

test('the type select lists the types of the catalog in its order', async () => {
  page()
  await ready()
  open('Intro')
  const select = within(cards()[0]).getByLabelText('Tipo')
  await within(select).findByRole('option', { name: 'Precoro' })
  expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual(['Intro', 'Verso', 'Precoro', 'Coro', 'Puente', 'Instrumental', 'Outro', 'Final'])
})

test('duplicating a chorus gives «Coro 2»', async () => {
  page()
  await ready()
  open('Coro')
  fireEvent.click(screen.getByRole('button', { name: 'Duplicar Coro' }))
  expect(within(cards()[3]).getByLabelText(/Número/)).toHaveValue('2')
  expect(entries().at(-1)).toBe('4. Coro 2×1')
})

test('pasting a Precoro creates a section of that type', async () => {
  const server = page({ sections: [] })
  await screen.findByRole('button', { name: 'Pegar canto completo' })
  fireEvent.click(screen.getByRole('button', { name: 'Pegar canto completo' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Pegar canto completo' }))
  fireEvent.change(dialog.getByLabelText('Texto del canto'), { target: { value: 'Verso 1:\nuno\n\nPrecoro:\ndos' } })
  expect(await dialog.findByText('Verso 1 · Precoro')).toBeInTheDocument()
  fireEvent.click(dialog.getByRole('button', { name: 'Usar este texto' }))
  fireEvent.click(save())
  await screen.findByText('Vista de la letra')
  expect(server.writes()[0].body?.sections.map((section) => [section.type, section.label])).toEqual([['verso', '1'], ['precoro', null]])
})

test('pasting waits for the section types before reading the headings', async () => {
  page({ sections: [], sectionTypes: 'pending' })
  fireEvent.click(await screen.findByRole('button', { name: 'Pegar canto completo' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Pegar canto completo' }))
  fireEvent.change(dialog.getByLabelText('Texto del canto'), { target: { value: 'Precoro:\ndos' } })
  expect(dialog.getByRole('status')).toHaveTextContent('Cargando los tipos de sección…')
  expect(dialog.getByRole('button', { name: 'Usar este texto' })).toBeDisabled()
  expect(dialog.queryByRole('list', { name: 'Secciones detectadas' })).not.toBeInTheDocument()
})

test('if the section types cannot load, pasting says the headings are not read and uses verses', async () => {
  page({ sections: [], sectionTypes: 'error' })
  fireEvent.click(await screen.findByRole('button', { name: 'Pegar canto completo' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Pegar canto completo' }))
  fireEvent.change(dialog.getByLabelText('Texto del canto'), { target: { value: 'uno\n\ndos' } })
  expect(await dialog.findByText(/No se pudieron cargar los tipos de sección/)).toBeInTheDocument()
  expect(dialog.getByRole('button', { name: 'Usar este texto' })).toBeEnabled()
})

test('adds a section at the end and writes into it', async () => {
  const server = page()
  await ready()
  fireEvent.click(screen.getByRole('button', { name: 'Agregar sección' }))
  expect(cards()).toHaveLength(4)
  const added = within(cards()[3])
  expect(added.getByLabelText('Tipo')).toHaveValue('verso')
  fireEvent.change(added.getByLabelText('Texto'), { target: { value: 'Sección agregada' } })
  fireEvent.click(save())
  await screen.findByText('Vista de la letra')
  expect(server.writes()[0].body?.sections[3]).toEqual({ type: 'verso', label: null, text: 'Sección agregada', chordPro: null, repeat: 1 })
})

test('removes a section and brings it back with Deshacer', async () => {
  const server = page()
  await ready()
  open('Verso 1')
  fireEvent.click(screen.getByRole('button', { name: 'Quitar Verso 1' }))
  expect(cards()).toHaveLength(2)
  fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }))
  expect(cards()).toHaveLength(3)
  expect(within(cards()[1]).getByLabelText('Tipo')).toHaveValue('verso')
  expect(save()).toBeDisabled()
  expect(server.writes()).toHaveLength(0)
})

test('refuses to save a section without text and points at it', async () => {
  const server = page()
  await ready()
  fireEvent.click(screen.getByRole('button', { name: 'Agregar sección' }))
  fireEvent.click(save())
  expect(await screen.findByText('Escribe el texto de la sección o quítala.')).toBeInTheDocument()
  expect(within(cards()[3]).getByLabelText('Texto')).toHaveAttribute('aria-invalid', 'true')
  expect(server.writes()).toHaveLength(0)
  typeIn('Texto', 'Ya hay texto', 3)
  expect(screen.queryByText('Escribe el texto de la sección o quítala.')).not.toBeInTheDocument()
})

test('replaces tabs and other control characters the server would refuse', async () => {
  const server = page()
  await ready()
  typeIn('Texto', 'Con\tuna tabulación\u0001', 0)
  fireEvent.click(save())
  await screen.findByText('Vista de la letra')
  expect(server.writes()[0].body?.sections[0].text).toBe('Con una tabulación ')
})

test('the publicable switch is found before the sections, not after them', async () => {
  page({ published: true })
  await ready()
  const switchControl = screen.getByRole('switch', { name: 'Publicable' })
  const firstSection = cards()[0]
  expect(switchControl.compareDocumentPosition(firstSection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('a letter without sections cannot be marked publicable and is saved unpublished', async () => {
  const server = page({ published: true })
  await ready()
  for (const name of ['Coro', 'Verso 1', 'Intro']) {
    open(name)
    fireEvent.click(screen.getByRole('button', { name: `Quitar ${name}` }))
  }
  expect(screen.getByRole('switch', { name: 'Publicable' })).toBeDisabled()
  expect(screen.getByRole('switch', { name: 'Publicable' })).toHaveAttribute('aria-checked', 'false')
  fireEvent.click(save())
  await screen.findByText('Vista de la letra')
  expect(server.writes()[0].body).toEqual({ version: 3, published: false, sections: [], order: [] })
})

test('marking an unpublished letter as publicable saves without asking again', async () => {
  const server = page({ published: false })
  await ready()
  fireEvent.click(screen.getByRole('switch', { name: 'Publicable' }))
  fireEvent.click(save())
  await screen.findByText('Vista de la letra')
  expect(server.writes()[0].body?.published).toBe(true)
})

test('asks for explicit confirmation before saving a letter that is published and stays published', async () => {
  const server = page({ published: true })
  await ready()
  expect(screen.getByText('Esta letra ya está publicada')).toBeInTheDocument()
  typeIn('Texto', 'Cambio sobre una letra publicada', 0)
  fireEvent.click(save())
  const dialog = await screen.findByRole('dialog', { name: '¿Guardar una letra publicada?' })
  expect(dialog).toHaveTextContent('se verá de inmediato en todos los enlaces compartidos')
  expect(server.writes()).toHaveLength(0)

  fireEvent.click(within(dialog).getByRole('button', { name: 'Seguir editando' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(server.writes()).toHaveLength(0)
  expect(screen.getAllByLabelText('Texto')[0]).toHaveValue('Cambio sobre una letra publicada')

  fireEvent.click(save())
  fireEvent.click(await screen.findByRole('button', { name: 'Guardar y mantener publicada' }))
  await screen.findByText('Vista de la letra')
  expect(server.writes()).toHaveLength(1)
  expect(server.writes()[0].body?.published).toBe(true)
})

test('unpublishing while editing a published letter needs no confirmation', async () => {
  const server = page({ published: true })
  await ready()
  typeIn('Texto', 'Cambio para retocar antes de publicar', 0)
  fireEvent.click(screen.getByRole('switch', { name: 'Publicable' }))
  fireEvent.click(save())
  await screen.findByText('Vista de la letra')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(server.writes()[0].body?.published).toBe(false)
})

test('a conflict keeps the person\'s edits, says so, and reloads the newer letter only when asked', async () => {
  const server = page({ writeStatus: 409 })
  await ready()
  typeIn('Texto', 'Mi cambio sin guardar', 0)
  fireEvent.click(save())
  const alert = await screen.findByText('La letra cambió mientras la editabas')
  expect(alert.closest('[role="alert"]')).toHaveTextContent('no se guardó')
  expect(screen.getAllByLabelText('Texto')[0]).toHaveValue('Mi cambio sin guardar')
  expect(screen.queryByText('Vista de la letra')).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Recargar la letra' }))
  await waitFor(() => expect(screen.getAllByLabelText('Texto')[0]).toHaveValue('Texto que guardó otra persona'))
  expect(cards()).toHaveLength(1)
  expect(screen.queryByText('La letra cambió mientras la editabas')).not.toBeInTheDocument()

  typeIn('Texto', 'Mi cambio sobre la versión nueva', 0)
  fireEvent.click(save())
  await screen.findByText('Vista de la letra')
  expect(server.writes().at(-1)?.body?.version).toBe(server.state.version - 1)
})

test('explains other failures without losing what was written', async () => {
  page({ writeStatus: 403 })
  await ready()
  typeIn('Texto', 'Texto inventado', 0)
  fireEvent.click(save())
  expect(await screen.findByText('No tienes permiso para editar letras.')).toBeInTheDocument()
  cleanup()
  page({ writeStatus: 500 })
  await ready()
  typeIn('Texto', 'Texto inventado', 0)
  fireEvent.click(save())
  expect(await screen.findByText('No se pudo guardar la letra. Inténtalo de nuevo.')).toBeInTheDocument()
  expect(screen.getAllByLabelText('Texto')[0]).toHaveValue('Texto inventado')
})

test('hides the form from someone who cannot edit the library', async () => {
  page({ canEdit: false })
  expect(await screen.findByText('Solo quien edita la biblioteca puede editar letras')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Texto')).not.toBeInTheDocument()
})

test('shows the reasons a letter cannot load', async () => {
  page({ readStatus: 404 })
  expect(await screen.findByText('No encontramos esta canción')).toBeInTheDocument()
})

test('closing the tab with unsaved edits is held back, and not without them', async () => {
  page()
  await ready()
  const unload = () => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented }
  expect(unload()).toBe(false)
  typeIn('Texto', 'Cambio sin guardar', 0)
  expect(unload()).toBe(true)
})

test('going back leaves at once when nothing changed and asks first when there are unsaved edits', async () => {
  page()
  await ready()
  typeIn('Texto', 'Cambio sin guardar', 0)
  fireEvent.click(screen.getByRole('button', { name: 'Volver' }))
  const dialog = await screen.findByRole('dialog', { name: '¿Salir sin guardar?' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Seguir editando' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getAllByLabelText('Texto')[0]).toHaveValue('Cambio sin guardar')
  fireEvent.click(screen.getByRole('button', { name: 'Volver' }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Salir sin guardar' }))
  expect(await screen.findByText('Vista de la letra')).toBeInTheDocument()
  cleanup()
  page()
  await ready()
  fireEvent.click(screen.getByRole('button', { name: 'Volver' }))
  expect(await screen.findByText('Vista de la letra')).toBeInTheDocument()
})

test('an empty letter starts with no cards and offers to add the first section', async () => {
  page({ sections: [], published: false })
  await screen.findByRole('button', { name: 'Agregar sección' })
  expect(cards()).toHaveLength(0)
  expect(screen.getByRole('switch', { name: 'Publicable' })).toBeDisabled()
})

test('an empty letter becomes publishable with its first section, and can be turned off before saving', async () => {
  const server = page({ sections: [], published: false })
  await screen.findByRole('button', { name: 'Agregar sección' })
  fireEvent.click(screen.getByRole('button', { name: 'Agregar sección' }))
  typeIn('Texto', 'Primera línea inventada')
  expect(screen.getByRole('switch', { name: 'Publicable' })).toHaveAttribute('aria-checked', 'true')
  fireEvent.click(save())
  await screen.findByText('Vista de la letra')
  expect(server.writes()[0].body?.published).toBe(true)
})

const chordedPlain = 'G               D\nLínea inventada de la introducción'

test('shows a chorded letter as plain text with the chords above, and nothing to save', async () => {
  page({ sections: chorded, key: 'G' })
  await ready()
  expect((screen.getAllByLabelText('Texto')[0] as HTMLTextAreaElement).value).toBe(chordedPlain)
  expect(save()).toBeDisabled()
})

test('editing the text sends the chords inside it; untouched sections travel exactly as they were stored', async () => {
  const server = page({ sections: chorded, key: 'G' })
  await ready()
  typeIn('Texto', 'A    D\nLínea corregida', 0)
  fireEvent.click(save())
  await screen.findByText('Vista de la letra')
  const body = server.writes()[0].body!
  expect(body).not.toHaveProperty('key')
  expect(body.sections[0]).toEqual({ type: 'intro', label: null, chordPro: '[A]Línea[D] corregida', repeat: 1 })
  expect(body.sections[1]).toEqual({ type: 'verso', label: '1', chordPro: chorded[1]!.chordPro, repeat: 1 })
  expect(body.sections[2]).toEqual({ type: 'coro', label: null, text: chorded[2]!.text, chordPro: null, repeat: 1 })
})

test('on its own screen the editor leaves the base key to «Editar canción»', async () => {
  page({ sections: chorded, key: 'G' })
  await ready()
  expect(screen.queryByRole('group', { name: 'Tonalidad base de la canción' })).not.toBeInTheDocument()
})

test('pasting a whole song shows the sections found, asks before replacing and can be undone', async () => {
  const server = page()
  await ready()
  fireEvent.click(screen.getByRole('button', { name: 'Pegar canto completo' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Pegar canto completo' }))
  fireEvent.change(dialog.getByLabelText('Texto del canto'), { target: { value: 'Estrofa.\nE    B\nuno dos\n\nCoro. (x2)\ntres' } })
  expect(await dialog.findByText('Verso · Coro ×2')).toBeInTheDocument()
  fireEvent.click(dialog.getByRole('button', { name: 'Usar este texto' }))
  expect(dialog.getByRole('alert')).toHaveTextContent('reemplaza las 3 secciones')
  fireEvent.click(dialog.getByRole('button', { name: 'Sí, reemplazar' }))
  expect(cards()).toHaveLength(2)
  fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }))
  expect(cards()).toHaveLength(3)
  fireEvent.click(screen.getByRole('button', { name: 'Pegar canto completo' }))
  const again = within(await screen.findByRole('dialog', { name: 'Pegar canto completo' }))
  fireEvent.change(again.getByLabelText('Texto del canto'), { target: { value: 'Estrofa.\nE    B\nuno dos\n\nCoro. (x2)\ntres' } })
  fireEvent.click(again.getByRole('button', { name: 'Usar este texto' }))
  fireEvent.click(again.getByRole('button', { name: 'Sí, reemplazar' }))
  fireEvent.click(save())
  await screen.findByText('Vista de la letra')
  expect(server.writes()[0].body?.sections).toEqual([
    { type: 'verso', label: null, chordPro: '[E]uno d[B]os', repeat: 1 },
    { type: 'coro', label: null, text: 'tres', chordPro: null, repeat: 1 },
  ])
  expect(server.writes()[0].body?.order).toEqual([{ section: 0, times: 1 }, { section: 1, times: 2 }])
})

test('an uncommon chord can be accepted for the library, and then its line counts as chords', async () => {
  const server = page()
  await ready()
  typeIn('Texto', 'Gsus2add11\nuno', 0)
  fireEvent.click(await screen.findByRole('button', { name: 'Aceptar «Gsus2add11» como acorde' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: /como acorde/ })).not.toBeInTheDocument())
  expect(server.calls.find((call) => call.method === 'POST')).toMatchObject({ url: '/api/chord-suffixes', body: { suffix: 'sus2add11' } })
  fireEvent.click(save())
  await screen.findByText('Vista de la letra')
  expect(server.writes()[0].body?.sections[0]).toMatchObject({ chordPro: '[Gsus2add11]uno' })
})

test('the text box grows with the lyrics, from 3 to 10 lines, and then scrolls', async () => {
  page()
  await ready()
  const text = () => within(cards()[0]).getByLabelText('Texto')
  expect(text()).toHaveAttribute('rows', '3')
  const lines = (count: number) => Array.from({ length: count }, (_, at) => `Línea inventada ${at + 1}`).join('\n')
  fireEvent.change(text(), { target: { value: lines(8) } })
  expect(text()).toHaveAttribute('rows', '9')
  fireEvent.change(text(), { target: { value: lines(20) } })
  expect(text()).toHaveAttribute('rows', '10')
})

test('sections are folded under their own name, one open at a time', async () => {
  page({ sections: chorded, key: 'G' })
  await ready()
  expect(screen.queryByText(/Sección \d de/)).not.toBeInTheDocument()
  expect(cards().map((card) => card.getAttribute('aria-label'))).toEqual(['Intro', 'Verso 1', 'Coro'])
  expect(screen.getAllByRole('button', { name: /^(Intro|Verso 1|Coro)/, expanded: true })).toHaveLength(1)
  open('Verso 1')
  expect(screen.getAllByRole('button', { name: /^(Intro|Verso 1|Coro)/, expanded: true })).toHaveLength(1)
  expect(screen.queryByRole('region', { name: /^Vista previa de / })).not.toBeInTheDocument()
})

test('the cards follow the order of the song when it changes', async () => {
  page()
  await ready()
  fireEvent.keyDown(screen.getByRole('button', { name: /^Mover entrada 3\./ }), { key: 'ArrowUp' })
  await waitFor(() => expect(cards().map((card) => card.getAttribute('aria-label'))).toEqual(['Intro', 'Coro', 'Verso 1']))
})

test('the whole song is previewed next to its order, with the chords over the words, before saving', async () => {
  page({ sections: chorded, key: 'G' })
  await ready()
  expect(screen.queryByRole('button', { name: 'Vista previa del canto' })).not.toBeInTheDocument()
  typeIn('Texto', 'G       D\nLetra inventada', 1)
  const preview = within(screen.getByRole('region', { name: 'Así se verá el canto' }))
  expect(preview.getAllByRole('listitem').map((item) => item.getAttribute('data-part'))).toEqual(['Intro', 'Verso 1', 'Coro'])
  // Cada acorde queda sobre el tramo de letra donde cae.
  const verse = within(preview.getAllByRole('listitem')[1])
  expect(verse.getByText('D').parentElement?.textContent).toBe('Dventada')
  expect(verse.getByText('G')).toBeInTheDocument()
})

test('how to write chords is explained once; afterwards only the character count stays', async () => {
  page()
  await ready()
  const hint = 'Los acordes van en la línea de arriba de la letra.'
  expect(screen.getByText(hint)).toBeInTheDocument()
  expect(within(cards()[0]).getByLabelText('Texto')).toHaveAccessibleDescription(`${sample[0].text.length}/4000`)
  fireEvent.click(screen.getByRole('button', { name: 'Entendido' }))
  expect(screen.queryByText(hint)).not.toBeInTheDocument()
  // Se recuerda en el dispositivo: al volver a entrar ya no aparece.
  cleanup()
  page()
  await ready()
  expect(screen.queryByText(hint)).not.toBeInTheDocument()
})

test('offers tabs for narrow screens: Letra (sections and order in one list) by default, and Vista previa', async () => {
  page()
  await ready()
  const tabs = within(screen.getByRole('group', { name: 'Partes del editor' }))
  expect(tabs.getAllByRole('button').map((tab) => tab.textContent)).toEqual(['Letra', 'Vista previa'])
  expect(tabs.getByRole('button', { name: 'Letra' })).toHaveAttribute('aria-pressed', 'true')
  expect(tabs.getByRole('button', { name: 'Vista previa' })).toHaveAttribute('aria-pressed', 'false')
  fireEvent.click(tabs.getByRole('button', { name: 'Vista previa' }))
  expect(tabs.getByRole('button', { name: 'Vista previa' })).toHaveAttribute('aria-pressed', 'true')
  expect(within(screen.getByRole('region', { name: 'Así se verá el canto' })).getByText(/Primera línea de una estrofa ficticia/)).toBeInTheDocument()
})

test('an empty section sends you back to Letra when you save from another tab', async () => {
  page({ sections: [{ ...sample[1], text: 'Algo' }] })
  await ready()
  typeIn('Texto', ' ', 0)
  fireEvent.click(within(screen.getByRole('group', { name: 'Partes del editor' })).getByRole('button', { name: 'Vista previa' }))
  fireEvent.click(save())
  expect(within(screen.getByRole('group', { name: 'Partes del editor' })).getByRole('button', { name: 'Letra' })).toHaveAttribute('aria-pressed', 'true')
})
