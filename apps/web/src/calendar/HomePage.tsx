import { useState } from 'react'
import { PushToggle } from '../notices/PushToggle'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { Button, Icon, Notice, Sheet, StatusChip, Toast } from '../ui'
import { cx } from '../ui/cx'
import { AppShell, NewSheet } from './AppShell'
import { ChurchGate } from './ChurchGate'
import { DaySheet } from './DaySheet'
import { MonthGrid, closedOn } from './MonthGrid'
import { useAgenda, useClosedDates, useMyChurches, useServices, useSwitchChurch, type AgendaService } from './api'
import { formatDay, formatLongDay, monthOf, monthTitle, shiftMonth, todayIn } from './dates'
import { NO_TOPIC, serviceSummary, type Person, type Summary } from './service-summary'
import { ChurchFilter, SwitchNotice, useSwitchNotice } from './ChurchFilter'
import { ChurchColorNotice } from './church-identity'
import { useChurchColors } from './church-colors'
import { homeAll } from './home-filter'
import { GuideInvite } from '../guide/GuideInvite'
import { allWindowEnd, churchWindowEnd } from './home-window'
import type { Church, ClosedDate, Service } from './model'

const DESKTOP = '(min-width: 1024px)'

type Item = { kind: 'service'; date: string; service: Service } | { kind: 'closed'; date: string; closed: ClosedDate }

export function HomePage() {
  return <ChurchGate>{(church) => <Home church={church} />}</ChurchGate>
}

/**
 * Inicio: el calendario del mes (plegable en móvil, fijo a la derecha en escritorio) y, debajo, los servicios como tarjetas;
 * tocar una tarjeta o un día con servicio abre la pantalla del servicio. Sin `?mes=` muestra lo que viene este mes y el siguiente.
 */
