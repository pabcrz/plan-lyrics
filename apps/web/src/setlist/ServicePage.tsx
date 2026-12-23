import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { cx } from '../ui/cx'
import { Button, Icon, Notice, Sheet, StatusChip, Toast, format12h, from24h } from '../ui'
import { AppShell } from '../calendar/AppShell'
import { ChurchGate } from '../calendar/ChurchGate'
import { ApiError, useApiFetch, useServices, useSwitchChurch, type AgendaService } from '../calendar/api'
import { getActiveChurch } from '../calendar/active-church'
import { ServiceNotice } from '../notices/ServiceNotice'
import { formatSavedAt, monthOf, todayIn } from '../calendar/dates'
import { People } from '../calendar/People'
import type { Church, Service } from '../calendar/model'
import { NO_TOPIC, serviceSummary } from '../calendar/service-summary'
import { longDayTitle, specialName } from '../calendar/service-title'
import { saveService } from '../offline-cache'
import { useOnline } from '../pwa'
import { PreachingSection } from '../calendar/PreachingSection'
import { ServiceParticipations } from '../calendar/ServiceParticipations'
import { AddSheet, EditSheet } from './SetlistSheets'
import { FloatingMetronome } from './MetronomePanel'
import { EditServiceSheet } from './EditServiceSheet'
import { ShareAlabanza } from '../share/LinkSheets'
import { ProposalSheet } from '../proposal/ProposalSheet'
import { PendingProposal } from '../proposal/PendingProposal'
import { moveItem, useDragReorder, type Rect } from './reorder'
import { entryBlocks, entryLabel, entryLinks, songCount, useSetlist, useSetlistActions, type Block, type Entry, type NewEntry, type Setlist } from './setlist-api'

const shareLink = 'inline-flex min-h-touch items-center gap-1.5 rounded-md px-3 font-semibold text-accent no-underline hover:bg-accent-soft'
const slotText = { SINGLE: '', MORNING: ' · Mañana', AFTERNOON: ' · Tarde' } as const

/** Texto de un fallo al cambiar el setlist; el servidor decide siempre permisos, duplicados y versión. */
export function failureText(error: unknown) {
  const status = error instanceof ApiError ? error.status : 0
  const code = error instanceof ApiError ? error.code : ''
  if (status === 403) return 'No tienes permiso para cambiar el setlist.'
  if (code === 'Setlist changed') return 'El setlist cambió mientras lo ordenabas. Se actualizó con la versión más reciente.'
  if (code === 'Song already in setlist') return 'Esa canción ya está en el setlist.'
  if (code === 'Setlist full') return 'El setlist llegó al máximo de 100 elementos.'
  if (code === 'Song repeat rule') return 'Esa canción no puede repetirse todavía según la regla de la iglesia. Elige otra.'
  if (status === 404) return 'Ese elemento ya no existe. Se actualizó la lista.'
  return 'No se pudo guardar el cambio. Inténtalo de nuevo.'
}

export function ServicePage() {
  // Un aviso abre el servicio de la iglesia que lo mandó, que puede no ser la que está elegida.
  const [params, setParams] = useSearchParams()
  const from = params.get('iglesia')
  const switchTo = useSwitchChurch()
  useEffect(() => {
    if (!from) return
    if (from !== getActiveChurch()) switchTo(from)
    setParams({}, { replace: true })
  }, [from, switchTo, setParams])
  // Cada servicio arranca en lectura: la edición no se arrastra de uno a otro.
  const { serviceId } = useParams()
  return <ChurchGate>{(church) => <Screen key={serviceId} church={church} />}</ChurchGate>
}


type CopyState = 'idle' | 'saving' | 'saved' | 'failed'

/** Descarga este servicio para usarlo sin conexión, solo cuando la persona lo pide: nada se descarga solo. */
// El estado vive en la pantalla: así no se pierde al cerrar «Compartir».
function OfflineCopy({ serviceId, church, preaching, state, setState }: { serviceId: string; church?: string; preaching: boolean; state: CopyState; setState: (state: CopyState) => void }) {
  const client = useQueryClient()
  const api = useApiFetch()
  const online = useOnline()
  const at = client.getQueryState(['setlist', serviceId])?.dataUpdatedAt
  const download = async () => {
    setState('saving')
    setState(await saveService(client, api, { id: serviceId, church, preaching }) ? 'saved' : 'failed')
  }
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Button variant="quiet" disabled={!online} loading={state === 'saving'} onClick={() => void download()}>
        <Icon name="download" width={16} height={16} />{state === 'saved' ? 'Actualizar copia' : 'Disponible sin conexión'}
      </Button>
      <p role="status" className="m-0 text-[0.8125rem] text-text-2">
        {state === 'saving' ? 'Descargando…' : state === 'failed' ? 'No se pudo descargar todo. Revisa tu conexión e inténtalo de nuevo.' : state === 'saved' && at ? `Guardado · ${formatSavedAt(at)}` : ''}
      </p>
    </div>
  )
}

