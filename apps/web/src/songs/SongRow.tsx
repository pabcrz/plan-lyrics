import { Icon, PendingChip } from '../ui'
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

/** Lo que dice una fila de canción: a la izquierda el título y, debajo, el autor y cuándo la usó esta iglesia; el tono base, a la derecha en una columna fija. */
export function SongRowBody({ song, count = false, blocked = false, showChurch = false }: { song: Song; count?: boolean; blocked?: boolean; showChurch?: boolean }) {
  return (
    // El tono va antes del autor en el documento (así se lee en voz alta) y la rejilla lo coloca a la derecha.
    <span className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] content-center items-center gap-x-3 gap-y-1">
      <b className="col-start-1 text-[0.9375rem] leading-tight font-semibold [overflow-wrap:anywhere]">{song.title}</b>
      {song.key && <span className="col-start-2 row-span-2 row-start-1 grid h-9 w-11 place-items-center rounded-md bg-accent-soft font-display text-base font-extrabold text-accent-soft-text">{song.key}</span>}
      <span className="col-start-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[0.8125rem] leading-tight">
        {song.author && <small className="min-w-0 text-[length:inherit] text-text-2 [overflow-wrap:anywhere]">{song.author}</small>}
        <span title={usageText(song, count)} className={`flex flex-none items-center gap-1 [font-variant-numeric:tabular-nums] ${song.lastUsed ? 'text-text-2' : 'text-text-3'}`}>
          <Icon name="clock" width={13} height={13}/>
          {song.lastUsed ? <><span aria-hidden="true">{usageShort(song, count)}</span><span className="sr-only">{usageText(song, count)}</span></> : 'Sin usar'}
        </span>
      </span>
      {(song.pending || song.isNew || (showChurch && song.inChurch)) && (
        <span className="col-span-2 flex flex-wrap gap-1.5 text-[0.75rem] leading-tight font-semibold">
          {song.pending && <PendingChip />}
          {song.isNew && <span className="rounded-full bg-accent px-2 py-0.5 text-on-accent">Nuevo</span>}
          {showChurch && song.inChurch && <span className="rounded-full bg-accent-soft px-2 py-0.5 text-accent-soft-text">En Mi iglesia</span>}
        </span>
      )}
      {blocked && song.blockedBy && (
        <small className="col-span-2 flex items-center gap-1 text-[0.8125rem] font-medium text-text-2"><Icon name="lock" width={14} height={14} />No disponible: usada el {formatDay(song.blockedBy)}</small>
      )}
    </span>
  )
}

/** Nombre accesible de una fila: lo que se lee en voz alta antes de la acción. */
export const rowLabel = (song: Song) => `${songLabel(song)}, ${usageText(song).toLowerCase()}`
