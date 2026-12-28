import { useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useAccess } from '../access/access-api'
import { ApiError } from '../calendar/api'
import { ChurchGate, PageHeader, TopBar } from '../calendar/ChurchGate'
import type { Church } from '../calendar/model'
import { Button, Icon, Notice, Sheet, Switch, TextField, fold } from '../ui'
import { Address, linkUrl, useDeliver } from './LinkSheets'
import { SONG_PAGE, useSaveSongPage, useShowSong, useSongPage, type SongPage } from './share-api'

const count = (total: number, one: string, many: string) => `${total} ${total === 1 ? one : many}`
const summary = (songs: SongPage['songs']) => {
  const hidden = songs.filter((song) => !song.visible).length
  const waiting = songs.filter((song) => song.visible && song.pending).length
  return `${count(songs.length - hidden - waiting, 'canto visible', 'cantos visibles')} · ${waiting ? `${waiting} por registrar · ` : ''}${count(hidden, 'oculto', 'ocultos')}`
}
/** «Iglesia Ñandú» → «iglesia-nandu»: la forma que acepta el servidor. */
const toAddress = (text: string) => fold(text).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** El enlace público con los cantos de la iglesia: apagado hasta que quien la administra elige su dirección. */
export function ChurchSongs({ church, onDone }: { church: Church; onDone: (message: string) => void }) {
  const navigate = useNavigate()
  const page = useSongPage()
  const owner = useAccess().data?.owner
  const [editing, setEditing] = useState(false)
  return (
    <section aria-labelledby="cantos-iglesia" className="grid gap-2">
      <h2 id="cantos-iglesia" className="m-0 font-display text-xl font-extrabold">Cantos de {church.name}</h2>
      <p className="m-0 text-[0.9375rem] text-text-2">Un enlace fijo para la congregación con los cantos de «Mi iglesia», menos los que ocultes.</p>
      {page.isPending && <p role="status" className="m-0 text-text-2">Cargando…</p>}
      {page.isError && !page.data && (
        <>
          <Notice tone="warn" icon="alert" role="alert" title="No se pudo cargar el enlace de cantos">Revisa tu conexión e inténtalo de nuevo.</Notice>
          <Button variant="quiet" onClick={() => void page.refetch()}>Reintentar</Button>
        </>
      )}
      {page.data && (
        <div className="grid gap-2 rounded-lg bg-surface p-4">
          {page.data.address && <Shared path={`/cantos/${page.data.address}`} onDone={onDone} />}
          <Button variant="secondary" block onClick={() => void navigate('/compartir/cantos')}>Elegir cantos</Button>
          <p className="m-0 text-center text-[0.8125rem] text-text-2">{summary(page.data.songs)}</p>
          {church.canConfigure
            ? <Button variant={page.data.address ? 'quiet' : 'primary'} block onClick={() => setEditing(true)}>{page.data.address ? 'Cambiar o desactivar' : 'Activar enlace'}</Button>
            : !page.data.address && <p className="m-0 text-[0.8125rem] text-text-3">Solo quien administra la iglesia puede activar este enlace.</p>}
        </div>
      )}
      {editing && page.data && <AddressSheet address={page.data.address} suggested={toAddress(church.name).slice(0, 60).replace(/-$/, '')} onClose={() => setEditing(false)} onDone={onDone} />}
      {owner && (
        <div className="grid gap-2 rounded-lg bg-surface p-4">
          <h3 className="m-0 font-semibold">General<small className="block font-normal text-text-3">Para todos: los cantos de General con letra publicada.</small></h3>
          <Shared path="/cancionero" onDone={onDone} />
        </div>
      )}
    </section>
  )
}

function Shared({ path, onDone }: { path: string; onDone: (message: string) => void }) {
  const url = linkUrl(path)
  const deliver = useDeliver(url, onDone)
  return (
    <div>
      <Address url={url} />
      <Button block onClick={() => void deliver.copy()}><Icon name="copy" />Copiar enlace</Button>
      {deliver.failure && <div className="mt-2"><Notice tone="warn" icon="alert" role="alert">{deliver.failure}</Notice></div>}
    </div>
  )
}

