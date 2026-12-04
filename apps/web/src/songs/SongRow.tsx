import { Icon } from '../ui'
import { agoText, formatDay } from '../calendar/dates'
import { songLabel, type Song } from '../setlist/setlist-api'

/** Cuándo la usó esta iglesia, dicho completo para lectores de pantalla: «Usada hace 7 días» o «Sin usar»; al ordenar por uso, también cuántas veces. */
export function usageText(song: Song, count = false): string {
  if (!song.lastUsed) return 'Sin usar'
  const uses = song.uses ?? 0
  const ago = agoText(song.lastUsed)
  return count ? `${uses} ${uses === 1 ? 'vez' : 'veces'}, la última ${ago}` : `Usada ${ago}`
}

/** Lo mismo, corto para la fila (el reloj ya dice que es el último uso): «7 días», «ayer», «Sin usar»; al ordenar por uso, «7 días, 3 veces». */
export function usageShort(song: Song, count = false): string {
  if (!song.lastUsed) return 'Sin usar'
  const uses = song.uses ?? 0
  const ago = agoText(song.lastUsed).replace(/^hace /, '')
  return count ? `${ago}, ${uses} ${uses === 1 ? 'vez' : 'veces'}` : ago
}

/** Lo que dice una fila de canción: arriba el título y el tono base; abajo el autor y cuándo la usó esta iglesia. El tono y el uso se alinean a la derecha, así el chip no se mueve con el largo del texto. */
export function SongRowBody({ song, count = false, blocked = false }: { song: Song; count?: boolean; blocked?: boolean }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="flex items-start gap-3">
        <b className="min-w-0 flex-1 text-[0.9375rem] leading-tight [overflow-wrap:anywhere]">{song.title}</b>
        {song.key && <span className="w-10 flex-none rounded-sm bg-accent-soft py-0.5 text-center font-mono text-[0.8125rem] font-medium text-accent-soft-text">{song.key}</span>}
      </span>
      <span className="mt-1 flex items-baseline gap-3 text-[0.8125rem] leading-tight">
        {song.author ? <small className="min-w-0 flex-1 text-[length:inherit] text-text-2 [overflow-wrap:anywhere]">{song.author}</small> : <span className="flex-1" />}
        <span title={usageText(song, count)} className={`flex flex-none items-center gap-1 text-[length:inherit] [font-variant-numeric:tabular-nums] ${song.lastUsed ? 'text-text-2' : 'text-text-3'}`}>
          <Icon name="clock" width={13} height={13}/>
          {song.lastUsed ? <><span aria-hidden="true">{usageShort(song, count)}</span><span className="sr-only">{usageText(song, count)}</span></> : 'Sin usar'}
        </span>
      </span>
      {blocked && song.blockedBy && (
        <small className="mt-1 flex items-center gap-1 text-[0.8125rem] font-medium text-text-2"><Icon name="lock" width={14} height={14} />No disponible: usada el {formatDay(song.blockedBy)}</small>
      )}
    </span>
  )
}

/** Nombre accesible de una fila: lo que se lee en voz alta antes de la acción. */
export const rowLabel = (song: Song) => `${songLabel(song)}, ${usageText(song).toLowerCase()}`
