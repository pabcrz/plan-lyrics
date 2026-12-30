import type { ReactNode } from 'react'
import { render } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { vi } from 'vitest'
import { Toaster } from '../ui'
import type { Lyrics, Section, SectionType } from './lyrics-model'

// Solo textos inventados: ninguna letra real entra al repositorio.
/** El catálogo inicial de la biblioteca, como lo deja la migración. */
export const sectionTypes: SectionType[] = [
  { id: 'intro', name: 'Intro', keywords: [], system: null, position: 0 },
  { id: 'verso', name: 'Verso', keywords: ['estrofa', 'estr', 'e', 'verse'], system: 'VERSE', position: 1 },
  { id: 'precoro', name: 'Precoro', keywords: ['pre-coro', 'pre coro', 'pre'], system: null, position: 2 },
  { id: 'coro', name: 'Coro', keywords: ['chorus', 'c'], system: 'CHORUS', position: 3 },
  { id: 'puente', name: 'Puente', keywords: ['bridge'], system: null, position: 4 },
  { id: 'instrumental', name: 'Instrumental', keywords: [], system: null, position: 5 },
  { id: 'outro', name: 'Outro', keywords: [], system: null, position: 6 },
  { id: 'final', name: 'Final', keywords: ['cierre'], system: null, position: 7 },
]
const typeName = (id: string) => sectionTypes.find((type) => type.id === id)?.name ?? id

export const sample: Section[] = [
  { type: 'intro', typeName: 'Intro', label: null, text: 'Línea inventada de la introducción', repeat: 1 },
  { type: 'verso', typeName: 'Verso', label: '1', text: 'Primera línea de una estrofa ficticia\nSegunda línea de la misma estrofa', repeat: 1 },
  { type: 'coro', typeName: 'Coro', label: null, text: 'Texto inventado del coro', repeat: 2 },
]

// Con acordes: las marcas van en línea, ChordPro. Todo inventado.
export const chorded: Section[] = [
  { type: 'intro', typeName: 'Intro', label: null, text: 'Línea inventada de la introducción', chordPro: '[G]Línea inventada [D]de la introducción', repeat: 1 },
  { type: 'verso', typeName: 'Verso', label: '1', text: 'Primera línea de una estrofa ficticia\nSegunda línea de la misma estrofa', chordPro: '[G]Primera línea [Em]de una estrofa ficticia\nSegunda línea de la misma estrofa', repeat: 1 },
  { type: 'coro', typeName: 'Coro', label: null, text: 'Texto inventado del coro', chordPro: null, repeat: 2 },
]

type Moved = { key: string; semitones: number; sections: Section[] }

export type LyricsOptions = {
  /** Tu tono y tu nota por canto, como los guarda la cuenta. */
  preferences?: Array<{ songId: string; key: string | null; note: string | null }>

  canEdit?: boolean
  /** Lo que la API dice de un canto de General a quien edita en su iglesia: se copiará al guardar o ya tiene versión. O de uno que solo tiene la iglesia. */
  versionOf?: Pick<Lyrics, 'makesCopy' | 'replacedBy' | 'ofChurch' | 'toGeneral' | 'propose'>
  /** El guardado crea la versión de la iglesia y contesta con su id. */
  movesTo?: string
  /** Tonalidad guardada de la letra. */
  key?: string | null
  /** Respuestas a las lecturas transpuestas, por su consulta (`toKey=A`, `semitones=3`); otra consulta es un 400 como en la API. */
  transposed?: Record<string, Moved>
  /** Respuesta con la que falla el guardado, con su cuerpo (por ejemplo, `chords_would_be_lost`). */
  writeFailure?: { status: number; body: unknown }
  published?: boolean
  sections?: Section[]
  order?: Array<{ section: number; times: number }>
  /** Nombres de los roles musicales de quien mira, en la iglesia activa. */
  myRoles?: string[]
  version?: number
  /** Estado HTTP con el que falla la lectura. */
  readStatus?: number
  /** Estado HTTP con el que falla el guardado (409 simula a otra persona que guardó antes). */
  writeStatus?: number
  /** El catálogo de tipos tarda (`pending`, nunca llega) o falla (`error`). */
  sectionTypes?: 'pending' | 'error'
  /** Datos de la canción que la lectura trae junto con la letra. */
  song?: { title: string; author: string; bpm: number | null; links?: string[]; pending?: boolean }
}

