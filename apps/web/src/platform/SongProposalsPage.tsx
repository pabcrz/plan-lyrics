import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useAccess } from '../access/access-api'
import { PageHeader, TopBar } from '../calendar/ChurchGate'
import { ApiError } from '../calendar/api'
import { SongSections, ViewControls } from '../lyrics/SongSections'
import { sectionNames } from '../lyrics/lyrics-model'
import { useViewPrefs } from '../lyrics/view-prefs'
import { Button, Icon, Notice, Segmented, Sheet, TextField, showToast } from '../ui'
import { useDecideProposal, useSongProposals, useSongReview, type Decision, type ProposalKind, type ReviewedSection, type ReviewedSong, type SongReview } from './song-proposals-api'

const LIST = '/propuestas-de-cantos'
const KIND: Record<ProposalKind, string> = { new: 'Canto nuevo', version: 'Cambia un canto de General', arrangement: 'Arreglo' }
const DIFFERS = { new: 'Sección nueva', text: 'Cambia la letra', chords: 'Cambian los acordes' } as const
const sentOn = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long', timeZone: 'America/Mexico_City' })

/** Marco de las dos pantallas: solo el superadministrador pasa (la API lo vuelve a comprobar). */
function OwnerOnly({ title, back, backLabel, children }: { title: string; back?: string; backLabel?: string; children: () => React.ReactNode }) {
  const access = useAccess()
  return (
    <main className="mx-auto flex min-h-dvh max-w-[480px] flex-col sm:max-w-[720px]">
      <TopBar />
      <PageHeader title={title} back={back} backLabel={backLabel} />
      <div className="grid flex-1 content-start gap-4 p-4">
        {access.isPending && <p role="status">Comprobando tu acceso…</p>}
        {access.isError && <Failure title="No se pudo comprobar tu acceso" onRetry={() => void access.refetch()} />}
        {access.data && (access.data.owner ? children() : <Notice title="Sin permiso">Revisar lo que las iglesias proponen a General lo hace el superadministrador.</Notice>)}
      </div>
    </main>
  )
}

function Failure({ title, onRetry }: { title: string; onRetry: () => void }) {
  return (
    <>
      <Notice tone="warn" icon="alert" role="alert" title={title}>Revisa tu conexión e inténtalo de nuevo.</Notice>
      <Button variant="quiet" onClick={onRetry}>Reintentar</Button>
    </>
  )
}

/** «Propuestas de cantos»: lo que las iglesias quieren pasar a General y espera una decisión. */
export function SongProposalsPage() {
  return <OwnerOnly title="Propuestas de cantos">{() => <Waiting />}</OwnerOnly>
}

function Waiting() {
  const navigate = useNavigate()
  const proposals = useSongProposals(true)
  if (proposals.isPending) return <p role="status">Cargando propuestas…</p>
  if (proposals.isError) return <Failure title="No se pudieron cargar las propuestas" onRetry={() => void proposals.refetch()} />
  if (proposals.data.length === 0) return <Notice title="No hay propuestas por revisar">Cuando una iglesia proponga un canto para General, aparecerá aquí.</Notice>
  return (
    <ul className="m-0 list-none overflow-hidden rounded-lg bg-surface p-0">
      {proposals.data.map((proposal) => (
        <li key={proposal.id} className="border-b border-line last:border-b-0">
          <button type="button" onClick={() => void navigate(`${LIST}/${encodeURIComponent(proposal.id)}`)}
            className="flex min-h-16 w-full cursor-pointer items-center gap-3 border-0 bg-transparent px-4 py-2 text-left hover:bg-surface-2">
            <span className="grid min-w-0 flex-1 gap-0.5 [overflow-wrap:anywhere]">
              <b className="text-[0.9375rem] font-semibold">{proposal.author ? `${proposal.title} · ${proposal.author}` : proposal.title}</b>
              <small className="text-[0.8125rem] text-text-2">{KIND[proposal.kind]} · {proposal.church} · {sentOn.format(new Date(proposal.sentAt))}</small>
            </span>
            <Icon name="right" className="shrink-0 text-text-3" />
          </button>
        </li>
      ))}
    </ul>
  )
}

/** Una propuesta abierta: el canto de la iglesia, en qué cambia respecto al de General, y la decisión. */
export function SongProposalPage() {
  const { proposalId = '' } = useParams()
  return <OwnerOnly title="Revisar propuesta" back={LIST} backLabel="Volver a las propuestas">{() => <Review key={proposalId} id={proposalId} />}</OwnerOnly>
}

