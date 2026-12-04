import { useState } from 'react'
import { ApiError } from '../calendar/api'
import { useOnline } from '../pwa'
import { useOfflineLibrary } from '../songs/offline-library'
import { Notice, Sheet, fold, inputClass } from '../ui'
import { useSongs } from './setlist-api'

type Found = { songId: string; title: string; author: string }
const SHOWN = 20

/**
 * Buscar un canto para agregarlo a mi setlist. Con red busca en la biblioteca del servidor (la descargada puede estar
 * vieja); sin red, en la descargada.
 */
export function AddMySong({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (song: Found) => void }) {
  const [text, setText] = useState('')
  const online = useOnline()
  const library = useOfflineLibrary().data
  const remote = useSongs(text.trim(), open && online)
  const term = fold(text.trim())
  const found: Found[] = !online && library
    ? library.songs.filter((song) => fold(`${song.title} ${song.author}`).includes(term)).slice(0, SHOWN).map(({ id, title, author }) => ({ songId: id, title, author }))
    : (remote.data ?? []).slice(0, SHOWN).map(({ id, title, author }) => ({ songId: id, title, author }))
  const denied = remote.error instanceof ApiError && remote.error.status === 403
  const unreachable = !library && !online

  return (
    <Sheet open={open} onClose={onClose} title="Agregar canto">
      <div className="grid gap-3">
        <p className="m-0 text-[0.8125rem] text-text-3">Solo se agrega en este dispositivo; el setlist del servicio queda igual.</p>
        {denied ? <Notice tone="warn" icon="alert" role="alert">Necesitas acceso a la biblioteca para agregar cantos.</Notice>
          : unreachable ? <Notice tone="info" icon="info" role="status">Descarga la biblioteca en Canciones para agregar cantos sin conexión.</Notice>
          : (
            <>
              <input type="search" autoComplete="off" aria-label="Buscar en la biblioteca" placeholder="Buscar en la biblioteca" value={text}
                onChange={(event) => setText(event.target.value)} className={inputClass} />
              {found.length > 0 && (
                <ul className="m-0 list-none overflow-hidden rounded-md border border-line bg-surface p-0">
                  {found.map((song) => (
                    <li key={song.songId} className="border-b border-line last:border-b-0">
                      <button type="button" aria-label={`Agregar ${song.title}`} onClick={() => { onAdd(song); setText(''); onClose() }}
                        className="grid min-h-touch-lg w-full cursor-pointer gap-0.5 border-0 bg-transparent px-4 py-2 text-left hover:bg-surface-2">
                        <span className="font-semibold [overflow-wrap:anywhere]">{song.title}</span>
                        {song.author && <span className="text-sm text-text-2">{song.author}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {term && found.length === 0 && !remote.isFetching && <p className="m-0 text-sm text-text-2">Sin resultados.</p>}
            </>
          )}
      </div>
    </Sheet>
  )
}