/** Pantalla del servicio: datos, setlist, participaciones y predicación juntos; qué se puede cambiar lo decide el servidor. */
function Screen({ church }: { church: Church }) {
  const { serviceId = '' } = useParams()
  const navigate = useNavigate()
  const query = useSetlist(serviceId)
  const month = query.data ? monthOf(query.data.service.date) : ''
  // La dirección y lo demás del servicio vienen de la lista del mes (no hay lectura de un servicio suelto).
  // Sin red, un servicio de otra iglesia no está en esa lista: se toma de la agenda guardada.
  const listed = useServices(month ? [month] : []).services.find((item) => item.id === serviceId)
  const agendaItem = useQueryClient().getQueryData<AgendaService[]>(['agenda'])?.find((item) => item.id === serviceId)
  const service = listed ?? agendaItem
  const other = agendaItem && agendaItem.churchId !== church.id ? agendaItem : undefined
  const missing = query.error instanceof ApiError && query.error.status === 404
  // Si la iglesia activa ya no tiene el servicio, no se muestra lo guardado de antes.
  const setlist = missing ? undefined : query.data
  const [editing, setEditing] = useState(false)
  const [proposing, setProposing] = useState(false)
  const [saved, setSaved] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [copy, setCopy] = useState<CopyState>('idle')
  // Quien edita ve el servicio en lectura; «Editar» abre las herramientas y «Terminar» las cierra.
  const [edit, setEdit] = useState(false)
  const editable = Boolean(setlist?.canEdit) && edit
  // Un integrante solo ve la parte en la que participa.
  const { praise, preaching } = setlist?.access ?? { praise: true, preaching: true }
  // En un borrador un integrante ve quién está, no lo que todavía se prepara.
  const pending = Boolean(setlist && !setlist.canEdit && setlist.service.status === 'DRAFT')
  const back = setlist && monthOf(setlist.service.date) !== monthOf(todayIn()) ? `/?mes=${monthOf(setlist.service.date)}` : '/'

  // Un servicio cancelado o de otra iglesia no se comparte desde aquí; un enlace de una fecha pasada o de un borrador lo rechaza la API (los borradores solo entran en el enlace de predicación).
  const shareable = Boolean(setlist?.canEdit && setlist.service.status !== 'CANCELLED' && !other)
  const canPropose = Boolean(setlist?.canEdit && setlist.service.status !== 'CANCELLED' && !other)
  // Ya publicado y con cantos, la propuesta deja de ser un paso: se vuelve a habilitar desde «Editar servicio».
  const listClosed = Boolean(setlist && setlist.service.status !== 'DRAFT' && setlist.entries.some((entry) => entry.kind === 'SONG'))

  // Quien puede compartir la encuentra dentro de «Compartir»; los demás, a la vista.
  const offlineCopy = <OfflineCopy serviceId={serviceId} church={other?.churchId} preaching={other ? Boolean(other.preaching) : church.usesPreaching} state={copy} setState={setCopy} />

  return (
    <AppShell church={church} current="home" wide>
      <main className="grid flex-1 content-start gap-4 p-4 lg:px-6">
        <Link to={back} className="flex min-h-11 w-fit items-center gap-1 font-semibold text-accent no-underline hover:underline lg:hidden"><Icon name="right" className="-scale-x-100" />Inicio</Link>
        {query.isPending && <p role="status" className="m-0 text-text-2">Cargando el servicio…</p>}
        {missing && <Notice title="No encontramos este servicio">No existe en tu iglesia o ya no está disponible.</Notice>}
        {query.isError && !missing && !setlist && (
          <>
            <Notice tone="warn" icon="alert" role="alert" title="No se pudo cargar el servicio">Revisa tu conexión e inténtalo de nuevo.</Notice>
            <Button variant="secondary" onClick={() => void query.refetch()}>Reintentar</Button>
          </>
        )}
        {setlist && (
          <>
            <header className="grid justify-items-start gap-3">
              <div className="grid w-full justify-items-start gap-3 rounded-lg bg-surface p-5 shadow-2">
                {setlist.service.status === 'CANCELLED' && <StatusChip status="cancelled" />}
                {setlist.service.status === 'DRAFT' && <StatusChip status="draft" />}
                {other && <p className="m-0 text-sm font-semibold text-accent">Servicio de {other.churchName}</p>}
                <Heading setlist={setlist} service={service} usesPreaching={other ? Boolean(other.preaching) : church.usesPreaching} onAssign={editable ? () => setEditing(true) : undefined} />
              </div>
              {setlist.canEdit && setlist.service.status !== 'CANCELLED' && !other && <PendingProposal serviceId={serviceId} onReview={() => setProposing(true)} />}
              {editable && setlist.service.status !== 'CANCELLED' && !other && <ServiceNotice key={serviceId} serviceId={serviceId} churchId={church.id} draft={setlist.service.status === 'DRAFT'} />}
              {saved && <p role="status" className="m-0 text-[0.8125rem] font-medium text-pub-fg">Servicio actualizado</p>}
              <div className="flex flex-wrap items-center gap-x-1">
                {setlist.canEdit && (edit
                  ? <Button variant="primary" onClick={() => setEdit(false)}>Terminar</Button>
                  : <Button variant="secondary" onClick={() => setEdit(true)}><Icon name="edit" width={16} height={16} />Editar</Button>)}
                {shareable && <Button variant="quiet" onClick={() => setSharing(true)}><Icon name="share" width={16} height={16} />Compartir</Button>}
                {editable && <Button variant="quiet" onClick={() => setEditing(true)}><Icon name="edit" width={16} height={16} />Editar servicio</Button>}
                {editable && canPropose && !listClosed && <Button variant="quiet" onClick={() => setProposing(true)}><Icon name="link" width={16} height={16} />Propuesta del director</Button>}
                {!shareable && offlineCopy}
              </div>
            </header>
            <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
              {pending ? <Pending title="Setlist pendiente">Se verá cuando se publique el servicio.</Pending>
                : praise && <SetlistSection key={serviceId} setlist={setlist} editable={editable} onPrepare={setlist.canEdit && !edit ? () => setEdit(true) : undefined} />}
              {service && (
                <div className="grid gap-6">
                  <div><ServiceParticipations service={service} canEdit={editable} /></div>
                  {/* En lectura, quien edita ya ve en la cabecera quién predica y el tema. */}
                  {preaching && (editable || !setlist.canEdit) && (other ? Boolean(other.preaching) : church.usesPreaching) && <div><PreachingSection service={service} canEdit={editable} /></div>}
                  {!preaching && pending && church.usesPreaching && <Pending title="Predicación sin detalles">La ven quien predica y quienes editan.</Pending>}
                </div>
              )}
            </div>
            {praise && <ServiceMetronome entries={setlist.entries} />}
            <Sheet open={sharing} onClose={() => setSharing(false)} title="Compartir">
              {sharing && (
                <div className="grid gap-3">
                  {setlist.service.status === 'DRAFT'
                    ? <p className="m-0 text-text-2">El enlace de alabanza estará disponible cuando publiques el servicio.</p>
                    : setlist.service.date >= todayIn() && <ShareAlabanza serviceId={serviceId} onDone={() => setSharing(false)} />}
                  <div className="grid justify-items-start gap-1 border-t border-line pt-2">
                  <Link to={`/compartir/documento/imagen?servicio=${encodeURIComponent(serviceId)}`} className={shareLink}><Icon name="image" width={16} height={16} />Exportar imagen</Link>
                  {offlineCopy}
                  </div>
                </div>
              )}
            </Sheet>
            {proposing && <ProposalSheet serviceId={serviceId} onClose={() => setProposing(false)} />}
            {editing && (
              <EditServiceSheet church={church} service={setlist.service} directorId={service?.director?.id} onClose={() => setEditing(false)}
                onPropose={canPropose && listClosed ? () => { setEditing(false); setProposing(true) } : undefined}
                onSaved={() => { setEditing(false); setSaved(true) }} onDeleted={() => void navigate('/', { replace: true })} />
            )}
          </>
        )}
      </main>
    </AppShell>
  )
}

