import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useApiFetch } from '../calendar/api'
import { Icon, Sheet } from '../ui'
import { entryLabel, entryLinks, youtubeId, type Entry } from './setlist-api'

const HOUR = 60 * 60_000
const option = 'flex min-h-14 items-center gap-3 rounded-lg bg-accent-soft px-4 font-semibold text-accent-soft-text no-underline'

/** «Escuchar»: abre todo el setlist como una lista de YouTube o de YouTube Music. Sin ningún enlace de YouTube no aparece. */
export function ListenButton({ entries }: { entries: Entry[] }) {
  const [open, setOpen] = useState(false)
  const songs = entries.filter((entry) => entry.kind === 'SONG')
  // Un video por canto; YouTube admite 50 en una lista.
  const videos = songs.flatMap((entry) => {
    const id = entryLinks(entry).map(({ url }) => youtubeId(url)).find((found) => found !== null)
    return id ? [{ id, entry }] : []
  }).slice(0, 50)
  if (videos.length === 0) return null
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="flex min-h-touch-lg flex-1 cursor-pointer items-center justify-center gap-2 rounded-md border-0 bg-accent-soft px-3 text-[0.9375rem] font-semibold text-accent-soft-text">
        <Icon name="play" width={18} height={18} />Escuchar
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Escuchar el setlist">
        {open && <Options videos={videos} total={songs.length} />}
      </Sheet>
    </>
  )
}

function Options({ videos, total }: { videos: { id: string; entry: Entry }[]; total: number }) {
  const api = useApiFetch()
  const ids = videos.map(({ id }) => id)
  const joined = ids.join(',')
  // La lista es temporal: se pide al abrir la hoja, para que el toque sea un enlace directo y el teléfono abra la aplicación.
  // Se reutiliza una hora, porque YouTube la hace caducar (una de cuatro días ya no abría). YouTube a veces rechaza un pedido y acepta el siguiente: se intenta dos veces.
  const music = useQuery({ queryKey: ['youtube-list', joined], queryFn: () => api<{ list: string }>(`/api/youtube-list?ids=${joined}`), retry: 1, staleTime: HOUR, gcTime: HOUR, refetchOnWindowFocus: ({ state }) => state.status === 'success' })
  // Una vez que falla, los cantos se quedan aunque se pida de nuevo: quien abre uno y vuelve los encuentra donde estaban.
  const list = music.isError ? undefined : music.data?.list
  const failed = !list && music.errorUpdateCount > 0
  return (
    <div className="grid gap-3">
      <p className="m-0 text-text-2">
        {ids.length < total ? `${ids.length} de ${total} cantos, en el orden del servicio. Los demás no tienen enlace de YouTube.` : total === 1 ? 'El canto del servicio.' : `Los ${total} cantos, en el orden del servicio.`}
      </p>
      <a href={`https://www.youtube.com/watch_videos?video_ids=${joined}`} target="_blank" rel="noopener noreferrer" className={option}><Icon name="play" width={18} height={18} />YouTube</a>
      {list
        ? <a href={`https://music.youtube.com/watch?v=${ids[0]}&list=${list}`} target="_blank" rel="noopener noreferrer" className={option}><Icon name="play" width={18} height={18} />YouTube Music</a>
        : <p role="status" className="m-0 flex min-h-14 items-center text-text-2">{music.fetchStatus === 'paused' ? 'Sin conexión: YouTube Music necesita internet.' : failed ? 'No se pudo preparar la lista en YouTube Music. Abre los cantos uno por uno.' : 'Preparando YouTube Music…'}</p>}
      {/* Google a veces rechaza al servidor por un buen rato; estos enlaces no pasan por él. */}
      {failed && (
        <ol aria-label="Cantos en YouTube Music" className="m-0 grid list-none gap-2 p-0">
          {videos.map(({ id, entry }, index) => (
            <li key={entry.id}>
              <a href={`https://music.youtube.com/watch?v=${id}`} target="_blank" rel="noopener noreferrer" className={option}><span className="w-5 shrink-0 text-center">{index + 1}</span><span className="min-w-0 [overflow-wrap:anywhere]">{entryLabel(entry)}</span></a>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
