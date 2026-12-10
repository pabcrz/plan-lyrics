import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiUrl } from '../api-url'
import { Button, Icon, Notice, TextField, fold } from '../ui'
import { HymnRow } from './HymnRow'
import { HymnSong, type HymnEntry } from './HymnSong'
import { useHymnPage } from './hymn-page'
import type { PublicSection } from './share-api'

type Song = { title: string; author: string; sections: PublicSection[] }
const KEY = 'plan-lyrics.songbook'

/** Con conexión pide el cancionero y guarda una copia; sin ella, o si falla, usa la última copia guardada. */
async function loadSongbook(signal: AbortSignal): Promise<{ songs: Song[]; copy: boolean }> {
  try {
    const response = await fetch(apiUrl('/api/public/songbook'), { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal })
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

/** No se indexa ni cita su origen, igual que los enlaces del ministerio. */
export function useDiscreet(title = 'Cancionero') {
  useEffect(() => {
    const previous = document.title
    const metas = [['robots', 'noindex, nofollow, noarchive'], ['referrer', 'no-referrer']].map(([name, content]) => {
      const meta = document.createElement('meta')
      meta.name = name!
      meta.content = content!
      document.head.append(meta)
      return meta
    })
    document.title = title
    return () => { metas.forEach((meta) => meta.remove()); document.title = previous }
  }, [title])
}

/**
 * Cancionero público: las letras publicadas de la biblioteca como un himnario, con índice y una página por canto.
 * «Guardar como PDF» usa la impresión del navegador y lleva todas las letras seguidas.
 */
export function SongbookPage() {
  useDiscreet()
  const [query, setQuery] = useState('')
  const page = useHymnPage()
  const book = useQuery({ queryKey: ['songbook'], queryFn: ({ signal }) => loadSongbook(signal), retry: false })
  // El número de cada canto es su lugar en el cancionero completo: buscar no lo cambia.
  const entries: HymnEntry[] = (book.data?.songs ?? []).map((song, index) => ({
    id: String(index + 1), number: index + 1, song: { kind: 'SONG', title: song.title, author: song.author, lyrics: song.sections },
  }))
  const songs = entries.filter(({ song }) => !query.trim() || fold(`${song.title} ${song.author}`).includes(fold(query)))
  const at = entries.findIndex((entry) => entry.id === page.wanted)
  if (at >= 0) return <HymnSong entry={entries[at]!} previous={entries[at - 1]} next={entries[at + 1]} onGo={page.turnTo} onIndex={page.toIndex} />
  return (
    <main className="mx-auto min-h-dvh max-w-[480px] px-4 pt-6 pb-10 sm:max-w-[720px] print:max-w-none print:p-0">
      <header className="mb-4 grid gap-3 print:mb-6">
        <h1 className="m-0 font-hymn text-[2rem] leading-tight font-bold">Cancionero</h1>
        <div className="grid gap-3 print:hidden">
          <TextField label="Buscar por título o autor" type="search" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} />
          <Button variant="quiet" onClick={() => window.print()}><Icon name="doc" />Guardar como PDF</Button>
        </div>
      </header>
      {book.isPending && <p role="status" className="text-text-2">Cargando…</p>}
      {book.isError && <Notice tone="warn" icon="alert" role="alert" title="No se pudo cargar el cancionero">Revisa tu conexión e inténtalo de nuevo.</Notice>}
      {book.data?.copy && <div className="mb-4"><Notice icon="info" title="Copia guardada en este dispositivo">No se pudo consultar; esto es lo último que se guardó.</Notice></div>}
      {book.data && songs.length === 0 && <p className="text-text-2">{book.data.songs.length === 0 ? 'Aún no hay canciones publicadas.' : 'Nada coincide con esa búsqueda.'}</p>}
      <ol className="m-0 grid list-none p-0 print:hidden">
        {songs.map(({ id, number, song }) => <HymnRow key={id} heading number={number} song={song} onOpen={() => page.open(id)} />)}
      </ol>
      <div data-print aria-hidden="true" className="hidden print:grid print:gap-4">
        {songs.map(({ id, number, song }) => (
          <article key={id} className="grid gap-3 print:break-inside-avoid">
            <header>
              <h2 className="m-0 font-display text-xl leading-tight font-extrabold">{number}. {song.title}</h2>
              {song.author && <p className="m-0 text-[0.8125rem] text-text-2">{song.author}</p>}
            </header>
            {song.lyrics!.map((section, index) => (
              <div key={index}>
                <p className="m-0 font-display text-base font-extrabold text-accent">
                  {section.name}{section.repeat > 1 && <span className="ml-1.5 font-medium">×{section.repeat}</span>}
                </p>
                <p className="m-0 text-base leading-[1.65] whitespace-pre-line [overflow-wrap:anywhere]">{section.text}</p>
              </div>
            ))}
          </article>
        ))}
      </div>
    </main>
  )
}
