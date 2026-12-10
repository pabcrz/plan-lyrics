import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiUrl } from '../api-url'
import { Notice, TextField, fold } from '../ui'
import { HymnRow } from './HymnRow'
import { HymnSong, type HymnEntry } from './HymnSong'
import { useHymnPage } from './hymn-page'
import type { PublicSection } from './share-api'
import { useDiscreet } from './SongbookPage'

type Song = { id: string; title: string; author?: string; key?: string; bpm?: number; hasLyrics?: boolean }
const KEY = 'plan-lyrics.song-list'

/** Con conexión pide la lista y guarda una copia; sin ella, o si falla, usa la última copia guardada. */
async function loadSongs(signal: AbortSignal): Promise<{ songs: Song[]; copy: boolean }> {
  try {
    const response = await fetch(apiUrl('/api/public/songs'), { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal })
    if (!response.ok) throw new Error(String(response.status))
    const songs = (await response.json()) as Song[]
    try { localStorage.setItem(KEY, JSON.stringify(songs)) } catch { /* sin espacio: se lee en línea */ }
    return { songs, copy: false }
  } catch (caught) {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Song[] | null
      if (saved) return { songs: saved, copy: true }
    } catch { /* copia ilegible */ }
    throw caught
  }
}

/** La letra publicada de un canto; el servidor responde 404 si no hay. */
async function loadLyrics(id: string, signal: AbortSignal): Promise<PublicSection[]> {
  const response = await fetch(apiUrl(`/api/public/songs/${encodeURIComponent(id)}/lyrics`), { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal })
  if (!response.ok) throw new Error(String(response.status))
  return ((await response.json()) as { sections: PublicSection[] }).sections
}

/** Lista pública de cantos de la iglesia, como el índice de un himnario. Sin Clerk ni sesión. */
export function SongListPage() {
  useDiscreet('Cantos')
  const [query, setQuery] = useState('')
  const page = useHymnPage()
  const list = useQuery({ queryKey: ['song-list'], queryFn: ({ signal }) => loadSongs(signal), retry: false })
  // El número de cada canto es su lugar en la lista completa: buscar no lo cambia.
  const all = (list.data?.songs ?? []).map((song, index) => ({ ...song, number: index + 1 }))
  const songs = all.filter((song) => !query.trim() || fold(`${song.title} ${song.author ?? ''}`).includes(fold(query)))
  const readable = all.filter((song) => song.hasLyrics)
  const at = readable.findIndex((song) => song.id === page.wanted)
  const opened = readable[at]
  // La letra de un canto se pide al abrirlo, una sola vez.
  const lyrics = useQuery({ queryKey: ['song-list', 'lyrics', opened?.id], queryFn: ({ signal }) => loadLyrics(opened!.id, signal), enabled: Boolean(opened), retry: false, staleTime: Infinity })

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
        <h1 className="m-0 font-hymn text-[2rem] leading-tight font-bold">Cantos</h1>
        <TextField label="Buscar por título o autor" type="search" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} />
      </header>
      {list.isPending && <p role="status" className="text-text-2">Cargando…</p>}
      {list.isError && <Notice tone="warn" icon="alert" role="alert" title="No se pudo cargar la lista">Revisa tu conexión e inténtalo de nuevo.</Notice>}
      {list.data?.copy && <div className="mb-4"><Notice icon="info" title="Copia guardada en este dispositivo">No se pudo consultar; esto es lo último que se guardó.</Notice></div>}
      {list.data && songs.length === 0 && <p className="text-text-2">{all.length === 0 ? 'Aún no hay cantos en la lista.' : 'Nada coincide con esa búsqueda.'}</p>}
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
