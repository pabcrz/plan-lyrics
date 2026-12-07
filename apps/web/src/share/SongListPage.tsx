import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiUrl } from '../api-url'
import { Notice, TextField, fold } from '../ui'
import { useDiscreet } from './SongbookPage'

type Song = { title: string; author?: string; key?: string; bpm?: number }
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
        <h1 className="m-0 text-2xl leading-tight font-bold tracking-tight">Cantos</h1>
        <TextField label="Buscar por título o autor" type="search" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} />
      </header>
      {list.isPending && <p role="status" className="text-text-2">Cargando…</p>}
      {list.isError && <Notice tone="warn" icon="alert" role="alert" title="No se pudo cargar la lista">Revisa tu conexión e inténtalo de nuevo.</Notice>}
      {list.data?.copy && <div className="mb-4"><Notice icon="info" title="Copia guardada en este dispositivo">No se pudo consultar; esto es lo último que se guardó.</Notice></div>}
      {list.data && songs.length === 0 && <p className="text-text-2">{all.length === 0 ? 'Aún no hay cantos en la lista.' : 'Nada coincide con esa búsqueda.'}</p>}
      {songs.length > 0 && <p role="status" className="mb-2 text-[0.8125rem] text-text-2">{songs.length === 1 ? '1 canto' : `${songs.length} cantos`}</p>}
      <ul className="m-0 grid list-none gap-2 p-0">
        {songs.map((song) => (
          <li key={`${song.title}|${song.author ?? ''}`} className="flex items-center gap-3 rounded-lg border border-line bg-surface p-3">
            <div className="min-w-0 flex-1">
              <h2 className="m-0 text-base font-bold [overflow-wrap:anywhere]">{song.title}</h2>
              {song.author && <p className="m-0 text-[0.8125rem] text-text-2 [overflow-wrap:anywhere]">{song.author}</p>}
            </div>
            {(song.key || song.bpm) && (
              <p className="m-0 shrink-0 text-right text-[0.8125rem] font-semibold text-text-2">
                {song.key && <span className="block">{song.key}</span>}
                {song.bpm && <span className="block font-medium">{song.bpm} BPM</span>}
              </p>
            )}
          </li>
        ))}
      </ul>
    </main>
  )
}
