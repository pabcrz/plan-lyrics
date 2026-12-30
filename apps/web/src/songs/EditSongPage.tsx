import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useOutletContext, useParams } from 'react-router'
import { Button, Icon, Notice, Sheet, Switch, TextField, showToast } from '../ui'
import { ApiError, useChurch } from '../calendar/api'
import { useGoBack } from '../calendar/go-back'
import { waitingText } from '../calendar/since-opened'
import { useLeaveGuard } from '../calendar/leave-guard'
import type { Song } from '../setlist/setlist-api'
import { DuplicateSheet } from '../lyrics/DuplicateSheet'
import { canTranspose, KeyPicker, TransposeSheet } from '../lyrics/KeyPicker'
import { useTransposeSong } from '../lyrics/lyrics-api'
import { EditHeader, Editor as LyricsEditor } from '../lyrics/LyricsEditPage'
import { LyricsLoadFailure } from '../lyrics/LyricsPage'
import { SongSections } from '../lyrics/SongSections'
import { CopyNotice, ToVersion } from '../lyrics/SongVersion'
import { useLyrics } from '../lyrics/lyrics-api'
import type { Lyrics } from '../lyrics/lyrics-model'
import { useViewPrefs } from '../lyrics/view-prefs'
import { PromoteSong } from './PromoteSong'
import { ProposeSong } from './ProposeSong'
import { BPM_ERROR, LINKS_ERROR, LinksField, readBpm, readLinks, songFailureText } from './SongForm'
import { useDesktop, type PanelContext } from './SongsPage'
import { lyricsPath, useChurchSong, useDeleteSong, useLibraryAccess, useUpdateSong, type ChurchSongMark } from './songs-api'

/**
 * «Editar canción». En el teléfono es una pantalla propia: los datos de la canción y su letra para leer; la letra se edita en
 * otra pantalla. En escritorio, si quien entra puede editar la letra, todo va junto en el panel con un solo «Guardar».
 */
export function EditSongPage() {
  const { songId = '' } = useParams()
  const desktop = useDesktop()
  return desktop ? <Panel key={songId} songId={songId} /> : <SongScreen songId={songId} />
}

/** En escritorio el canto se pide por su id: al recargar no depende de la lista ni de lo que traía la ruta. */
function Panel({ songId }: { songId: string }) {
  const access = useLibraryAccess()
  const lyrics = useLyrics(songId, true)
  const mark = useChurchSong(songId)
  if (access.isPending || lyrics.isPending || mark.isPending) return <p role="status" className="p-4">{waitingText(lyrics.isPaused)}</p>
  // Al recargar la letra (tras un conflicto) el editor empieza de nuevo; título y autor viven aquí y se conservan.
  if (lyrics.data?.replacedBy) return <ToVersion id={lyrics.data.replacedBy} screen="editar" />
  if (access.data?.canCreate && lyrics.data?.canEdit) {
    const { title = '', author = '', bpm, links, visibleToCongregation } = lyrics.data
    return <Unified song={{ id: songId, title, author, bpm, links, visibleToCongregation }} mark={mark.data} lyrics={lyrics.data} loadedAt={lyrics.dataUpdatedAt} />
  }
  return <SongScreen songId={songId} />
}

/** Los datos de la canción (título, autor, tonalidad y BPM) con su letra para leer; «Editar letra y acordes» abre el editor. */
function SongScreen({ songId }: { songId: string }) {
  const query = useLyrics(songId, true)
  const mark = useChurchSong(songId)
  const goBack = useGoBack()
  const back = () => goBack(lyricsPath(songId))
  if (query.data?.replacedBy) return <ToVersion id={query.data.replacedBy} screen="editar" />
  return query.data?.canEdit
    ? (mark.isPending ? <p role="status" className="p-4">Cargando…</p> : <SongDetails key={songId} songId={songId} lyrics={query.data} mark={mark.data} back={back} />)
    : (
      <div className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col sm:max-w-[720px] lg:min-h-full lg:max-w-[480px]">
        <div className="lg:hidden"><EditHeader title="Editar canción" onBack={back} /></div>
        <main className="grid gap-4 p-4">
          {query.isPending && <p role="status" className="m-0 text-text-2">{waitingText(query.isPaused)}</p>}
          {query.isError && <LyricsLoadFailure error={query.error} onRetry={() => void query.refetch()} />}
          {query.data && <Notice title="Solo lectura">Los cantos los editan quienes administran o editan servicios en tu iglesia.</Notice>}
        </main>
      </div>
    )
}