/** Servidor ficticio de una letra, con las mismas reglas que la API: versión, permiso de escritura y 409 si la versión no coincide. */
export function stubLyrics(options: LyricsOptions = {}) {
  const state = { version: options.version ?? 3, published: options.published ?? false, key: options.key ?? null, sections: structuredClone(options.sections ?? sample) }
  type Write = { version: number; published?: boolean; key?: string | null; sections: Section[]; order?: Array<{ section: number; times: number }> }
  const suffixes: string[] = []
  const calls: Array<{ method: string; url: string; body?: Write }> = []
  const snapshot = (): Lyrics => ({ ...options.song, version: state.version, published: state.published, key: state.key, canEdit: options.canEdit ?? true, sections: structuredClone(state.sections), ...(options.order ? { order: options.order } : {}) })
  const read = (route: string) => ({ ...snapshot(), ...(route === `/api/songs/${options.movesTo}/lyrics` ? {} : options.versionOf) })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body = init?.body ? (JSON.parse(String(init.body)) as Write) : undefined
    calls.push({ method, url, body })
    const reply = (status: number, payload: unknown) => new Response(JSON.stringify(payload), { status })
    const [route, query = ''] = url.split('?')
    if (route === '/api/people' && options.myRoles) return reply(200, [{ id: 'yo', isYou: true, roleIds: options.myRoles }])
    if (route === '/api/roles' && options.myRoles) return reply(200, options.myRoles.map((name) => ({ id: name, name })))
    if (route === '/api/me/song-preferences') return reply(200, (options.preferences ?? []).map((row) => ({ ...row, updatedAt: '2026-12-01T10:00:00Z' })))
    if (route === '/api/section-types') return options.sectionTypes === 'pending' ? new Promise<Response>(() => undefined) : options.sectionTypes === 'error' ? reply(500, {}) : reply(200, sectionTypes)
    if (route === '/api/chord-suffixes') {
      if (body) suffixes.push((body as unknown as { suffix: string }).suffix)
      return reply(200, body ?? { suffixes })
    }
    if (route.endsWith('/duplicate')) {
      const { title } = body as unknown as { title: string }
      return title === 'Repetido' ? reply(409, { error: 'Song exists' }) : reply(201, { id: 'copia', title })
    }
    if (!/^\/api\/songs\/[^/]+\/lyrics$/.test(route)) return reply(404, { error: 'Not found' })
    if (method === 'GET') {
      if (options.readStatus) return reply(options.readStatus, { error: 'x' })
      if (!query) return reply(200, read(route!))
      const moved = options.transposed?.[query]
      return moved ? reply(200, { ...snapshot(), ...moved }) : reply(400, { error: 'Invalid request' })
    }
    if (options.writeFailure) return reply(options.writeFailure.status, options.writeFailure.body)
    if (options.writeStatus === 409) {
      // Otra persona guardó mientras tanto.
      state.version += 1
      state.sections = [{ type: 'verso', typeName: 'Verso', label: null, text: 'Texto que guardó otra persona', repeat: 1 }]
      options.writeStatus = undefined
      return reply(409, { error: 'Lyrics changed', version: state.version })
    }
    if (options.writeStatus) return reply(options.writeStatus, { error: 'x' })
    if (body?.version !== state.version) return reply(409, { error: 'Lyrics changed', version: state.version })
    state.version += 1
    if (body.key !== undefined) state.key = body.key
    // Como la API: el texto sale de las marcas y una sección sin marcas queda sin `chordPro`.
    state.sections = body.sections.map((section) => {
      const chordPro = section.chordPro && /\[/.test(section.chordPro) ? section.chordPro : null
      return { ...section, typeName: typeName(section.type), chordPro, text: chordPro ? chordPro.replace(/\[[^\]]*\]/g, '') : section.text, label: section.label?.trim() || null }
    })
    if (body.published !== undefined) state.published = body.published
    return reply(200, { ...snapshot(), ...(options.movesTo ? { songId: options.movesTo } : {}) })
  }))
  return { calls, state, writes: () => calls.filter((call) => call.method === 'PUT') }
}

export type Entry = string | { pathname: string; state: unknown }

export function mountAt(ui: ReactNode, entry: Entry) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[entry]}>{ui}<Toaster /></MemoryRouter>
    </QueryClientProvider>,
  )
}