/**
 * Nombre especial o tema (según lo que le toca a quien mira), la fecha una sola vez y quién hace qué. Mientras llega la lista
 * del mes no hay datos de personas ni de predicación: solo el nombre especial o la fecha.
 */
function Heading({ setlist, service, usesPreaching, onAssign }: { setlist: Setlist; service?: Service; usesPreaching: boolean; onAssign?: () => void }) {
  const { title, date, time, slot } = setlist.service
  // Quien edita ve todo; a un integrante la API le dice qué parte es suya (`access`).
  const summary = service && serviceSummary({ ...service, title, status: setlist.service.status, access: setlist.access }, usesPreaching)
  const day = longDayTitle(date)
  const headline = (summary ? summary.headline : specialName(title)) || day
  return (
    <>
      <div className="grid gap-1">
        <h1 className={cx('m-0 font-display text-[1.75rem] leading-tight font-extrabold [overflow-wrap:anywhere]', headline === NO_TOPIC && 'text-text-2')}>{headline}</h1>
        {summary?.topic && <p className="m-0 text-lg text-text-2 [overflow-wrap:anywhere]">{summary.topic}</p>}
        {headline !== day && <p className="m-0 text-text-2">{day}</p>}
        <p className="m-0 flex items-center gap-1.5 text-text-2">
          <Icon name="clock" width={15} height={15} />
          <span className="tabular-nums">{time ? format12h(from24h(time)) : 'Sin hora fija'}{slotText[slot]}</span>
        </p>
      </div>
      {summary && summary.people.length > 0 && (
        <div className="grid w-full justify-items-start gap-1 border-t border-line pt-3 [overflow-wrap:anywhere]">
          <div className="w-full"><People people={summary.people} /></div>
          {onAssign && !service.director && <Button variant="secondary" onClick={onAssign}>Asignar director</Button>}
        </div>
      )}
    </>
  )
}