/** Un canto que escribió quien dirige: quien edita completa sus datos y los guarda o, si el título basta, lo confirma así. */
function PendingSong({ songId, title, author, onDone }: { songId: string; title: string; author: string; onDone: () => void }) {
  const update = useUpdateSong()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  async function confirm() {
    setBusy(true); setFailure('')
    try { await update(songId, { title, author }); onDone() } catch (caught) { setFailure(songFailureText(caught)); setBusy(false) }
  }
  return (
    <Notice icon="edit" title="Canto por registrar">
      Lo escribió quien dirige porque no estaba en la biblioteca. Completa sus datos y guárdalos o, si así está bien, confírmalo.
      {failure && <p role="alert" className="m-0 mt-2">{failure}</p>}
      <div className="mt-2"><Button variant="secondary" loading={busy} onClick={() => void confirm()}>Confirmar así</Button></div>
    </Notice>
  )
}

function SongDetails({ songId, lyrics, mark, back }: { songId: string; lyrics: Lyrics; mark?: ChurchSongMark; back: () => void }) {
  const navigate = useNavigate()
  const update = useUpdateSong()
  const transposeSong = useTransposeSong(songId)
  const [asking, setAsking] = useState(false)
  const panel = useOutletContext<PanelContext | undefined>()
  const [prefs] = useViewPrefs()
  // Lo guardado empieza con lo que trae la letra y se actualiza al guardar; lo escrito es el estado de esta pantalla.
  const [saved, setSaved] = useState({ title: lyrics.title ?? '', author: lyrics.author ?? '', bpm: lyrics.bpm == null ? '' : String(lyrics.bpm), key: lyrics.key, links: lyrics.links ?? [], listed: lyrics.visibleToCongregation ?? true, visible: mark?.visible ?? true, isNew: mark?.isNew ?? false })
  const [pending, setPending] = useState(lyrics.pending ?? false)
  const [title, setTitle] = useState(saved.title)
  const [author, setAuthor] = useState(saved.author)
  const [bpm, setBpm] = useState(saved.bpm)
  const [key, setKey] = useState(saved.key)
  const [links, setLinks] = useState(saved.links)
  const [listed, setListed] = useState(saved.listed)
  const [visible, setVisible] = useState(saved.visible)
  const [isNew, setIsNew] = useState(saved.isNew)
  const [errors, setErrors] = useState<{ title?: string; bpm?: string; links?: string }>({})
  const [failure, setFailure] = useState('')
  const [same, setSame] = useState<Song['sameAs']>(null)
  const [sending, setSending] = useState(false)
  const [duplicating, setDuplicating] = useState(false)
  const [leaving, setLeaving] = useState<(() => void) | null>(null)
  const dirty = title.trim() !== saved.title || author.trim() !== saved.author || bpm.trim() !== saved.bpm || key !== saved.key || listed !== saved.listed || visible !== saved.visible || isNew !== saved.isNew || JSON.stringify(links) !== JSON.stringify(saved.links)
  const ask = useCallback((go: () => void) => setLeaving(() => go), [])
  // Dentro de la biblioteca, ella pregunta antes de salir por la navegación principal o cerrar la pestaña.
  useLeaveGuard(dirty && !panel ? ask : null)
  const setDirty = panel?.setDirty
  useEffect(() => { setDirty?.(dirty) }, [setDirty, dirty])
  useEffect(() => () => setDirty?.(false), [setDirty])
  // Lo que la iglesia oculta entra oculto a General.
  const promoted = () => { setListed(saved.visible); setSaved((now) => ({ ...now, listed: now.visible })) }
  const hasLyrics = lyrics.sections.length > 0

  function discard() {
    setTitle(saved.title); setAuthor(saved.author); setBpm(saved.bpm); setKey(saved.key); setLinks(saved.links); setListed(saved.listed); setVisible(saved.visible); setIsNew(saved.isNew); setErrors({}); setFailure('')
  }

  async function save(transpose?: boolean) {
    setAsking(false)
    const tempo = readBpm(bpm)
    const found = readLinks(links)
    const next = { title: !title.trim() ? 'Escribe el título.' : undefined, bpm: tempo === undefined ? BPM_ERROR : undefined, links: found ? undefined : LINKS_ERROR }
    setErrors(next)
    if (next.title || next.bpm || !found) return
    if (transpose === undefined && canTranspose(lyrics, saved.key, key)) return setAsking(true)
    setSending(true)
    setFailure('')
    setSame(null)
    try {
      const result = await update(songId, { title: title.trim(), author: author.trim(), bpm: tempo, ...(listed === saved.listed ? {} : { visibleToCongregation: listed }), ...(visible === saved.visible ? {} : { visible }), ...(isNew === saved.isNew ? {} : { isNew }), ...(key === saved.key || transpose ? {} : { key }), ...(JSON.stringify(found) === JSON.stringify(saved.links) ? {} : { links: found }) })
      const now = { title: title.trim(), author: author.trim(), bpm: tempo == null ? '' : String(tempo), key: transpose ? saved.key : key, links: found, listed, visible, isNew }
      setPending(false); setSaved(now); setTitle(now.title); setAuthor(now.author); setBpm(now.bpm); setLinks(now.links); setSame(result.sameAs ?? null)
      // Los acordes van aparte: si fallan, lo demás ya quedó y el tono sigue pendiente de guardar.
      if (transpose) {
        const moved = await transposeSong(key!, result.id).then(() => true, () => false)
        if (!moved) { setFailure('No se pudieron mover los acordes. El tono base no cambió; inténtalo de nuevo.'); setSending(false); return }
        setSaved({ ...now, key })
      }
      showToast('Cambios guardados')
      // Guardar un canto de General creó la versión de la iglesia: la pantalla sigue en ella.
      if (result.id !== songId) return void navigate(`/canciones/${encodeURIComponent(result.id)}/editar`, { replace: true })
    } catch (caught) {
      setFailure(caught instanceof ApiError && caught.status === 400 ? 'Revisa los datos e inténtalo de nuevo.' : songFailureText(caught))
    }
    setSending(false)
  }

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col sm:max-w-[720px] lg:min-h-full lg:max-w-[480px]">
      <div className="lg:hidden"><EditHeader title="Editar canción" onBack={() => (dirty ? ask(back) : back())} /></div>
      <main className="flex-1 pb-4">
        <form noValidate onSubmit={(event) => { event.preventDefault(); void save() }} className="grid gap-4 p-4 lg:pt-6">
          <h2 className="m-0 hidden font-display text-2xl font-extrabold lg:block">Editar canción</h2>
          {pending && <PendingSong songId={songId} title={saved.title} author={saved.author} onDone={() => setPending(false)} />}
          <TextField label="Título" value={title} maxLength={120} autoComplete="off" error={errors.title} onChange={(event) => setTitle(event.target.value)} />
          <TextField label="Autor (opcional)" value={author} maxLength={120} autoComplete="off" onChange={(event) => setAuthor(event.target.value)} />
          <TextField label="BPM (opcional)" value={bpm} inputMode="numeric" maxLength={3} autoComplete="off" placeholder="Por ejemplo, 72" error={errors.bpm}
            help={errors.bpm ? undefined : 'Pulsos por minuto: el tempo de la canción.'} onChange={(event) => setBpm(event.target.value)} />
          <KeyPicker value={key} onChange={setKey} />
          <LinksField key={saved.links.join()} saved={saved.links} value={links} error={errors.links} onChange={setLinks} />
          <Visibility lyrics={lyrics} mark={mark} listed={listed} onListed={setListed} visible={visible} onVisible={setVisible} />
          {mark?.canEdit && <Switch checked={isNew} onCheckedChange={setIsNew} label="Canto nuevo" description="Se puede proponer en un setlist solo con la anticipación que fijan los Ajustes. Quita la marca cuando deje de ser nuevo." />}
          {lyrics.makesCopy && <CopyNotice />}
          {failure && <Notice tone="warn" icon="alert" role="alert">{failure}</Notice>}
          {same && <SameSongNotice other={same} />}
        </form>

        <section aria-labelledby="song-lyrics" className="grid gap-3 border-t border-line px-4 pt-4">
          <h2 id="song-lyrics" className="m-0 font-display text-xl font-extrabold">Letra</h2>
          {hasLyrics
            ? <SongSections lyrics={lyrics} prefs={prefs} label="Letra de la canción" />
            : <p className="m-0 text-[0.9375rem] text-text-2">Aún no tiene letra. Escríbela por secciones con «Escribir letra».</p>}
        </section>

        <div className="mt-6 grid gap-2 px-4">
          <PromoteSong songId={songId} title={saved.title} lyrics={lyrics} visible={saved.visible} onDone={promoted} />
          <ProposeSong songId={songId} title={saved.title} state={lyrics.propose} />
          {hasLyrics && <Button variant="quiet" block onClick={() => setDuplicating(true)}>Duplicar como arreglo nuevo</Button>}
          {!lyrics.makesCopy && <DeleteSong song={{ id: songId, title: saved.title }} />}
        </div>
      </main>

      {/* Una sola acción a la vista: con cambios, guardarlos; sin cambios, pasar a la letra. */}
      <div className="sticky bottom-0 z-40 grid gap-1 border-t border-line bg-surface px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
        {dirty ? (
          <>
            <Button variant="primary" block loading={sending} onClick={() => void save()}>Guardar cambios</Button>
            <Button variant="quiet" block onClick={discard}>Descartar cambios</Button>
          </>
        ) : (
          <Button variant="primary" block onClick={() => void navigate(`${lyricsPath(songId)}/editar`)}>
            <Icon name="music" width={18} height={18} />{hasLyrics ? 'Editar letra y acordes' : 'Escribir letra'}
          </Button>
        )}
      </div>

      {duplicating && (
        <DuplicateSheet songId={songId} title={saved.title} ofChurch={lyrics.ofChurch} onClose={() => setDuplicating(false)}
          onCreated={(song) => { setDuplicating(false); void navigate(lyricsPath(song.id), { replace: true, state: { title: song.title, back: '/canciones' } }) }} />
      )}
      <TransposeSheet open={asking} from={saved.key} to={key} onClose={() => setAsking(false)} onChoose={(transpose) => void save(transpose)} />
      <Sheet open={leaving !== null} onClose={() => setLeaving(null)} title="¿Salir sin guardar?">
        <div className="grid gap-3">
          <p className="m-0 text-[0.9375rem] text-text-2">Tienes cambios sin guardar en esta canción. Si sales, se pierden.</p>
          <Button variant="danger" block onClick={() => { const go = leaving; setLeaving(null); discard(); go?.() }}>Descartar cambios</Button>
          <Button variant="quiet" block onClick={() => setLeaving(null)}>Seguir editando</Button>
        </div>
      </Sheet>
    </div>
  )
}

