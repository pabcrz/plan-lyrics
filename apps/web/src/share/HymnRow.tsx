import { useId } from 'react'
import { Icon } from '../ui'
import type { PublicSong } from './share-api'

const line = 'grid min-h-16 w-full grid-cols-[1.75rem_minmax(0,1fr)_auto_1.25rem] items-center gap-x-3 px-1 py-3'

/**
 * Una línea del índice del himnario: número, título y autor. Si se puede abrir, la línea entera es el botón y lleva una flecha.
 * `heading` marca el título como encabezado en las listas que no cuelgan de una fecha.
 */
export function HymnRow({ song, number, onOpen, heading }: { song: Omit<PublicSong, 'kind' | 'lyrics'>; number: number; onOpen?: () => void; heading?: boolean }) {
  const id = useId()
  const content = (
    <>
      <span className="font-hymn text-lg leading-snug text-text-2 lining-nums tabular-nums">{number}</span>
      <span className="grid min-w-0 gap-0.5">
        <span id={id} className="font-hymn text-xl leading-snug font-bold [overflow-wrap:anywhere]">{song.title}</span>
        {(song.author || song.bpm != null) && (
          <span id={`${id}-more`} className="flex flex-wrap gap-x-3 text-sm text-text-2">
            {song.author && <span>{song.author}</span>}
            {song.bpm != null && <span className="tabular-nums">{song.bpm} BPM</span>}
          </span>
        )}
      </span>
      <span className="text-base font-bold text-text-2">{song.key}</span>
      {onOpen && <Icon name="right" className="text-accent" />}
    </>
  )
  // El botón es la línea completa, no una capa ::after sobre ella: al presionar se encoge y la capa se reduciría al título.
  const row = onOpen
    ? <button type="button" aria-labelledby={id} aria-describedby={song.author || song.bpm != null ? `${id}-more` : undefined} onClick={onOpen} className={`${line} cursor-pointer rounded-md border-0 bg-transparent text-left font-[inherit] text-text hover:bg-surface-2`}>{content}</button>
    : <span className={line}>{content}</span>
  return <li className="border-b border-line last:border-b-0">{heading ? <h2 className="m-0 font-normal">{row}</h2> : row}</li>
}