function Pending({ title, children }: { title: string; children: string }) {
  return (
    <div className="grid content-start gap-1 rounded-lg bg-surface p-4">
      <p className="m-0 font-bold">{title}</p>
      <p className="m-0 text-[0.9375rem] text-text-2">{children}</p>
    </div>
  )
}

type Sheet = { kind: 'add'; moment?: Entry } | { kind: 'edit'; id: string } | null
type Undo = { message: string; restore?: () => void }

/** Con mouse o trackpad no hay un dedo que se desplace por la lista, así que las asas pueden estar siempre. */
const hasPrecisePointer = () => window.matchMedia?.('(hover: hover) and (pointer: fine)').matches ?? false

function SetlistSection({ setlist, editable: canEdit, onPrepare }: { setlist: Setlist; editable: boolean; onPrepare?: () => void }) {
  const { service, entries, canCreateSongs } = setlist
  const actions = useSetlistActions(service.id)
  const navigate = useNavigate()
  const location = useLocation()
  const [sheet, setSheet] = useState<Sheet>(null)
  const [notice, setNotice] = useState<Undo | null>(null)
  const [failure, setFailure] = useState('')
  const [announcement, setAnnouncement] = useState('')
  // Con el dedo, las asas solo existen en el modo «Reordenar»: así un desplazamiento por la lista no mueve nada sin querer.
  const [precise] = useState(hasPrecisePointer)
  const [ordering, setOrdering] = useState(false)
  const sortable = canEdit && entries.length > 1
  const sorting = sortable && (precise || ordering)
  const focusAfterMove = useRef<string | null>(null)
  const rows = useRef(new Map<string, HTMLElement>())
  const grips = useRef(new Map<string, HTMLElement>())

  const songs = entries.filter((entry) => entry.kind === 'SONG').length
  const moments = entries.length - songs
  const summary = entries.length === 0 ? '' : `${songs} ${songs === 1 ? 'canción' : 'canciones'} · ${moments} ${moments === 1 ? 'momento' : 'momentos'}`

  async function perform<T>(action: () => Promise<T>): Promise<T | undefined> {
    setFailure('')
    try {
      return await action()
    } catch (caught) {
      setFailure(failureText(caught))
      if (caught instanceof ApiError && (caught.status === 404 || caught.code === 'Song already in setlist')) void actions.reload()
      return undefined
    }
  }

  const blocks = entryBlocks(entries)
  // Los cantos se numeran de corrido en todo el setlist; los momentos no llevan número.
  const numbers = new Map(entries.filter((entry) => entry.kind === 'SONG').map((entry, index) => [entry.id, index + 1]))
  const rectOf = (id: string): Rect => {
    const box = rows.current.get(id)?.getBoundingClientRect()
    return { top: (box?.top ?? 0) + window.scrollY, height: box?.height ?? 0 }
  }

  /** Envía el nuevo orden plano; cada bloque va entero, así que mover nunca cambia a qué momento pertenece un canto. */
  function reorder(next: Block<Entry>[], moved: Entry, to: number, count: number) {
    setAnnouncement(`${entryLabel(moved)}, posición ${to + 1} de ${count}`)
    focusAfterMove.current = moved.id
    void perform(() => actions.reorder(next.flatMap((item) => [item.head, ...item.songs]).map((entry) => entry.id)))
  }

  const { drag, gripProps, rowStyle } = useDragReorder({
    count: blocks.length,
    rowRects: () => blocks.map((item) => rectOf(item.head.id)),
    onMove: (from, to) => reorder(moveItem(blocks, from, to), blocks[from].head, to, blocks.length),
  })
  const moveInside = (item: Block<Entry>) => (from: number, to: number) =>
    reorder(blocks.map((other) => (other === item ? { head: item.head, songs: moveItem(item.songs, from, to) } : other)), item.songs[from], to, item.songs.length)

  const rowRef = (id: string) => (node: HTMLElement | null) => { if (node) rows.current.set(id, node); else rows.current.delete(id) }
  const gripRef = (id: string) => (node: HTMLElement | null) => { if (node) grips.current.set(id, node); else grips.current.delete(id) }

  /** Una fila de canto: arriba el título y el tono; abajo el autor, el BPM y lo demás. */
  // En lectura, tocar un canto abre su pantalla (letra y tono) en vez de la hoja de edición.
  const openSong = (entry: Entry) => navigate(`/canciones/${encodeURIComponent(entry.song!.id)}/letra`, {
    state: { title: entry.song!.title, back: location.pathname, key: entry.key ?? undefined, order: entry.order ?? undefined, link: entry.link ?? undefined, serviceId: service.id, entryId: entry.id, canEditService: setlist.canEdit },
  })
  const songRow = (entry: Entry, position: SongRowPosition) => {
    const links = entryLinks(entry)
    const origin = [...new Set(links.map((item) => item.origin))].join(', ')
    const label = entryLabel(entry)
    return (
      <li key={entry.id} ref={rowRef(entry.id)} style={position.style}
        className={cx('relative grid items-center gap-1 transition-transform duration-(--t-fast) ease-out',
          position.loose ? `mb-5 ml-7 rounded-lg last:mb-0 ${line} before:top-9 before:-bottom-[50px] before:-left-[22px] after:top-[27px] after:-left-7 ${dot(true)}` : 'border-b border-line last:border-b-0',
          sorting ? 'grid-cols-[1fr_44px] pr-1' : 'grid-cols-1', position.dragging ? 'z-10 bg-accent-soft shadow-2' : 'bg-surface hover:bg-surface-2')}>
        <button type="button" onClick={() => (canEdit || !entry.song ? setSheet({ kind: 'edit', id: entry.id }) : openSong(entry))} aria-label={`${canEdit ? 'Editar' : 'Ver'} ${label}`}
          className={cx('grid min-h-[68px] w-full min-w-0 cursor-pointer grid-cols-[28px_1fr] items-center gap-3 rounded-lg border-0 bg-transparent py-2 pl-3 text-left', sorting ? 'pr-2' : 'pr-5')}>
          {/* El número va dentro: el botón es toda la fila, así que presionar y soltar caen en el mismo sitio. */}
          <span className="text-center text-[0.8125rem] text-text-3 tabular-nums">{numbers.get(entry.id)}</span>
          <span className="block min-w-0">
            <span className="flex items-start gap-2">
              <b className="min-w-0 flex-1 text-[0.9375rem] leading-tight font-semibold [overflow-wrap:anywhere]">{label}</b>
              {entry.key ?? entry.song?.key ? <span className="-mb-4 grid h-9 w-11 flex-none place-items-center rounded-md bg-accent-soft font-display text-base font-extrabold text-accent-soft-text">{entry.key ?? entry.song?.key}</span> : <span className="flex-none text-[0.8125rem] text-text-3">Sin tonalidad</span>}
            </span>
            <small className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] text-text-2">
              {entry.song?.author && <span>{entry.song.author}</span>}
              {entry.song?.bpm != null && <span className="tabular-nums">{entry.song.bpm} BPM</span>}
              {entry.order && <span className="font-medium text-accent">Orden propio</span>}
              {origin && canEdit && <span className="inline-flex items-center gap-1"><Icon name="link" width={13} height={13} />{origin}</span>}
            </small>
          </span>
        </button>
        {sorting && <Grip label={label} index={position.index} count={position.count} gripRef={gripRef(entry.id)} props={position.grip} />}
        {!canEdit && links.length > 0 && (
          <div className="col-span-full flex flex-wrap gap-x-4 pb-2 pl-[52px]">
            {links.map(({ url, origin: from }) => (
              <a key={url} href={url} target="_blank" rel="noopener noreferrer" aria-label={`Abrir en ${from}`} className="inline-flex min-h-touch items-center gap-1.5 text-[0.8125rem] font-semibold text-accent underline">
                <Icon name="link" width={13} height={13} />{from}
              </a>
            ))}
          </div>
        )}
      </li>
    )
  }

  // Tras mover una fila, el foco vuelve a su asa (el elemento puede haberse recolocado en el DOM).
  useEffect(() => {
    if (!focusAfterMove.current) return
    grips.current.get(focusAfterMove.current)?.focus()
    focusAfterMove.current = null
  }, [entries])

  async function addEntry(entry: NewEntry, label: string, feminine: boolean) {
    const saved = await perform(() => actions.add(entry))
    if (!saved) return false
    setSheet(null)
    setNotice({ message: `«${label}» ${feminine ? 'agregada' : 'agregado'}` })
    return true
  }

  async function removeEntry(entry: Entry, index: number) {
    setSheet(null)
    const saved = await perform(() => actions.remove(entry.id))
    if (!saved) return
    const children = entries.filter((child) => child.momentId === entry.id).map((child) => child.id)
    const restore: NewEntry = entry.song ? { songId: entry.song.id, key: entry.key, link: entry.link, ...(entry.order ? { order: entry.order } : {}), position: index, ...(entry.momentId ? { momentId: entry.momentId } : {}) } : { moment: entry.moment ?? '', position: index }
    // Deshacer deja todo como estaba: el canto de un momento entra al final de su bloque y luego vuelve a su lugar;
    // el momento vuelve a adoptar los cantos que tenía (en su orden, así quedan contiguos tras él).
    const undo = async () => {
      const added = await actions.add(restore)
      const id = added.entries.find((item) => !saved.entries.some((old) => old.id === item.id))?.id
      if (!id) return
      for (const child of children) await actions.edit(child, { momentId: id })
      const ids = added.entries.map((item) => item.id)
      if (entry.song && ids.indexOf(id) !== index) await actions.reorder(moveItem(ids, ids.indexOf(id), index))
    }
    setNotice({ message: `«${entryLabel(entry)}» quitado`, restore: () => void perform(undo) })
  }

  const editing = sheet?.kind === 'edit' ? entries.find((entry) => entry.id === sheet.id) : undefined

  return (
    <section aria-labelledby="setlist-title" className="grid content-start gap-3">
      <div className="flex items-center gap-3">
        <h2 id="setlist-title" className="m-0 flex-1 font-display text-xl leading-tight font-extrabold">
          Setlist<small aria-live="polite" className="block font-sans text-[0.8125rem] font-normal text-text-3">{summary}</small>
        </h2>
        {sortable && !precise && <Button variant={sorting ? 'primary' : 'quiet'} aria-pressed={sorting} onClick={() => setOrdering(!ordering)}>{sorting ? 'Listo' : 'Reordenar'}</Button>}
      </div>
      {entries.length > 0 && (
        <Link to={`/servicios/${encodeURIComponent(service.id)}/en-vivo`} className="flex min-h-14 items-center justify-center gap-2 rounded-full bg-accent font-extrabold text-on-accent no-underline hover:bg-accent-hover">
          <Icon name="music" width={18} height={18} />Modo en vivo
        </Link>
      )}
      <p role="status" aria-live="assertive" className="sr-only">{announcement}</p>
      {failure && <Notice tone="warn" icon="alert" role="alert">{failure}</Notice>}

        {entries.length === 0 ? (
          <div className="grid gap-1 text-[0.9375rem]">
            <p className="m-0 font-bold">El setlist está vacío</p>
            <p className="m-0">{canEdit || onPrepare ? 'Agrega canciones de la biblioteca y los momentos del servicio, en el orden en que ocurren.' : 'Quien edita los servicios todavía no lo ha preparado.'}</p>
            {onPrepare && <Button variant="secondary" className="mt-2 w-fit" onClick={onPrepare}>Preparar setlist</Button>}
          </div>
        ) : (
          <>
            <ul aria-label="Setlist" className="m-0 list-none p-0">
              {blocks.map((item, index) => item.head.kind === 'SONG'
                ? songRow(item.head, { index, count: blocks.length, dragging: drag?.from === index, style: rowStyle(index), grip: gripProps(index), loose: true })
                : (
                  <MomentBlock key={item.head.id} block={item} canEdit={canEdit} dragging={drag?.from === index} style={rowStyle(index)} rowRef={rowRef(item.head.id)}
                    sorting={sorting} grip={sorting && <Grip label={entryLabel(item.head)} index={index} count={blocks.length} gripRef={gripRef(item.head.id)} props={gripProps(index)} />}
                    rectOf={rectOf} onOpen={() => setSheet({ kind: 'edit', id: item.head.id })} onAdd={() => setSheet({ kind: 'add', moment: item.head })}
                    onMove={moveInside(item)} songRow={songRow} />
                ))}
            </ul>
            {sorting && !precise && <p className="m-0 text-[0.8125rem] text-text-3">Arrastra el asa para reordenar. Con teclado, usa las flechas arriba y abajo sobre el asa.</p>}
          </>
        )}
      {canEdit && (
        <button type="button" onClick={() => setSheet({ kind: 'add' })}
          className="mt-2 flex min-h-touch-lg cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed border-line-strong bg-transparent font-bold text-accent hover:bg-accent-soft">
          <Icon name="plus" width={18} height={18} />Agregar canto o momento
        </button>
      )}
      {canEdit && <InternalNotice />}
      {notice && (
        <div className="fixed inset-x-0 bottom-24 z-40 mx-auto max-w-[480px] sm:max-w-[720px] px-4">
          <Toast message={notice.message} onUndo={notice.restore} onDismiss={() => setNotice(null)} />
        </div>
      )}
      {sheet?.kind === 'add' && (
        <AddSheet serviceId={service.id} entries={entries} canCreateSongs={canCreateSongs} onClose={() => setSheet(null)} createSong={actions.createSong} moment={sheet.moment?.moment ?? undefined}
          onAddSong={(song) => addEntry({ songId: song.id, ...(sheet.moment ? { momentId: sheet.moment.id } : {}) }, song.title, true)} onAddMoment={(name) => addEntry({ moment: name }, name, false)} />
      )}
      {editing && (
        <EditSheet entry={editing} canEdit={canEdit} canEditSong={canCreateSongs} moments={entries.filter((entry) => entry.kind === 'MOMENT')}
          songsInMoment={entries.filter((entry) => entry.momentId === editing.id).length} onClose={() => setSheet(null)} onRemove={() => void removeEntry(editing, entries.indexOf(editing))}
          onSave={async (patch) => { if (await perform(() => actions.edit(editing.id, patch))) setSheet(null) }} />
      )}
    </section>
  )
}