function AddressSheet({ address, suggested, onClose, onDone }: { address: string | null; suggested: string; onClose: () => void; onDone: (message: string) => void }) {
  const save = useSaveSongPage()
  const [value, setValue] = useState(address ?? suggested)
  const [error, setError] = useState('')
  const [failure, setFailure] = useState('')
  const [sending, setSending] = useState(false)
  const next = toAddress(value)

  async function send(to: string | null) {
    setError('')
    setFailure('')
    if (to !== null && (to.length < 3 || to.length > 60)) return setError('Usa entre 3 y 60 letras o números.')
    setSending(true)
    try {
      await save(to)
      onDone(to === null ? 'Enlace desactivado' : address ? 'Dirección cambiada' : 'Enlace activado')
      onClose()
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) setError('Otra iglesia ya usa esa dirección. Elige otra.')
      else setFailure(caught instanceof ApiError && caught.status === 403 ? 'Solo quien administra la iglesia puede cambiarlo.' : 'No se pudo guardar. Inténtalo de nuevo.')
      setSending(false)
    }
  }

  return (
    <Sheet open onClose={onClose} title={address ? 'Dirección del enlace' : 'Activar el enlace de cantos'}>
      <form noValidate className="grid gap-3" onSubmit={(event) => { event.preventDefault(); void send(next) }}>
        <p className="m-0 text-[0.9375rem] text-text-2">{address
          ? 'Si la cambias o la desactivas, el enlace que ya compartiste deja de funcionar.'
          : 'Cualquiera con el enlace verá el nombre de tu iglesia y sus cantos visibles, también los que solo tiene tu iglesia.'}</p>
        <TextField label="Dirección" value={value} autoComplete="off" autoCapitalize="none" spellCheck={false} error={error} help={error ? undefined : `Quedará así: ${linkUrl(`/cantos/${next}`)}`} onChange={(event) => setValue(event.target.value)} />
        {failure && <Notice tone="warn" icon="alert" role="alert">{failure}</Notice>}
        <Button type="submit" variant="primary" block loading={sending} disabled={next === address}>{address ? 'Cambiar dirección' : 'Activar enlace'}</Button>
        {address && <Button variant="danger" block disabled={sending} onClick={() => void send(null)}>Desactivar enlace</Button>}
        <Button variant="quiet" block onClick={onClose}>Cancelar</Button>
      </form>
    </Sheet>
  )
}

/** Qué cantos de «Mi iglesia» ve la congregación; cada interruptor se guarda al tocarlo. */
export function ChurchSongsPage() {
  return (
    <ChurchGate>{(church) => (
      <div className="mx-auto min-h-dvh max-w-[480px] sm:max-w-[720px]">
        <TopBar name={church.name} settings={church.canConfigure} />
        <PageHeader title="Elegir cantos" back="/compartir" backLabel="Volver a Compartir" />
        <main className="grid content-start gap-4 p-4">
          {church.canEdit ? <Choose /> : <Notice title="Solo para quien edita">Elegir los cantos requiere administrar o editar servicios en tu iglesia.</Notice>}
        </main>
      </div>
    )}</ChurchGate>
  )
}

function Choose() {
  const page = useSongPage()
  const client = useQueryClient()
  const show = useShowSong()
  const saving = useRef(0)
  const [query, setQuery] = useState('')
  const [failure, setFailure] = useState('')
  const mark = (id: string, visible: boolean) => client.setQueryData<SongPage>(SONG_PAGE, (now) => now && { ...now, songs: now.songs.map((song) => (song.id === id ? { ...song, visible } : song)) })

  async function change(id: string, title: string, visible: boolean) {
    setFailure('')
    saving.current += 1
    // Una lista pedida antes de este cambio llegaría con lo viejo y pondría el interruptor al revés.
    await client.cancelQueries({ queryKey: SONG_PAGE })
    mark(id, visible)
    try { await show(id, visible) } catch { mark(id, !visible); setFailure(`No se pudo guardar el cambio de «${title}». Inténtalo de nuevo.`) }
    // Al terminar el último cambio se vuelve a leer lo que quedó guardado.
    saving.current -= 1
    if (saving.current === 0) void client.invalidateQueries({ queryKey: SONG_PAGE })
  }

  if (!page.data) return page.isError
    ? <><Notice tone="warn" icon="alert" role="alert" title="No se pudieron cargar los cantos">Revisa tu conexión e inténtalo de nuevo.</Notice><Button variant="quiet" onClick={() => void page.refetch()}>Reintentar</Button></>
    : <p role="status" className="m-0 text-text-2">Cargando…</p>
  const { songs } = page.data
  if (songs.length === 0) return <p className="m-0 text-text-2">«Mi iglesia» aún no tiene cantos. Agrégalos desde Canciones o ponlos en un setlist.</p>
  const shown = songs.filter((song) => fold(`${song.title} ${song.author}`).includes(fold(query)))
  return (
    <>
      <p className="m-0 text-[0.9375rem] text-text-2">La congregación ve los que están encendidos. Los que ocultes tampoco salen en las propuestas de setlist.</p>
      <TextField label="Buscar por título o autor" type="search" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} />
      <p role="status" className="m-0 text-[0.8125rem] text-text-2">{summary(songs)}</p>
      {failure && <Notice tone="warn" icon="alert" role="alert">{failure}</Notice>}
      {shown.length === 0 && <p className="m-0 text-text-2">Nada coincide con esa búsqueda.</p>}
      <ul className="m-0 grid list-none divide-y divide-line overflow-hidden rounded-lg bg-surface p-0">
        {shown.map((song) => <li key={song.id} className="px-4 py-2"><Switch checked={song.visible} onCheckedChange={(on) => void change(song.id, song.title, on)} label={song.title} description={song.pending ? 'Por registrar. Saldrá en el enlace cuando lo confirmes en «Editar canción».' : song.author || undefined} /></li>)}
      </ul>
    </>
  )
}
