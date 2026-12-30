import '@testing-library/jest-dom/vitest'
import { onlineManager } from '@tanstack/react-query'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { LyricsPage } from './LyricsPage'
import { chorded, mountAt, stubLyrics } from './lyrics-test-utils'
import type { Section } from './lyrics-model'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))

// La red vuelve después de cada prueba: TanStack Query recuerda el último evento `offline`.
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); onlineManager.setOnline(true) })

const page = (state?: unknown) => (localStorage.setItem('plan-lyrics.lyrics-tools', 'open'), mountAt(
  <Routes>
    <Route path="/canciones/:songId/letra" element={<LyricsPage />} />
    <Route path="/canciones/:songId/letra/editar" element={<p>Pantalla de edición</p>} />
    <Route path="/canciones/:songId/editar" element={<p>Pantalla de edición</p>} />
  </Routes>, state === undefined ? '/canciones/c1/letra' : { pathname: '/canciones/c1/letra', state }))

/** La misma letra con los acordes ya movidos, como los devolvería el servidor. */
const moved = (key: string, semitones: number, chords: [string, string, string]): { key: string; semitones: number; sections: Section[] } => ({
  key, semitones,
  sections: [
    { ...chorded[0], chordPro: `[${chords[0]}]Línea inventada [${chords[1]}]de la introducción` },
    { ...chorded[1], chordPro: `[${chords[0]}]Primera línea [${chords[2]}]de una estrofa ficticia\nSegunda línea de la misma estrofa` },
    chorded[2],
  ],
})
const toA = moved('A', 2, ['A', 'E', 'F#m'])

const chordOf = (name: string) => screen.getAllByText(name)[0]
/** Nada se pide al servidor para mover los acordes: se calcula en el teléfono. */
const asksToTranspose = (server: { calls: Array<{ url: string }> }) => server.calls.some(({ url }) => /[?&](toKey|semitones)=/.test(url))

test('puts each chord over the syllable where it falls, in the saved key by default', async () => {
  stubLyrics({ sections: chorded, key: 'G' })
  page()
  const sections = await screen.findAllByRole('listitem')
  const first = within(sections[1]).getAllByText('G')[0].parentElement!
  expect(first).toHaveTextContent('GPrimera línea')
  expect(within(sections[1]).getByText('Em').parentElement).toHaveTextContent('Emde una estrofa ficticia')
  // Una línea sin acordes sigue siendo texto, y una sección sin acordes también.
  expect(sections[1]).toHaveTextContent('Segunda línea de la misma estrofa')
  expect(sections[2]).toHaveTextContent('Texto inventado del coro')
  expect(screen.getByRole('group', { name: 'Tonalidad' })).toHaveTextContent('Base G')
  expect(screen.getByRole('group', { name: 'Tonalidad' })).toHaveTextContent('Ahora G')
})

// jsdom no mide: en estas dos se comprueban las clases que alinean las columnas y dan alto a sus renglones.
test('columns line up by their top, so no empty row is needed under a chord that has no words', async () => {
  stubLyrics({ sections: [{ ...chorded[0], text: 'Línea inventada', chordPro: 'Línea [G]inventada[Bm]' }], key: 'G' })
  page()
  const chord = await screen.findByText('Bm')
  const words = chord.nextElementSibling
  expect(words).toBeEmptyDOMElement()
  expect(words).not.toHaveClass('min-h-[1.5em]')
  expect(chord.parentElement).toHaveClass('align-top')
  // El hueco de la columna sin acorde mide lo mismo que un acorde; si no, sus palabras quedan más abajo.
  const gap = chord.parentElement!.parentElement!.firstElementChild!.firstElementChild
  expect(gap).toHaveAttribute('aria-hidden', 'true')
  expect(gap).toHaveClass('min-h-[1.5em]', 'text-chord', 'leading-normal', 'font-lyrics')
})

test('a line of only chords leaves no empty row under them, and keeps the spaces between them', async () => {
  stubLyrics({ sections: [{ ...chorded[0], text: '    ', chordPro: '[G]    [Bm]' }], key: 'G' })
  page()
  const last = (await screen.findByText('Bm')).nextElementSibling
  const first = last!.parentElement!.previousElementSibling!.lastElementChild
  expect(first!.textContent).toBe('    ')
  for (const words of [first, last]) expect(words).toHaveClass('h-0')
})

test('from a service, shows the chords in the service key when it has the same mode as the base', async () => {
  const server = stubLyrics({ sections: chorded, key: 'G', transposed: { 'toKey=A': toA } })
  page({ title: 'Canción de ejemplo', back: '/servicios/s1/setlist', key: 'A' })
  expect(await screen.findAllByText('F#m')).not.toHaveLength(0)
  expect(chordOf('A')).toBeInTheDocument()
  expect(screen.queryByText('Em')).not.toBeInTheDocument()
  expect(screen.getByRole('group', { name: 'Tonalidad' })).toHaveTextContent('Base G')
  expect(screen.getByRole('group', { name: 'Tonalidad' })).toHaveTextContent('Ahora A')
  expect(asksToTranspose(server)).toBe(false)
  expect(server.writes()).toEqual([])
})

