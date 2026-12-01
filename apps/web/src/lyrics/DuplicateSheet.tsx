import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Notice, Sheet, TextField } from '../ui'
import { ApiError, useApiFetch } from '../calendar/api'

/** «Duplicar como arreglo nuevo»: otra canción de la biblioteca, con su propia copia de las secciones y el orden. */
export function DuplicateSheet({ songId, title: source, onClose, onCreated }: {
  songId: string; title: string; onClose: () => void; onCreated: (song: { id: string; title: string }) => void
}) {
  const api = useApiFetch()
  const client = useQueryClient()
  const [title, setTitle] = useState(`${source} (arreglo)`.slice(0, 120))
  const [author, setAuthor] = useState('')
  const [failure, setFailure] = useState('')
  const [sending, setSending] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!title.trim()) { setFailure('Escribe el título.'); return }
    setSending(true)
    setFailure('')
    try {
      const created = await api<{ id: string; title: string }>(`/api/songs/${encodeURIComponent(songId)}/duplicate`, { method: 'POST', body: { title: title.trim(), author: author.trim() } })
      void client.invalidateQueries({ queryKey: ['songs'] })
      onCreated(created)
    } catch (caught) {
      setFailure(
        caught instanceof ApiError && caught.code === 'Song exists' ? 'Ya existe una canción con ese título y autor. Cambia alguno de los dos.'
          : caught instanceof ApiError && caught.status === 403 ? 'No tienes permiso para agregar canciones a la biblioteca.'
            : 'No se pudo duplicar la canción. Inténtalo de nuevo.')
      setSending(false)
    }
  }
  return (
    <Sheet open onClose={onClose} title="Duplicar como arreglo nuevo">
      <form onSubmit={(event) => void submit(event)} noValidate className="grid gap-3">
        <p className="m-0 text-sm text-text-2">Crea otra canción en la biblioteca con la misma letra, acordes y orden. Después cada una se edita por separado.</p>
        <TextField label="Título" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} autoComplete="off" />
        <TextField label="Autor (opcional)" value={author} onChange={(event) => setAuthor(event.target.value)} maxLength={120} autoComplete="off" />
        {failure && <Notice tone="warn" icon="alert" role="alert">{failure}</Notice>}
        <Button type="submit" block loading={sending}>Crear arreglo</Button>
        <Button variant="quiet" block onClick={onClose}>Cancelar</Button>
      </form>
    </Sheet>
  )
}