/** El metrónomo del servicio: uno solo, fijo abajo. Arranca con la primera canción; el panel deja elegir otra (sin BPM conserva el tempo anterior). */
function ServiceMetronome({ entries }: { entries: Entry[] }) {
  const songs = entries.flatMap((entry) => (entry.song ? [{ id: entry.id, title: entry.song.title, bpm: entry.song.bpm }] : []))
  const [picked, setPicked] = useState('')
  if (songs.length === 0) return null
  const song = songs.find((item) => item.id === picked) ?? songs[0]
  return <FloatingMetronome song={song} songs={songs} onPick={setPicked} className="bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] lg:bottom-6" />
}

type GripProps = ReturnType<ReturnType<typeof useDragReorder>['gripProps']>

/** Asa para arrastrar o mover con flechas; se mueve dentro de su nivel (suelto o dentro de su momento). */
function Grip({ label, index, count, gripRef, props }: { label: string; index: number; count: number; gripRef: (node: HTMLElement | null) => void; props: GripProps }) {
  return (
    <button type="button" ref={gripRef} {...props} aria-label={`Mover ${label}. Posición ${index + 1} de ${count}. Usa las flechas arriba y abajo.`}
      className="relative z-10 grid min-h-14 w-11 cursor-grab touch-none place-items-center rounded-md border-0 bg-transparent text-text-3 hover:bg-surface-2 hover:text-text">
      <Icon name="grip" />
    </button>
  )
}