test('the sharp of a service key travels encoded', async () => {
  const server = stubLyrics({ sections: chorded, key: 'F#m', transposed: { 'toKey=C%23m': moved('C#m', 4, ['C#m', 'G#m', 'A']) } })
  page({ key: 'C#m' })
  expect(await screen.findAllByText('C#m')).not.toHaveLength(0)
  expect(asksToTranspose(server)).toBe(false)
})

test('a service key of another mode, or none, shows the base key and says so', async () => {
  const server = stubLyrics({ sections: chorded, key: 'G' })
  page({ key: 'Am' })
  expect(await screen.findAllByText('Em')).not.toHaveLength(0)
  expect(screen.getByRole('group', { name: 'Tonalidad' })).toHaveTextContent('Ahora G')
  expect(screen.getByText(/no es del mismo modo/)).toBeInTheDocument()
  expect(server.calls.map((call) => call.url).filter((url) => url.startsWith('/api/songs'))).toEqual(['/api/songs/c1/lyrics'])
  cleanup()
  stubLyrics({ sections: chorded, key: 'G' })
  page()
  await screen.findAllByText('Em')
  expect(screen.queryByText(/no es del mismo modo/)).not.toBeInTheDocument()
})

test('back at the base key the shift is 0 even when the service key is another', async () => {
  stubLyrics({ sections: chorded, key: 'G', transposed: { 'semitones=0': moved('G', 0, ['G', 'D', 'Em']) } })
  page({ key: 'A' })
  await screen.findAllByText('F#m')
  fireEvent.click(screen.getByRole('button', { name: 'Medio tono abajo' }))
  fireEvent.click(screen.getByRole('button', { name: 'Medio tono abajo' }))
  expect(screen.getByRole('group', { name: 'Tonalidad' })).toHaveTextContent('Ahora G')
  expect(screen.getByLabelText('Transposición manual')).toHaveClass('sr-only')
})

test('transposes by hand, on screen only, from the key being shown', async () => {
  const server = stubLyrics({ sections: chorded, key: 'G', transposed: { 'semitones=1': moved('Ab', 1, ['Ab', 'Eb', 'Cm']), 'semitones=3': moved('Bb', 3, ['Bb', 'F', 'Dm']), 'toKey=A': toA } })
  page({ key: 'A' })
  await screen.findAllByText('F#m')
  fireEvent.click(screen.getByRole('button', { name: 'Medio tono arriba' }))
  // A son 2 medios tonos sobre G; uno más son 3 desde la base.
  expect(await screen.findAllByText('Gm')).not.toHaveLength(0)
  expect(screen.getByRole('group', { name: 'Tonalidad' })).toHaveTextContent('Ahora Bb')
  // Junto a «Base» va la distancia al tono base, no lo movido desde el tono del servicio.
  expect(screen.getByLabelText('Transposición manual')).toHaveTextContent('+3')
  expect(asksToTranspose(server)).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Volver al tono del servicio' }))
  expect(await screen.findAllByText('F#m')).not.toHaveLength(0)
  expect(screen.getByLabelText('Transposición manual')).toHaveTextContent('+2')
  expect(server.writes()).toEqual([])
})

test('each tap moves a semitone, so two taps are a whole tone and there is no step to choose', async () => {
  const server = stubLyrics({ sections: chorded, key: 'G', transposed: { 'semitones=2': toA } })
  page()
  await screen.findAllByText('Em')
  expect(screen.queryByRole('group', { name: 'Paso' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Volver al tono base' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Medio tono arriba' }))
  fireEvent.click(screen.getByRole('button', { name: 'Medio tono arriba' }))
  expect(await screen.findAllByText('F#m')).not.toHaveLength(0)
  expect(screen.getByLabelText('Transposición manual')).toHaveTextContent('+2')
  expect(screen.getByRole('button', { name: 'Volver al tono base' })).toBeInTheDocument()
  expect(asksToTranspose(server)).toBe(false)
})

test('transposes by hand a lyrics without a saved key, from the saved chords', async () => {
  const server = stubLyrics({ sections: chorded, key: null, transposed: { 'semitones=-1': moved('', -1, ['F#', 'C#', 'Em']) } })
  page({ key: 'A' })
  await screen.findAllByText('Em')
  expect(screen.getByRole('group', { name: 'Tonalidad' })).toHaveTextContent('Base sin definir')
  fireEvent.click(screen.getByRole('button', { name: 'Medio tono abajo' }))
  expect(await screen.findAllByText('F#')).not.toHaveLength(0)
  expect(asksToTranspose(server)).toBe(false)
})