function Review({ id }: { id: string }) {
  const review = useSongReview(id, true)
  if (review.isPending) return <p role="status">Cargando la propuesta…</p>
  if (review.isError) {
    return review.error instanceof ApiError && review.error.status === 404
      ? <Notice title="Esta propuesta ya no está por revisar">Ya se resolvió o la iglesia eliminó el canto.</Notice>
      : <Failure title="No se pudo cargar la propuesta" onRetry={() => void review.refetch()} />
  }
  return <Proposal id={id} review={review.data} reload={() => void review.refetch()} />
}

/** Los datos que cambiarían en General al reemplazarlo; lo que la versión dejó vacío se queda como está. */
function changesOf(song: ReviewedSong, original: ReviewedSong) {
  const links = (list: string[]) => list.join(' · ') || 'Sin enlaces'
  return [
    { label: 'Título', before: original.title, after: song.title },
    { label: 'Autor', before: original.author || 'Sin autor', after: song.author || original.author || 'Sin autor' },
    ...(song.sections.length || !original.sections.length ? [{ label: 'Tono base', before: original.key ?? 'Sin tono', after: song.key ?? original.key ?? 'Sin tono' }] : []),
    { label: 'BPM', before: String(original.bpm ?? 'Sin BPM'), after: String(song.bpm ?? original.bpm ?? 'Sin BPM') },
    { label: 'Enlaces', before: links(original.links), after: links(song.links.length ? song.links : original.links) },
  ].filter(({ before, after }) => before !== after)
}

/** Las secciones de General que un reemplazo quitaría. Una versión sin letra deja la que hay. */
function lostSections({ kind, song, original }: SongReview) {
  if (kind !== 'version' || !original || song.sections.length === 0) return []
  const kept = new Set(song.sections.map(({ ref }) => ref))
  const names = sectionNames(original.sections)
  return original.sections.flatMap(({ ref }, index) => (kept.has(ref) ? [] : [{ ref, name: names[index]! }]))
}

function Proposal({ id, review, reload }: { id: string; review: SongReview; reload: () => void }) {
  const { song, original, kind, church } = review
  const [prefs, setPrefs] = useViewPrefs()
  const [showing, setShowing] = useState<'song' | 'original'>('song')
  const [asking, setAsking] = useState<Decision['decision'] | null>(null)
  const shown = showing === 'original' && original ? original : song
  const changes = kind === 'version' && original ? changesOf(song, original) : []
  const lost = lostSections(review)
  return (
    <>
      <div className="grid gap-1">
        <h2 className="m-0 font-display text-2xl font-extrabold [overflow-wrap:anywhere]">{song.title}</h2>
        <p className="m-0 text-[0.9375rem] text-text-2">{[song.author, song.key && `Tono ${song.key}`, song.bpm && `${song.bpm} BPM`].filter(Boolean).join(' · ')}</p>
        <p className="m-0 text-[0.9375rem] text-text-2">{KIND[kind]}{kind === 'arrangement' && original ? ` de «${original.title}»` : ''} · {church} · {sentOn.format(new Date(review.sentAt))}</p>
      </div>
      {kind === 'version' && review.originalChanged && <Notice tone="warn" icon="alert" title="General cambió después de que se envió.">Si aceptas el reemplazo, esos cambios se pierden. Compara las dos letras antes de decidir.</Notice>}
      {lost.length > 0 && <Notice tone="warn" icon="alert" title="La propuesta no tiene todas las secciones de General.">{`Se quitan: ${lost.map(({ name }) => name).join(', ')}.`}</Notice>}
      {changes.length > 0 && (
        <section aria-label="Datos que cambian" className="grid gap-2 rounded-lg bg-surface p-4">
          {changes.map(({ label, before, after }) => (
            <p key={label} className="m-0 text-[0.9375rem] [overflow-wrap:anywhere]"><b className="font-semibold">{label}:</b> <span className="text-text-2">{before}</span> → {after}</p>
          ))}
        </section>
      )}
      {original && <Segmented label="Qué letra se ve" value={showing} onChange={setShowing} options={[{ value: 'song', label: 'Propuesta' }, { value: 'original', label: 'En General' }]} />}
      <ViewControls prefs={prefs} onChange={setPrefs} hasChords={shown.sections.some((section) => section.chordPro)} />
      {shown.sections.length > 0
        ? <SongSections lyrics={shown} prefs={prefs} label={showing === 'original' ? 'Letra en General' : 'Letra propuesta'} noteOf={(section: ReviewedSection) => section.differs ? DIFFERS[section.differs] : showing === 'original' && lost.some(({ ref }) => ref === section.ref) ? 'No está en la propuesta' : undefined} />
        : <p className="m-0 text-[0.9375rem] text-text-2">No tiene letra.</p>}
      <div className="grid gap-2">
        {kind === 'version' && <Button variant="primary" block onClick={() => setAsking('replace')}>Reemplazar el de General</Button>}
        <Button variant={kind === 'version' ? 'secondary' : 'primary'} block onClick={() => setAsking('add')}>{kind === 'version' ? 'Agregar como otra versión' : 'Agregar a General'}</Button>
        <Button variant="quiet" block onClick={() => setAsking('reject')}>Rechazar</Button>
      </div>
      {asking && <Confirm key={asking} id={id} review={review} decision={asking} onClose={() => setAsking(null)} onStale={() => { setAsking(null); reload() }} />}
    </>
  )
}

