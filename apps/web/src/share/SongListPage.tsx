import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiUrl } from '../api-url'
import { Icon, Notice, TextField, TextSize, fold } from '../ui'
import { cx } from '../ui/cx'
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

/** Lista pública de cantos de la iglesia: buscador por título o autor. Sin Clerk ni sesión. */
export function SongListPage() {
  useDiscreet('Cantos')
  const [query, setQuery] = useState('')
  const list = useQuery({ queryKey: ['song-list'], queryFn: ({ signal }) => loadSongs(signal), retry: false })
  const all = list.data?.songs ?? []
  const songs = all.filter((song) => !query.trim() || fold(`${song.title} ${song.author ?? ''}`).includes(fold(query)))
  return (
    <main className="mx-auto min-h-dvh max-w-[480px] px-4 pt-6 pb-10 lg:max-w-[720px]">
      <header className="mb-4 grid gap-3">
        <h1 className="m-0 font-display text-[2rem] leading-tight font-extrabold">Cantos</h1>
        <TextField label="Buscar por título o autor" type="search" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} />
        <div className="flex items-center justify-between gap-3 text-sm text-text-2">Tamaño de la letra<TextSize className="w-32" /></div>
      </header>
      {list.isPending && <p role="status" className="text-text-2">Cargando…</p>}
      {list.isError && <Notice tone="warn" icon="alert" role="alert" title="No se pudo cargar la lista">Revisa tu conexión e inténtalo de nuevo.</Notice>}
      {list.data?.copy && <div className="mb-4"><Notice icon="info" title="Copia guardada en este dispositivo">No se pudo consultar; esto es lo último que se guardó.</Notice></div>}
      {list.data && songs.length === 0 && <p className="text-text-2">{all.length === 0 ? 'Aún no hay cantos en la lista.' : 'Nada coincide con esa búsqueda.'}</p>}
      {songs.length > 0 && <p role="status" className="mb-2 text-[0.8125rem] text-text-2">{songs.length === 1 ? '1 canto' : `${songs.length} cantos`}</p>}
      <ul className="m-0 grid list-none gap-2 p-0">
        {songs.map((song) => <SongItem key={song.id} song={song} />)}
      </ul>
    </main>
  )
}

/** La letra de un canto se pide al abrirlo (una vez); sin letra publicada el canto no se puede abrir. */
function SongItem({ song }: { song: Song }) {
  const [open, setOpen] = useState(false)
  const lyrics = useQuery({ queryKey: ['song-list', 'lyrics', song.id], queryFn: ({ signal }) => loadLyrics(song.id, signal), enabled: open, retry: false, staleTime: Infinity })
  const summary = (
    <>
      <span className="min-w-0 flex-1 text-left">
        <span className="block text-base font-bold [overflow-wrap:anywhere]">{song.title}</span>
        {song.author && <span className="block text-[0.8125rem] text-text-2 [overflow-wrap:anywhere]">{song.author}</span>}
      </span>
      {song.bpm && <span className="shrink-0 text-[0.8125rem] font-medium text-text-2">{song.bpm} BPM</span>}
      {song.key && <span className="grid h-9 w-11 flex-none place-items-center rounded-md bg-accent-soft font-display text-base font-extrabold text-accent-soft-text">{song.key}</span>}
    </>
  )
  return (
    <li className="rounded-lg bg-surface">
      <h2 className="m-0">
        {song.hasLyrics
          ? (
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-touch w-full cursor-pointer items-center gap-3 border-0 bg-transparent p-3 text-text">
              {summary}
              <Icon name="down" className={cx('shrink-0 text-text-2 transition-transform', open && 'rotate-180')} />
            </button>
          )
          : <span className="flex items-center gap-3 p-3">{summary}</span>}
      </h2>
      {open && (
        <div className="grid gap-3 border-t border-line p-3">
          {lyrics.isPending && <p role="status" className="m-0 text-text-2">Cargando letra…</p>}
          {lyrics.isError && <Notice tone="warn" icon="alert" role="alert" title="No se pudo cargar la letra">Revisa tu conexión e inténtalo de nuevo.</Notice>}
          {lyrics.data?.map((section, index) => (
            <div key={index}>
              <p className="m-0 font-display text-base font-extrabold text-accent">{section.name}{section.repeat > 1 && <span className="ml-1.5 font-medium">×{section.repeat}</span>}</p>
              <p className="m-0 text-lyrics leading-[1.65] whitespace-pre-line [overflow-wrap:anywhere]">{section.text}</p>
            </div>
          ))}
        </div>
      )}
    </li>
  )
}
