import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useOutletContext, useParams } from 'react-router'
import { Button, Notice, Sheet, TextField } from '../ui'
import { ApiError } from '../calendar/api'
import { useSongs, type Song } from '../setlist/setlist-api'
import { Editor as LyricsEditor } from '../lyrics/LyricsEditPage'
import { useLyrics } from '../lyrics/lyrics-api'
import type { Lyrics } from '../lyrics/lyrics-model'
import { SongForm, songFailureText } from './SongForm'
import { useDesktop, type PanelContext } from './SongsPage'
import { lyricsPath, useDeleteSong, useLibraryAccess, useUpdateSong } from './songs-api'

/**
 * Panel «Editar canción». En escritorio, si quien entra puede editar la letra, título, autor y letra van juntos con un solo «Guardar»;
 * en móvil (o sin acceso a la letra) solo título y autor, y la letra se abre aparte. La canción llega por el estado de la ruta o, al recargar, de la biblioteca.
 */
export function EditSongPage() {
  const { songId } = useParams()
  const fromState = (useLocation().state as { song?: Song } | null)?.song
  const library = useSongs('', !fromState)
  const song = fromState ?? library.data?.find((candidate) => candidate.id === songId)
  if (song) return <Panel key={song.id} song={song} />
  return library.isPending ? <p role="status" className="p-4">Cargando…</p> : <Navigate to="/canciones" replace />
}

function Panel({ song }: { song: Song }) {
  const desktop = useDesktop()
  const access = useLibraryAccess()
  const lyrics = useLyrics(song.id, true, desktop)
  if (desktop && (access.isPending || lyrics.isPending)) return <p role="status" className="p-4">Cargando…</p>
  // Al recargar la letra (tras un conflicto) el editor empieza de nuevo; título y autor viven aquí y se conservan.
  if (desktop && access.data?.canCreate && lyrics.data?.canEdit) return <Unified song={song} lyrics={lyrics.data} loadedAt={lyrics.dataUpdatedAt} />
  return <SongOnly song={song} />
}

function SongOnly({ song }: { song: Song }) {
  const navigate = useNavigate()
  const update = useUpdateSong()
  return (
    <SongForm heading="Editar canción" initial={song} submit="Guardar cambios"
      intro="Cambiar el título o el autor no afecta los setlists ni la letra: la canción es la misma."
      onSave={async (next) => { await update(song.id, next); void navigate('/canciones', { replace: true }) }}>
      <Link to={lyricsPath(song.id)} className="grid min-h-12 place-items-center rounded-md border border-line-strong bg-surface font-semibold text-text no-underline hover:bg-surface-2">Abrir letra y acordes</Link>
      <DeleteSong song={song} />
    </SongForm>
  )
}

function Unified({ song, lyrics, loadedAt }: { song: Song; lyrics: Lyrics; loadedAt: number }) {
  const navigate = useNavigate()
  const update = useUpdateSong()
  const panel = useOutletContext<PanelContext | undefined>()
  const [saved, setSaved] = useState({ title: song.title, author: song.author })
  const [title, setTitle] = useState(song.title)
  const [author, setAuthor] = useState(song.author)
  const [error, setError] = useState('')
  const next = { title: title.trim(), author: author.trim() }
  return (
    <LyricsEditor key={loadedAt} songId={song.id} lyrics={lyrics} title="Letra y acordes" song={{
      dirty: next.title !== saved.title || next.author !== saved.author,
      validate: () => { setError(next.title ? '' : 'Escribe el título.'); return Boolean(next.title) },
      save: async () => {
        try {
          await update(song.id, next)
          setSaved(next)
          return undefined
        } catch (caught) {
          return songFailureText(caught)
        }
      },
      done: () => void navigate('/canciones', { replace: true }),
      onDirty: panel?.setDirty,
      fields: (
        <div className="grid gap-4 p-4 lg:pt-6">
          <h2 className="m-0 font-display text-xl font-bold">Editar canción</h2>
          <TextField label="Título" value={title} maxLength={120} autoComplete="off" error={error || undefined} onChange={(event) => setTitle(event.target.value)} />
          <TextField label="Autor (opcional)" value={author} maxLength={120} autoComplete="off" onChange={(event) => setAuthor(event.target.value)} />
        </div>
      ),
      footer: <DeleteSong song={song} />,
    }} />
  )
}

/** Elimina una canción que ya no se canta, con su letra (no una que está en un setlist), tras confirmar. */
function DeleteSong({ song }: { song: Song }) {
  const navigate = useNavigate()
  const remove = useDeleteSong()
  const [confirming, setConfirming] = useState(false)
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState('')

  async function confirmRemoval() {
    setSending(true)
    setFailure('')
    try {
      await remove(song.id)
      void navigate('/canciones', { replace: true })
    } catch (caught) {
      setFailure(caught instanceof ApiError && caught.code === 'Song in use'
        ? 'No se puede eliminar: está en el setlist de algún servicio.'
        : 'No se pudo eliminar la canción. Inténtalo de nuevo.')
      setSending(false)
    }
  }

  return (
    <>
      <Button variant="danger" block onClick={() => setConfirming(true)}>Eliminar canción</Button>
      <Sheet open={confirming} onClose={() => setConfirming(false)} title={`¿Eliminar «${song.title}»?`}>
        <div className="grid gap-3">
          <p className="m-0 text-[0.9375rem] text-text-2">Se elimina la canción con su letra y sus acordes. Una canción que está en el setlist de algún servicio no se puede eliminar. No se puede deshacer.</p>
          {failure && <Notice tone="warn" icon="alert" role="alert">{failure}</Notice>}
          <Button variant="danger" block loading={sending} onClick={() => void confirmRemoval()}>Eliminar canción</Button>
          <Button variant="quiet" block onClick={() => setConfirming(false)}>Cancelar</Button>
        </div>
      </Sheet>
    </>
  )
}
