import type { PublicSong } from './share-api'

/**
 * Una línea del índice del himnario: número grande y título. Si se puede abrir, toda la línea abre su página.
 * `heading` marca el título como encabezado en las listas que no cuelgan de una fecha.
 */
export function HymnRow({ song, number, onOpen, heading }: { song: Omit<PublicSong, 'kind' | 'lyrics'>; number: number; onOpen?: () => void; heading?: boolean }) {
  const Title = heading ? 'h2' : 'span'
  return (
    <li className="relative grid min-h-16 grid-cols-[2.75rem_1fr] items-center gap-2 border-b border-line py-2">
      <span className={`font-hymn text-[1.75rem] leading-none font-bold lining-nums ${onOpen ? 'text-accent' : 'text-text-3'}`}>{number}</span>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] content-center items-center gap-x-3">
        {/* Arriba el título; abajo el autor y el BPM; el tono ocupa las dos líneas a la derecha. */}
        <div className="contents">
          <Title className="col-start-1 m-0 min-w-0 font-hymn text-lg leading-snug font-bold [overflow-wrap:anywhere]">
            {onOpen
              ? <button type="button" onClick={onOpen} className="cursor-pointer border-0 bg-transparent p-0 text-left font-[inherit] text-text after:absolute after:inset-0">{song.title}</button>
              : song.title}
          </Title>
          {song.key && <span className="col-start-2 row-span-2 row-start-1 text-sm font-bold text-text-2">{song.key}</span>}
        </div>
        {(song.author || song.bpm != null) && (
          <div className="col-start-1 flex flex-wrap gap-x-3 text-[0.8125rem] text-text-2">
            {song.author && <span>{song.author}</span>}
            {song.bpm != null && <span className="tabular-nums">{song.bpm} BPM</span>}
          </div>
        )}
      </div>
    </li>
  )
}