function Confirm({ id, review, decision, onClose, onStale }: { id: string; review: SongReview; decision: Decision['decision']; onClose: () => void; onStale: () => void }) {
  const navigate = useNavigate()
  const decide = useDecideProposal(id)
  const [title, setTitle] = useState(review.song.title)
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState('')
  const { song, original, church, seen, kind } = review
  const lost = decision === 'replace' ? lostSections(review) : []
  const becomesPublic = decision !== 'reject' && song.published && song.sections.length > 0 && !(decision === 'replace' && original?.published)
  const text = {
    replace: { title: `¿Reemplazar «${original?.title ?? song.title}» en General?`, action: 'Reemplazar', done: 'El canto de General quedó reemplazado',
      body: `Todas las iglesias que usan el canto de General verán este contenido; las que tienen su propia versión no cambian. ${church} volverá a usar el de General, con sus setlists y tonos personales. No se puede deshacer.` },
    add: { title: `¿Agregar «${song.title}» a General?`, action: 'Agregar a General', done: 'El canto ya está en General',
      body: `Lo verán y podrán usar todas las iglesias.${kind === 'new' ? '' : ' El original sigue como está.'} ${church} lo conserva en sus setlists. No se puede deshacer.` },
    reject: { title: `¿Rechazar «${song.title}»?`, action: 'Rechazar', done: 'Propuesta rechazada',
      body: `El canto sigue en ${church} sin cambios. Pueden volver a proponerlo.` },
  }[decision]

  async function confirm() {
    setSending(true)
    setFailure('')
    try {
      await decide(decision === 'reject' ? { decision } : decision === 'replace' ? { decision, seen } : { decision, seen, title: title.trim() })
      showToast(text.done)
      void navigate(LIST, { replace: true })
    } catch (caught) {
      const code = caught instanceof ApiError ? caught.code : ''
      if (code === 'Proposal changed' || code === 'Already resolved') {
        showToast(code === 'Proposal changed' ? 'El canto cambió mientras lo revisabas. Revísalo de nuevo.' : 'Esta propuesta ya se resolvió.')
        return onStale()
      }
      setFailure(code === 'Song exists' ? `General ya tiene un canto con ese título y autor. ${decision === 'replace' ? `Agrégalo como otra versión con otro título, o pide a ${church} que cambie el suyo.` : 'Escribe otro título.'}`
        : code === 'Both in service' ? `Un servicio de ${church} tiene los dos cantos en su setlist, así que no se pueden unir. Agrégalo como otra versión o pide que quiten uno.`
          : 'No se pudo guardar la decisión. Inténtalo de nuevo.')
      setSending(false)
    }
  }

  return (
    <Sheet open onClose={onClose} title={text.title}>
      <div className="grid gap-3">
        <p className="m-0 text-[0.9375rem] text-text-2">{text.body}</p>
        {lost.length > 0 && <p className="m-0 text-[0.9375rem] text-text-2">{`General pierde: ${lost.map(({ name }) => name).join(', ')}. Las iglesias que usan esas partes en el orden de un setlist dejarán de verlas.`}</p>}
        {becomesPublic && <p className="m-0 text-[0.9375rem] text-text-2">La letra aparecerá en el cancionero público.</p>}
        {decision === 'add' && <TextField label="Título en General" value={title} maxLength={120} autoComplete="off" onChange={(event) => setTitle(event.target.value)}
          help={kind === 'version' ? 'Necesita un título distinto del original, por ejemplo con «(acústico)».' : undefined} />}
        {failure && <Notice tone="warn" icon="alert" role="alert">{failure}</Notice>}
        <Button variant={decision === 'reject' ? 'danger' : 'primary'} block loading={sending} disabled={decision === 'add' && !title.trim()} onClick={() => void confirm()}>{text.action}</Button>
        <Button variant="quiet" block onClick={onClose}>Cancelar</Button>
      </div>
    </Sheet>
  )
}