test('a lyrics without chords shows no tonality controls', async () => {
  stubLyrics()
  page({ key: 'A' })
  await screen.findAllByRole('listitem')
  expect(screen.queryByRole('group', { name: 'Tonalidad' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Medio tono arriba' })).not.toBeInTheDocument()
})

test('offers editing only to whoever can edit the library, and keeps the way back', async () => {
  stubLyrics({ sections: chorded, key: 'G', canEdit: true })
  page({ title: 'Canción de ejemplo', back: '/servicios/s1/setlist', key: 'G' })
  fireEvent.click(await screen.findByRole('button', { name: 'Editar canción' }))
  expect(await screen.findByText('Pantalla de edición')).toBeInTheDocument()
  cleanup()
  stubLyrics({ sections: chorded, key: 'G', canEdit: false })
  page()
  await screen.findAllByRole('listitem')
  expect(screen.queryByRole('button', { name: 'Editar canción' })).not.toBeInTheDocument()
})

test('an intro made only of chords shows them with their bars', async () => {
  stubLyrics({ sections: [{ type: 'intro', typeName: 'Intro', label: null, text: '| - | - |', chordPro: '|[E] - |[Bm7] - |', repeat: 1 }] })
  page()
  expect(await screen.findByText('Bm7')).toBeInTheDocument()
  expect(screen.getByText('E')).toBeInTheDocument()
})

test('without network, the chords still move by hand', async () => {
  stubLyrics({ sections: chorded, key: 'G' })
  page()
  await screen.findAllByRole('listitem')
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  fireEvent(window, new Event('offline'))
  fireEvent.click(screen.getByRole('button', { name: 'Medio tono arriba' }))
  expect(await screen.findAllByText('Fm')).not.toHaveLength(0)
  expect(screen.getByRole('group', { name: 'Tonalidad' })).toHaveTextContent('Ahora Ab')
  expect(screen.queryByText(/Sin conexión/)).not.toBeInTheDocument()
})

test('opened from the library, the chords come in your key and the screen says so', async () => {
  const server = stubLyrics({ sections: chorded, key: 'G', preferences: [{ songId: 'c1', key: 'A', note: 'capo 1' }] })
  page()
  expect(await screen.findByText('Tu tono A')).toBeInTheDocument()
  // El tono base ya está en el encabezado: no se repite en «Tono y vista».
  expect(screen.queryByText(/Tono base G/)).not.toBeInTheDocument()
  expect(screen.getByText('Nota: capo 1')).toBeInTheDocument()
  expect(screen.getByRole('group', { name: 'Tonalidad' })).toHaveTextContent('Ahora A')
  expect(screen.queryByText('Em')).not.toBeInTheDocument()
  expect(asksToTranspose(server)).toBe(false)
})

/** Un servidor de letra al que además se le puede guardar el tono de un canto del servicio s1. */
function withServiceSave(preferences?: Array<{ songId: string; key: string | null; note: string | null }>) {
  const server = stubLyrics({ sections: chorded, key: 'G', preferences })
  const inner = globalThis.fetch
  const saved: unknown[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/services/s1/setlist/entries/e1' && init?.method === 'PATCH') {
      saved.push(JSON.parse(String(init.body)))
      return new Response(JSON.stringify({ service: { id: 's1' }, entries: [], version: 1, canEdit: true }), { status: 200 })
    }
    return inner(url, init)
  }))
  return { server, saved }
}
const fromService = (canEditService: boolean) => ({ key: 'A', serviceId: 's1', entryId: 'e1', canEditService })

test('the screen says in which key it sounds and where the capo goes: the service decides how it sounds, your key only how you play it', async () => {
  stubLyrics({ sections: chorded, key: 'G', preferences: [{ songId: 'c1', key: 'E', note: null }] })
  page({ key: 'A' })
  expect(await screen.findByRole('button', { name: /Suena en A · Capo 5/ })).toBeInTheDocument()
  cleanup()
  stubLyrics({ sections: chorded, key: 'G', preferences: [{ songId: 'c1', key: 'E', note: null }] })
  page()
  expect(await screen.findByRole('button', { name: /Suena en G · Capo 3/ })).toBeInTheDocument()
  cleanup()
  stubLyrics({ sections: chorded, key: 'G' })
  page({ key: 'A' })
  expect(await screen.findByRole('button', { name: /Suena en A$/ })).toBeInTheDocument()
})