function Unified({ song, lyrics, loadedAt, mark }: { song: Song; lyrics: Lyrics; loadedAt: number; mark?: ChurchSongMark }) {
  const navigate = useNavigate()
  const update = useUpdateSong()
  const panel = useOutletContext<PanelContext | undefined>()
  const initial = { title: song.title, author: song.author, bpm: song.bpm == null ? '' : String(song.bpm), links: song.links ?? [], listed: song.visibleToCongregation ?? true, visible: mark?.visible ?? true, isNew: mark?.isNew ?? false }
  const [saved, setSaved] = useState(initial)
  const [pending, setPending] = useState(lyrics.pending ?? false)
  const [title, setTitle] = useState(initial.title)
  const [author, setAuthor] = useState(initial.author)
  const [bpm, setBpm] = useState(initial.bpm)
  const [links, setLinks] = useState(initial.links)
  const [listed, setListed] = useState(initial.listed)
  const [visible, setVisible] = useState(initial.visible)
  const [isNew, setIsNew] = useState(initial.isNew)
  const [errors, setErrors] = useState<{ title?: string; bpm?: string; links?: string }>({})
  // Lo que la iglesia oculta entra oculto a General.
  const promoted = () => { setListed(saved.visible); setSaved((now) => ({ ...now, listed: now.visible })) }
  const next = { title: title.trim(), author: author.trim(), bpm: bpm.trim(), links, listed, visible, isNew }
  return (
    <LyricsEditor key={loadedAt} songId={song.id} lyrics={lyrics} title="Letra y acordes" song={{
      dirty: next.title !== saved.title || next.author !== saved.author || next.bpm !== saved.bpm || next.listed !== saved.listed || next.visible !== saved.visible || next.isNew !== saved.isNew || JSON.stringify(links) !== JSON.stringify(saved.links),
      validate: () => {
        const found = { title: next.title ? undefined : 'Escribe el título.', bpm: readBpm(next.bpm) === undefined ? BPM_ERROR : undefined, links: readLinks(links) ? undefined : LINKS_ERROR }
        setErrors(found)
        return !found.title && !found.bpm && !found.links
      },
      save: async () => {
        try {
          const result = await update(song.id, { title: next.title, author: next.author, bpm: readBpm(next.bpm) ?? null, ...(JSON.stringify(links) === JSON.stringify(saved.links) ? {} : { links: readLinks(links) }), ...(next.listed === saved.listed ? {} : { visibleToCongregation: next.listed }), ...(next.visible === saved.visible ? {} : { visible: next.visible }), ...(next.isNew === saved.isNew ? {} : { isNew: next.isNew }) })
          setSaved(next); setPending(false)
          // Al guardar el panel se cierra, así que el aviso va en un toast y no en la pantalla.
          if (result.sameAs) showToast(`Guardado. Ya hay otra canción con ese título y autor: ${result.sameAs.title}${result.sameAs.author ? ` · ${result.sameAs.author}` : ''}.`)
          return { songId: result.id }
        } catch (caught) {
          return { failure: songFailureText(caught) }
        }
      },
      done: () => void navigate('/canciones', { replace: true }),
      onDirty: panel?.setDirty,
      fields: (
        <div className="grid gap-4 p-4 lg:pt-6">
          <h2 className="m-0 font-display text-xl font-extrabold">Editar canción</h2>
          {pending && <PendingSong songId={song.id} title={saved.title} author={saved.author} onDone={() => setPending(false)} />}
          <TextField label="Título" value={title} maxLength={120} autoComplete="off" error={errors.title} onChange={(event) => setTitle(event.target.value)} />
          <div className="grid grid-cols-[1fr_8rem] items-start gap-3">
            <TextField label="Autor (opcional)" value={author} maxLength={120} autoComplete="off" onChange={(event) => setAuthor(event.target.value)} />
            <TextField label="BPM (opcional)" value={bpm} inputMode="numeric" maxLength={3} autoComplete="off" placeholder="72" error={errors.bpm} onChange={(event) => setBpm(event.target.value)} />
          </div>
          <LinksField key={saved.links.join()} saved={saved.links} value={links} error={errors.links} onChange={setLinks} />
          <Visibility lyrics={lyrics} mark={mark} listed={listed} onListed={setListed} visible={visible} onVisible={setVisible} />
          {mark?.canEdit && <Switch checked={isNew} onCheckedChange={setIsNew} label="Canto nuevo" description="Se puede proponer en un setlist solo con la anticipación que fijan los Ajustes. Quita la marca cuando deje de ser nuevo." />}
        </div>
      ),
      footer: lyrics.makesCopy ? null : <div className="grid gap-2"><PromoteSong songId={song.id} title={saved.title} lyrics={lyrics} visible={saved.visible} onDone={promoted} /><ProposeSong songId={song.id} title={saved.title} state={lyrics.propose} /><DeleteSong song={song} /></div>,
    }} />
  )
}