type SongRowPosition = { index: number; count: number; dragging: boolean; style?: CSSProperties; grip: GripProps; /** Canto sin momento: lleva su propia tarjeta sobre la línea. */ loose?: boolean }

/* El culto es una secuencia: una línea une, en orden, los momentos y los cantos sueltos. El punto va hueco si el momento no tiene cantos. */
const line = "before:absolute before:w-0.5 before:bg-line-strong before:content-[''] last:before:hidden after:absolute after:size-3.5 after:rounded-full after:content-['']"
const dot = (filled: boolean) => (filled ? 'after:bg-accent' : 'after:border-[3px] after:border-line-strong after:bg-bg')

/** Un momento con sus cantos: se arrastra entero, y sus cantos se reordenan solo dentro de él. */
function MomentBlock({ block, canEdit, sorting, dragging, style, rowRef, grip, rectOf, onOpen, onAdd, onMove, songRow }: {
  block: Block<Entry>; canEdit: boolean; sorting: boolean; dragging: boolean; style?: CSSProperties; rowRef: (node: HTMLElement | null) => void; grip: ReactNode
  rectOf: (id: string) => Rect; onOpen: () => void; onAdd: () => void; onMove: (from: number, to: number) => void
  songRow: (entry: Entry, position: SongRowPosition) => ReactNode
}) {
  const name = entryLabel(block.head)
  const inner = useDragReorder({
    count: block.songs.length,
    rowRects: () => block.songs.map((entry) => rectOf(entry.id)),
    onMove,
  })
  return (
    <li ref={rowRef} style={style} className={cx(`relative mb-5 pl-7 transition-transform duration-(--t-fast) ease-out last:mb-0 ${line} before:top-7 before:-bottom-[50px] before:left-1.5 after:top-[15px] after:left-0`, dot(block.songs.length > 0), dragging && 'z-10 rounded-lg bg-accent-soft shadow-2')}>
      <div className={`grid min-h-11 items-center gap-1 ${sorting ? 'grid-cols-[1fr_44px]' : 'grid-cols-1'}`}>
        <button type="button" onClick={onOpen} aria-label={`${canEdit ? 'Editar' : 'Ver'} ${name}`}
          className="flex min-h-11 w-full min-w-0 cursor-pointer items-center justify-between gap-3 rounded-md border-0 bg-transparent p-0 text-left leading-tight hover:text-accent [overflow-wrap:anywhere]">
          <b className="font-display text-lg font-extrabold">{name}</b><span className="flex-none text-sm text-text-2"><span className="sr-only"> · </span>{songCount(block.songs.length)}</span>
        </button>
        {grip}
      </div>
      <ul aria-label={`Cantos de ${name}`} className="m-0 mt-1 list-none overflow-hidden rounded-lg border-2 border-transparent bg-surface p-0 empty:hidden">
        {block.songs.map((entry, index) => songRow(entry, { index, count: block.songs.length, dragging: inner.drag?.from === index, style: inner.rowStyle(index), grip: inner.gripProps(index) }))}
      </ul>
      {canEdit && (
        <div>
          <Button variant="quiet" onClick={onAdd} aria-label={`Agregar canto a ${name}`}><Icon name="plus" width={16} height={16} />Agregar canto</Button>
        </div>
      )}
    </li>
  )
}

const SEEN = 'plan-lyrics.seen.internal-notice'

/** Aviso de lo que no se publica: lo ven una sola vez quienes editan; después de la primera vista no vuelve, para no hacer ruido. */
function InternalNotice() {
  const [show] = useState(() => { try { return localStorage.getItem(SEEN) === null } catch { return false } })
  useEffect(() => { try { localStorage.setItem(SEEN, '1') } catch { /* sin almacenamiento: no se vuelve a mostrar en esta sesión */ } }, [])
  if (!show) return null
  return <Notice title="Lo interno no se publica">Los tonos, el BPM y las notas son solo para el equipo. La vista pública muestra títulos y letras.</Notice>
}