test('when your own key is the one it sounds in, moving the chords by hand can still be saved for the service', async () => {
  const { saved } = withServiceSave([{ songId: 'c1', key: 'A', note: null }])
  page(fromService(true))
  await screen.findByRole('button', { name: /Suena en A$/ })
  fireEvent.click(screen.getByRole('button', { name: 'Medio tono arriba' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Guardar este tono' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Solo este servicio' }))
  expect(await screen.findByText('Tono de este servicio guardado en Bb')).toBeInTheDocument()
  expect(saved).toEqual([{ key: 'Bb' }])
})

test('with your own key on, moving the chords by hand is only for you: it is not offered as the service or base key', async () => {
  stubLyrics({ sections: chorded, key: 'G', preferences: [{ songId: 'c1', key: 'E', note: null }] })
  page(fromService(true))
  await screen.findByRole('button', { name: /Suena en A/ })
  fireEvent.click(screen.getByRole('button', { name: 'Medio tono arriba' }))
  expect(screen.getByText('Solo en tu pantalla. No se puede guardar porque tocas en un tono distinto del que suena.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Guardar este tono' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Guardar como tono base' })).not.toBeInTheDocument()
})

test('from a service, a moved key is saved only for that service or as the base key, as chosen', async () => {
  const { server, saved } = withServiceSave()
  page(fromService(true))
  await screen.findAllByText('F#m')
  fireEvent.click(screen.getByRole('button', { name: 'Medio tono arriba' }))
  fireEvent.click(screen.getByRole('button', { name: 'Guardar este tono' }))
  expect(await screen.findByText('¿Dónde guardar Bb?')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Guardar en Bb' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Solo este servicio' }))
  expect(await screen.findByText('Tono de este servicio guardado en Bb')).toBeInTheDocument()
  expect(saved).toEqual([{ key: 'Bb' }])
  // La canción no cambia: ni la letra ni su tono base.
  expect(server.writes()).toEqual([])
  expect(server.state.key).toBe('G')
  expect(screen.getByRole('group', { name: 'Tonalidad' })).toHaveTextContent('Ahora Bb')
})

test('from a service, the same moved key can instead become the base key, for everyone', async () => {
  const { server, saved } = withServiceSave()
  page(fromService(true))
  await screen.findAllByText('F#m')
  fireEvent.click(screen.getByRole('button', { name: 'Medio tono arriba' }))
  fireEvent.click(screen.getByRole('button', { name: 'Guardar este tono' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Guardar en Bb' }))
  expect(await screen.findByText('Tono base guardado en Bb')).toBeInTheDocument()
  expect(server.state.key).toBe('Bb')
  expect(saved).toEqual([])
})

test('someone who edits the library but not the service is only offered the base key, with the usual label', async () => {
  withServiceSave()
  page(fromService(false))
  await screen.findAllByText('F#m')
  fireEvent.click(screen.getByRole('button', { name: 'Medio tono arriba' }))
  fireEvent.click(screen.getByRole('button', { name: 'Guardar como tono base' }))
  expect(await screen.findByText('¿Cambiar el tono base?')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Solo este servicio' })).not.toBeInTheDocument()
})

test('whoever edits can keep the moved key as the base key, chords included', async () => {
  const server = stubLyrics({ sections: chorded, key: 'G' })
  page()
  await screen.findAllByText('Em')
  expect(screen.queryByRole('button', { name: 'Guardar como tono base' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Medio tono arriba' }))
  fireEvent.click(screen.getByRole('button', { name: 'Medio tono arriba' }))
  fireEvent.click(screen.getByRole('button', { name: 'Guardar como tono base' }))
  expect(server.writes()).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'Guardar en A' }))
  expect(await screen.findByText('Tono base guardado en A')).toBeInTheDocument()
  expect(server.state.key).toBe('A')
  expect(server.state.sections[0]!.chordPro).toBe('[A]Línea inventada [E]de la introducción')
  expect(screen.getByRole('group', { name: 'Tonalidad' })).toHaveTextContent('Base A')
  expect(screen.getByRole('group', { name: 'Tonalidad' })).toHaveTextContent('Ahora A')
})

test('a member never gets to change the base key', async () => {
  stubLyrics({ sections: chorded, key: 'G', canEdit: false })
  page()
  await screen.findAllByText('Em')
  fireEvent.click(screen.getByRole('button', { name: 'Medio tono arriba' }))
  expect(screen.queryByRole('button', { name: 'Guardar como tono base' })).not.toBeInTheDocument()
})

test('opened from a notice, the lyrics switch to the church that sent it', async () => {
  localStorage.setItem('plan-lyrics.activeChurch', 'church-a')
  stubLyrics({ sections: chorded, key: 'G' })
  mountAt(<Routes><Route path="/canciones/:songId/letra" element={<LyricsPage />} /></Routes>, '/canciones/c1/letra?iglesia=church-b')
  await screen.findAllByText('Em')
  expect(localStorage.getItem('plan-lyrics.activeChurch')).toBe('church-b')
})
