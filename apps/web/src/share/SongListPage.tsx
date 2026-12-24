import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router'
import { apiUrl } from '../api-url'
import { ApiError } from '../calendar/api'
import { Notice, TextField, fold } from '../ui'
import { HymnRow } from './HymnRow'
import { HymnSong, type HymnEntry } from './HymnSong'
import { useHymnPage } from './hymn-page'
import type { PublicSection } from './share-api'
import { useDiscreet } from './SongbookPage'

type Song = { id: string; title: string; author?: string; key?: string; bpm?: number; hasLyrics?: boolean }
type List = { songs: Song[]; church?: string; copy: boolean }
const ask = (path: string, signal: AbortSignal) => fetch(apiUrl(path), { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal })
/** La lista general o, con dirección, la de una iglesia: de dónde se pide y dónde se guarda su copia. */
const sourceOf = (address?: string) => address === undefined
  ? { path: '/api/public/songs', copy: 'plan-lyrics.song-list', church: false, key: ['song-list'] }
  : { path: `/api/public/churches/${encodeURIComponent(address)}/songs`, copy: `plan-lyrics.song-list.${address}`, church: true, key: ['church-songs', address] }
type Source = ReturnType<typeof sourceOf>

/** Con conexión pide la lista y guarda una copia; sin ella, o si falla, usa la última copia guardada. */
async function loadSongs({ path, copy, church }: Source, signal: AbortSignal): Promise<List> {
  try {
    const response = await ask(path, signal)
    // La iglesia desactivó su enlace: tampoco queda copia en el dispositivo.
    if (church && response.status === 404) { try { localStorage.removeItem(copy) } catch { /* sin almacenamiento */ } }
    if (!response.ok) throw new ApiError(response.status)
    const body = (await response.json()) as Song[] | { church: string; songs: Song[] }
    const list = Array.isArray(body) ? { songs: body } : body
    try { localStorage.setItem(copy, JSON.stringify(body)) } catch { /* sin espacio: se lee en línea */ }
    return { ...list, copy: false }
  } catch (caught) {
    try {
      const saved = JSON.parse(localStorage.getItem(copy) ?? 'null') as Song[] | { church: string; songs: Song[] } | null
      if (saved) return { ...(Array.isArray(saved) ? { songs: saved } : saved), copy: true }
    } catch { /* copia ilegible */ }
    throw caught
  }
}

/** La letra publicada de un canto; el servidor responde 404 si no hay. */
async function loadLyrics({ path }: Source, id: string, signal: AbortSignal): Promise<PublicSection[]> {
  const response = await ask(`${path}/${encodeURIComponent(id)}/lyrics`, signal)
  if (!response.ok) throw new ApiError(response.status)
  return ((await response.json()) as { sections: PublicSection[] }).sections
}

/** Lista pública de cantos, la general (`/cantos`) o la de una iglesia (`/cantos/<dirección>`), como el índice de un himnario. Sin Clerk ni sesión. */
export function SongListPage() {
  const { address } = useParams()
  const source = sourceOf(address)
  const [query, setQuery] = useState('')
  const page = useHymnPage()
  const list = useQuery({ queryKey: source.key, queryFn: ({ signal }) => loadSongs(source, signal), retry: false })
  const off = source.church && list.error instanceof ApiError && list.error.status === 404
  const heading = !off && list.data?.church ? `Cantos de ${list.data.church}` : 'Cantos'
  useDiscreet(heading)
  // El número de cada canto es su lugar en la lista completa: buscar no lo cambia.
  const all = ((!off && list.data?.songs) || []).map((song, index) => ({ ...song, number: index + 1 }))
  const songs = all.filter((song) => !query.trim() || fold(`${song.title} ${song.author ?? ''}`).includes(fold(query)))
  const readable = all.filter((song) => song.hasLyrics)
  const at = readable.findIndex((song) => song.id === page.wanted)
  const opened = readable[at]
  // La letra de un canto se pide al abrirlo, una sola vez.
  const lyrics = useQuery({ queryKey: [...source.key, 'lyrics', opened?.id], queryFn: ({ signal }) => loadLyrics(source, opened!.id, signal), enabled: Boolean(opened), retry: false, staleTime: Infinity })

  if (opened) {
    const entry = (song: (typeof all)[number]): HymnEntry => ({
      id: song.id, number: song.number,
      song: { kind: 'SONG', title: song.title, author: song.author ?? '', key: song.key, bpm: song.bpm, lyrics: song.id === opened.id ? lyrics.data : undefined },
    })
    const previous = readable[at - 1]
    const next = readable[at + 1]
    return (
      <HymnSong entry={entry(opened)} previous={previous && entry(previous)} next={next && entry(next)} onGo={page.turnTo} onIndex={page.toIndex}
        pending={lyrics.isError
          ? <Notice tone="warn" icon="alert" role="alert" title="No se pudo cargar la letra">Revisa tu conexión e inténtalo de nuevo.</Notice>
          : <p role="status" className="m-0 text-center text-text-2">Cargando letra…</p>} />
    )
  }
  return (
    <main className="mx-auto min-h-dvh max-w-[480px] px-4 pt-6 pb-10 sm:max-w-[720px]">
      <header className="mb-4 grid gap-3">
        <h1 className="m-0 font-hymn text-[2rem] leading-tight font-bold">{heading}</h1>
        {!off && <TextField label="Buscar por título o autor" type="search" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} />}
      </header>
      {list.isPending && <p role="status" className="text-text-2">Cargando…</p>}
      {off && <Notice icon="lock" role="alert" title="Este enlace no está disponible">Pide a tu iglesia el enlace actual.</Notice>}
      {list.isError && !off && <Notice tone="warn" icon="alert" role="alert" title="No se pudo cargar la lista">Revisa tu conexión e inténtalo de nuevo.</Notice>}
      {!off && list.data?.copy && <div className="mb-4"><Notice icon="info" title="Copia guardada en este dispositivo">No se pudo consultar; esto es lo último que se guardó.</Notice></div>}
      {!off && list.data && songs.length === 0 && <p className="text-text-2">{all.length === 0 ? 'Aún no hay cantos en la lista.' : 'Nada coincide con esa búsqueda.'}</p>}
      {songs.length > 0 && <p role="status" className="m-0 text-[0.8125rem] text-text-2">{songs.length === 1 ? '1 canto' : `${songs.length} cantos`}</p>}
      <ol className="m-0 grid list-none p-0">
        {songs.map((song) => (
          <HymnRow key={song.id} heading number={song.number} song={{ title: song.title, author: song.author ?? '', key: song.key, bpm: song.bpm }}
            onOpen={song.hasLyrics ? () => page.open(song.id) : undefined} />
        ))}
      </ol>
    </main>
  )
}