function Home({ church }: { church: Church }) {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const created = Boolean((useLocation().state as { created?: boolean } | null)?.created)
  const [toast, setToast] = useState(created ? 'Servicio creado' : '')
  const [openDate, setOpenDate] = useState<string | null>(null)
  const [showPast, setShowPast] = useState(false)
  const [showRest, setShowRest] = useState(false)
  const [creating, setCreating] = useState(false)
  const [expanded, setExpanded] = useState(() => window.matchMedia?.(DESKTOP).matches ?? false)
  const today = todayIn()
  const requested = params.get('mes') ?? ''
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) ? requested : monthOf(today)
  const current = month === monthOf(today)
  const loaded = current ? [month, shiftMonth(month, 1)] : [month]
  const monthServices = useServices(loaded)
  const monthClosed = useClosedDates(loaded)
  const loading = monthServices.loading || monthClosed.loading
  const error = monthServices.error ?? monthClosed.error
  const go = (target: string) => setParams(target === monthOf(today) ? {} : { mes: target })
  const inMonth = (date: string) => monthOf(date) === month
  const gridServices = monthServices.services.filter((service) => inMonth(service.date))
  const gridClosed = monthClosed.closed.filter((item) => inMonth(item.date))
  const all: Item[] = [
    ...monthServices.services.map((service): Item => ({ kind: 'service', date: service.date, service })),
    ...monthClosed.closed.map((item): Item => ({ kind: 'closed', date: item.date, closed: item })),
  ].sort((a, b) => a.date.localeCompare(b.date))
  // Mes en curso: lo que queda del mes (y la semana siguiente desde la última semana del mes); a petición, lo que ya pasó de este mes. Otro mes: el mes completo.
  const windowEnd = churchWindowEnd(today)
  const upcoming = all.filter((item) => (current ? item.date >= today && item.date <= windowEnd : inMonth(item.date)))
  const past = current ? all.filter((item) => inMonth(item.date) && item.date < today) : []
  const items = showPast ? [...past, ...upcoming] : upcoming
  const count = gridServices.length
  // Con dos o más iglesias el inicio tiene un filtro: «Todas» (esta semana y la siguiente de todas, en orden) o una iglesia, que pasa a ser la activa.
  const myChurches = useMyChurches().data
  const churches = myChurches?.filter((item) => item.role) ?? []
  const several = churches.length >= 2
  const stored = homeAll.use()
  const united = several && (stored ?? true)
  const agenda = useAgenda(several)
  const switchTo = useSwitchChurch()
  const colors = useChurchColors(churches.map((item) => item.id))
  const notice = useSwitchNotice()
  const pickChurch = (id: string) => {
    if (id === church.id) homeAll.set(false)
    else if (!switchTo(id)) return
    notice.announce()
  }
  // El siguiente servicio encabeza la pantalla; solo en el mes en curso de una iglesia y si no está cancelado.
  const first = !united && current && !showPast && !loading && !error ? items[0] : undefined
  const next = first?.kind === 'service' && first.service.status !== 'CANCELLED' ? first.service : undefined
  const rest = next ? items.slice(1) : items
  const heading = united ? 'Esta semana y la siguiente' : next ? (rest.length > 0 ? 'Después' : '') : current ? 'Próximos servicios' : `Servicios de ${monthTitle(month).split(' ')[0].toLowerCase()}`
  const weekEnd = allWindowEnd(today)
  // «Todas» sigue en dos semanas; el resto del mes (el de la última fecha mostrada) se abre a petición.
  const restMonth = monthOf(weekEnd)
  const agendaRest = (agenda.data ?? []).filter((item) => item.date > weekEnd && monthOf(item.date) === restMonth)
  const agendaShown = (agenda.data ?? []).filter((item) => item.date <= weekEnd || (showRest && agendaRest.includes(item)))
  const monthButtons = (
    <>
      <Button variant="quiet" icon aria-label="Mes anterior" onClick={() => go(shiftMonth(month, -1))}><Icon name="right" className="-scale-x-100" /></Button>
      {!current && <Button variant="quiet" onClick={() => go(monthOf(today))}>Hoy</Button>}
      <Button variant="quiet" icon aria-label="Mes siguiente" onClick={() => go(shiftMonth(month, 1))}><Icon name="right" /></Button>
    </>
  )
  const calendar = (
    <section aria-label="Calendario" className="rounded-lg bg-surface lg:sticky lg:top-4">
      <div className="p-1">
        <button type="button" aria-expanded={expanded} aria-controls="calendar-body" onClick={() => setExpanded(!expanded)}
          className="flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-md border-0 bg-transparent px-3 text-left font-semibold hover:bg-surface-2">
          <Icon name="calendar" />
          <span className="flex-1"><span className="block">{monthTitle(month)}</span><small className="block font-normal text-text-2">{count === 0 ? 'Sin servicios' : `${count} ${count === 1 ? 'servicio' : 'servicios'}`}</small></span>
          <Icon name="down" className={cx('transition-transform duration-(--t-base) ease-out motion-reduce:transition-none', expanded && 'rotate-180')} />
        </button>
      </div>
      <div id="calendar-body" inert={!expanded} className={cx('grid transition-[grid-template-rows] duration-(--t-base) ease-out motion-reduce:transition-none', expanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
        <div className="overflow-hidden">
          <div className="pb-3">
            <div className="flex items-center justify-between px-2">{monthButtons}</div>
            <MonthGrid month={month} today={today} services={gridServices} closed={gridClosed} canEdit={church.canEdit}
              onOpen={(id) => void navigate(`/servicios/${id}`)} onOpenDate={setOpenDate} />
          </div>
        </div>
      </div>
    </section>
  )

  return (
    <AppShell church={church} current="home" wide action={church.canEdit ? { label: 'Nuevo servicio', onAction: () => setCreating(true) } : undefined}>
      <main className={cx('grid flex-1 grid-cols-[minmax(0,1fr)] content-start gap-3 p-4 lg:gap-x-6 lg:px-6', !united && 'lg:grid-cols-[minmax(0,1fr)_340px]')}>
        <div className="flex items-center gap-3 lg:col-start-1">
          <h1 className="m-0 flex-1 font-display text-[2rem] leading-tight font-extrabold">{next ? nextTitle(next.date, today) : 'Inicio'}</h1>
        </div>
        {several && (
          <div className="grid min-w-0 gap-2 lg:col-start-1">
            <ChurchFilter churches={churches} activeId={church.id} all={united} onAll={() => homeAll.set(true)} onPick={pickChurch} />
            {notice.shown && !united && <SwitchNotice name={church.name} onClose={notice.dismiss} />}
            <ChurchColorNotice />
          </div>
        )}
        {/* En móvil el calendario queda al final de la lista: los meses se cambian también desde arriba. En escritorio ya está a la vista. */}
        {!united && (
          <div className="flex items-center justify-between lg:hidden">
            <Button variant="quiet" icon aria-label="Mes anterior" onClick={() => go(shiftMonth(month, -1))}><Icon name="right" className="-scale-x-100" /></Button>
            <span className="flex items-center gap-1 font-semibold">{monthTitle(month)}{!current && <Button variant="quiet" onClick={() => go(monthOf(today))}>Hoy</Button>}</span>
            <Button variant="quiet" icon aria-label="Mes siguiente" onClick={() => go(shiftMonth(month, 1))}><Icon name="right" /></Button>
          </div>
        )}
        {next && <div className="lg:col-start-1"><NextService service={next} usesPreaching={church.usesPreaching} /></div>}
        {/* Una sola fila por invitación, después de lo que la persona vino a ver. */}
        <div className="grid gap-2 empty:hidden lg:col-start-1"><GuideInvite /><PushToggle invite /></div>
        <div className="mt-1 flex items-center gap-2 lg:col-start-1">
          <h2 className="m-0 flex-1 font-display text-lg font-extrabold">{heading}</h2>
          {!united && past.length > 0 && <Button variant="quiet" onClick={() => setShowPast(!showPast)}>{showPast ? 'Ocultar anteriores' : `Ver anteriores (${past.length})`}</Button>}
        </div>
        <div className="lg:col-start-1">
          {united ? (
            agenda.isError && !agenda.data ? <Notice tone="warn" icon="alert" role="alert" title="No se pudieron cargar los servicios">Revisa tu conexión e inténtalo de nuevo.</Notice>
              : !agenda.data ? <p role="status" className="m-0 text-text-2">Cargando servicios…</p>
                : agendaShown.length === 0 ? <p className="m-0 py-6 text-center text-text-2">No hay servicios esta semana ni la siguiente en tus iglesias.</p>
                  : <ul className={list}>{agendaShown.map((item: AgendaService) => <li key={item.id}><ServiceRow service={item} church={{ id: item.churchId, name: item.churchName, tone: colors.style(item.churchId), open: () => { if (navigator.onLine) switchTo(item.churchId) } }} /></li>)}</ul>
          ) : error ? (
            <Notice tone="warn" icon="alert" role="alert" title="No se pudieron cargar los servicios">Revisa tu conexión e inténtalo de nuevo.</Notice>
          ) : loading ? (
            <p role="status" className="m-0 text-text-2">Cargando servicios…</p>
          ) : items.length === 0 ? (
            <div className="grid justify-items-center gap-2 py-6 text-center">
              <h3 className="m-0 text-lg font-bold">{current ? 'No hay servicios próximos' : `No hay servicios en ${monthTitle(month).toLowerCase()}`}</h3>
              <p className="m-0 text-text-2">{church.canEdit ? 'Crea uno para que el equipo lo vea aquí.' : 'Cuando se programe uno, aparecerá aquí.'}</p>
              {church.canEdit && <Button variant="secondary" onClick={() => void navigate('/servicios/nuevo')}>Crear servicio</Button>}
            </div>
          ) : rest.length > 0 && (
            <ul className={list}>
              {rest.map((item) => (
                <li key={item.kind === 'service' ? item.service.id : `closed-${item.date}`}>
                  {item.kind === 'service' ? <ServiceRow service={item.service} usesPreaching={church.usesPreaching} /> : <ClosedRow item={item.closed} onOpen={() => setOpenDate(item.date)} />}
                </li>
              ))}
            </ul>
          )}
        </div>
        {united && agendaRest.length > 0 && agenda.data && (
          <div className="lg:col-start-1">
            <Button variant="quiet" block aria-expanded={showRest} onClick={() => setShowRest(!showRest)}>
              {showRest ? 'Ocultar' : `Ver el resto de ${monthTitle(restMonth).split(' ')[0].toLowerCase()} (${agendaRest.length})`}
            </Button>
          </div>
        )}
        {!united && <div className="lg:col-start-2 lg:row-span-5 lg:row-start-1">{calendar}</div>}
      </main>
      <NewSheet open={creating} onClose={() => setCreating(false)} />
      {toast !== '' && <div className="px-4 pb-2"><Toast message={toast} onDismiss={() => setToast('')} /></div>}
      <Sheet open={openDate !== null} onClose={() => setOpenDate(null)} title={openDate && closedOn(monthClosed.closed, openDate) ? 'No hay culto' : openDate ? formatLongDay(openDate) : 'Fecha'}>
        {openDate && <DaySheet key={openDate} date={openDate} item={closedOn(monthClosed.closed, openDate)} canEdit={church.canEdit}
          onDone={(message) => { setOpenDate(null); setToast(message) }} />}
      </Sheet>
    </AppShell>
  )
}

const list = 'm-0 grid list-none gap-3 p-0'

/** «Hoy», «Este domingo» dentro de la semana; más adelante, «Lo que sigue». */
function nextTitle(date: string, today: string) {
  const days = (Date.parse(date) - Date.parse(today)) / 86_400_000
  if (days === 0) return 'Hoy'
  return days < 7 ? `Este ${formatLongDay(date).split(/[ ,]/)[0].toLowerCase()}` : 'Lo que sigue'
}

/** Día de la semana, número y mes en un bloque; la fecha completa va en el texto accesible de la fila. */
function DateTile({ date, muted = false, tone }: { date: string; muted?: boolean; tone?: React.CSSProperties }) {
  // En «Todas» la fecha toma el tono de su iglesia (uno de los temas de la aplicación); en el resto, el acento de siempre.
  const look = muted ? 'bg-surface-2 text-text-2' : tone ? 'tone bg-[var(--tone-bg)] text-[var(--tone-fg)]' : 'bg-accent-soft text-accent-soft-text'
  const [weekday, , month] = formatDay(date).split(' ')
  return (
    <span aria-hidden="true" style={tone} className={`grid h-16 w-12 flex-none content-center justify-items-center rounded-md leading-none ${look}`}>
      <span className="text-xs font-semibold">{weekday}</span>
      <b className="font-display text-[1.35rem] font-extrabold">{Number(date.slice(8))}</b>
      <span className="text-xs font-semibold">{month}</span>
    </span>
  )
}

/** Hora a la izquierda y setlist a la derecha, cada uno con su icono. */
function Meta({ when, songs, className }: { when: string; songs: string | null; className?: string }) {
  return (
    <span className={cx('flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm text-text-2', className)}>
      <span className="flex items-center gap-1.5"><Icon name="clock" width={15} height={15} /><span className="tabular-nums">{when}</span></span>
      {songs && <span className="flex items-center gap-1.5"><Icon name="music" width={15} height={15} /><span>{songs}</span></span>}
    </span>
  )
}

const memberNames = (members: NonNullable<Service['team']>[number]['people']) => members.map(({ name, isYou }) => (isYou ? `${name} (tú)` : name)).join(', ')

/** Reemplaza el contenido de la tarjeta para un lector de pantalla: lleva también el equipo. */
const label = ({ headline, people, turn }: Summary, { date, team = [] }: Service, church?: string) =>
  [turn, headline, ...people.map(({ role, name }) => `${role}: ${name}`), ...team.map(({ role, people: members }) => `${role}: ${memberNames(members)}`), formatLongDay(date), church].filter(Boolean).join(', ')

function TurnChip({ turn, className }: { turn: string; className?: string }) {
  return <span className={cx('w-fit rounded-full border border-accent bg-accent-soft px-2.5 py-0.5 text-[0.8125rem] font-semibold text-accent-soft-text', className)}>{turn}</span>
}

/** Primero quien dirige y quien predica, en grande; debajo, el equipo, más discreto. */
function People({ people, team = [] }: { people: Person[]; team?: Service['team'] }) {
  return (
    <span className="grid min-w-0 gap-2 [overflow-wrap:anywhere]">
      <span className="grid grid-cols-2 gap-x-3 gap-y-2">
        {people.map(({ role, name }) => (
          <span key={role} className="grid min-w-0 content-start">
            <span className="text-xs font-semibold tracking-wide text-text-2 uppercase">{role}<span className="sr-only">: </span></span>
            <span className="font-bold">{name}</span>
          </span>
        ))}
      </span>
      {team.length > 0 && (
        <span className="grid gap-0.5 border-t border-line pt-2 text-sm">
          {team.map(({ role, people: members }) => (
            <span key={role}><span className="text-text-2">{role}:</span> {memberNames(members)}</span>
          ))}
        </span>
      )}
    </span>
  )
}

function NextService({ service, usesPreaching }: { service: Service; usesPreaching: boolean }) {
  const summary = serviceSummary(service, usesPreaching)
  const { headline, topic, people, turn, when, songs } = summary
  const date = formatLongDay(service.date)
  return (
    <Link to={`/servicios/${service.id}`} aria-label={label(summary, service)}
      className="grid gap-3 rounded-lg bg-surface p-5 text-text no-underline shadow-2 hover:bg-surface-2">
      <span className="text-text-2">{date.charAt(0).toUpperCase() + date.slice(1)}</span>
      {headline && (
        <span className="grid gap-0.5 [overflow-wrap:anywhere]">
          <b className={cx('font-display text-2xl leading-tight font-extrabold', headline === NO_TOPIC && 'text-text-2')}>{headline}</b>
          {topic && <span className="text-text-2">{topic}</span>}
        </span>
      )}
      {turn && <TurnChip turn={turn} />}
      <People people={people} team={service.team} />
      {service.status === 'DRAFT' && <StatusChip status="draft" className="w-fit" />}
      <Meta when={when} songs={songs} className="border-t border-line pt-3 pr-3" />
    </Link>
  )
}

function ServiceRow({ service, usesPreaching, church }: { service: Service; usesPreaching?: boolean; church?: { id: string; name: string; tone: React.CSSProperties; open: () => void } }) {
  // shortcut: en «Todas» no se sabe si cada iglesia usa predicación, así que «Sin tema» solo sale si ya hay algo guardado; para cambiarlo, la agenda tendría que decirlo.
  const summary = serviceSummary(service, usesPreaching)
  const { headline, topic, people, turn, when, songs } = summary
  return (
    <Link to={`/servicios/${service.id}`} onClick={church?.open} aria-label={label(summary, service, church?.name)}
      className="flex items-start gap-3.5 rounded-lg bg-surface px-4 py-3.5 text-text no-underline hover:bg-surface-2">
      <DateTile date={service.date} tone={church?.tone} />
      <span className="grid min-w-0 flex-1 gap-0.5">
        {church && <span className="tone text-sm font-semibold text-[var(--tone-ink)]" style={church.tone}>{church.name}</span>}
        {headline && <b className={cx('leading-snug [overflow-wrap:anywhere]', headline === NO_TOPIC && 'text-text-2')}>{headline}</b>}
        {topic && <span className="text-sm text-text-2">{topic}</span>}
        {turn && <TurnChip turn={turn} className="my-0.5" />}
        <People people={people} team={service.team} />
        <Meta when={when} songs={songs} className="mt-1" />
        {service.status === 'CANCELLED' && <StatusChip status="cancelled" className="mt-1.5 w-fit" />}
        {service.status === 'DRAFT' && <StatusChip status="draft" className="mt-1.5 w-fit" />}
      </span>
    </Link>
  )
}

function ClosedRow({ item, onOpen }: { item: ClosedDate; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} aria-label={`No hay culto, ${formatLongDay(item.date)}${item.reason ? `, ${item.reason}` : ''}`}
      className="flex w-full cursor-pointer items-center gap-3.5 rounded-lg border-0 bg-surface px-4 py-3.5 text-left text-text hover:bg-surface-2">
      <DateTile date={item.date} muted />
      <span className="grid gap-0.5">
        <b>No hay culto</b>
        {item.reason && <span className="text-sm text-text-2">{item.reason}</span>}
      </span>
    </button>
  )
}