/** Dónde se ve el canto: la lista general la decide quien edita General; la de la iglesia, cada iglesia para sus cantos. */
function Visibility({ lyrics, mark, listed, onListed, visible, onVisible }: { lyrics: Lyrics; mark?: ChurchSongMark; listed: boolean; onListed: (on: boolean) => void; visible: boolean; onVisible: (on: boolean) => void }) {
  const church = useChurch()
  return (
    <>
      {mark?.canEdit && mark.inChurch && <Switch checked={visible} onCheckedChange={onVisible} label={`Visible para la congregación de ${church.data?.name ?? 'tu iglesia'}`} description="Aparece en el enlace público de cantos de tu iglesia y en las propuestas de setlist." />}
      {!lyrics.ofChurch && !lyrics.makesCopy && <Switch checked={listed} onCheckedChange={onListed} label="Visible en la lista general" description="Aparece en la lista pública de cantos para todas las iglesias." />}
    </>
  )
}

/** Aviso tras guardar: otra canción tiene el mismo título y autor. Guardar nunca se bloquea por eso; esto solo ayuda a decidir si son la misma. */
function SameSongNotice({ other }: { other: NonNullable<Song['sameAs']> }) {
  return (
    <Notice tone="info" icon="alert" title="Guardado. Hay otra canción igual">
      <Link to={`/canciones/${encodeURIComponent(other.id)}/editar`} className="font-semibold text-accent underline">{other.author ? `${other.title} · ${other.author}` : other.title}</Link>
      {' '}tiene el mismo título y autor. Si es la misma, puedes eliminar una de las dos.
    </Notice>
  )
}

/** Elimina una canción que ya no se canta, con su letra (no una que está en un setlist), tras confirmar. */
function DeleteSong({ song }: { song: Pick<Song, 'id' | 'title'> }) {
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
