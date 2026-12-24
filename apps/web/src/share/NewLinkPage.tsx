import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { Button, Field, Notice, Segmented, Switch, inputClass } from '../ui'
import { ChurchGate, PageHeader, TopBar } from '../calendar/ChurchGate'
import { useServices } from '../calendar/api'
import { formatDaySlot, monthOf, shiftMonth, todayIn } from '../calendar/dates'
import { compareSlots, type Church } from '../calendar/model'
import { CreatedSheet, createFailure } from './LinkSheets'
import { useShareLinkActions } from './share-api'
import { LINK_DAYS, estimate, formatFull, lastDateOf, monthsBetween, type NewLink, type ShareLink } from './share-model'
import { DateField } from '../calendar/PickerFields'

/** Tres enlaces son para alguien y muestran siempre lo mismo; el personalizado es para excepciones y empieza con todo apagado. */
const KINDS = {
  alabanza: { version: 'CONGREGATION', title: 'Enlace de alabanza', scope: 'service', shows: 'Los cantos de cada fecha con su letra. Nunca directores, equipos, tonos, BPM ni notas.' },
  predicaciones: { version: 'PREACHING', title: 'Enlace de predicaciones', scope: 'range', shows: 'Quién predica, el tema, las citas y las notas de cada fecha. Sin cantos, tonos ni BPM.' },
  ministerio: { version: 'MINISTRY', title: 'Enlace del ministerio', scope: 'range', shows: 'El rol por fechas: el nombre si es un servicio especial, el tema, quién dirige y quién predica. Sin cantos ni notas.' },
  personalizado: { version: 'CUSTOM', title: 'Enlace personalizado', scope: 'service', shows: 'La lista de cantos con su autor y solo lo que actives aquí.' },
} as const
const kindOf = (query: URLSearchParams) => KINDS[query.get('para') as keyof typeof KINDS] ?? KINDS.alabanza

export function NewLinkPage() {
  const { title } = kindOf(useSearchParams()[0])
  return <ChurchGate>{(church) => (church.canEdit ? <Form church={church} /> : (
    <main className="mx-auto max-w-[480px] sm:max-w-[720px]">
      <TopBar name={church.name} />
      <PageHeader title={title} back="/compartir" backLabel="Volver a compartir" />
      <div className="p-4"><Notice title="Solo para quien edita">Crear enlaces requiere administrar o editar servicios en tu iglesia.</Notice></div>
    </main>
  ))}</ChurchGate>
}

function Form({ church }: { church: Church }) {
  const navigate = useNavigate()
  const { version, title, shows, scope: initialScope } = kindOf(useSearchParams()[0])
  const { create } = useShareLinkActions()
  const today = todayIn()
  const [kind, setKind] = useState<'range' | 'service'>(initialScope)
  // Desde el día 1 y no desde hoy: con las mismas fechas la API devuelve el mismo enlace todo el mes.
  const [from, setFrom] = useState(`${monthOf(today)}-01`)
  const [to, setTo] = useState(lastDateOf(monthOf(today)))
  const [serviceId, setServiceId] = useState('')
  const [blocks, setBlocks] = useState({ lyrics: false, keys: false, preaching: false, notes: false, people: false })
  const block = (key: keyof typeof blocks) => ({ checked: blocks[key], onCheckedChange: (on: boolean) => { setBlocks((prev) => ({ ...prev, [key]: on })); setFailure('') } })
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState('')
  const [created, setCreated] = useState<ShareLink | null>(null)

  const months = kind === 'range' ? monthsBetween(from, to) : [monthOf(today), shiftMonth(monthOf(today), 1), shiftMonth(monthOf(today), 2)]
  const { services, loading, error } = useServices(months)
  // Solo el enlace de predicación lleva borradores: en los demás la API los deja fuera.
  const drafts = version === 'PREACHING'
  const options = services.filter((service) => service.status !== 'CANCELLED' && (drafts || service.status !== 'DRAFT') && service.date >= today).sort((a, b) => a.date.localeCompare(b.date) || compareSlots(a.slot, b.slot))
  const chosen = options.find((service) => service.id === serviceId) ?? options[0]
  const scope: NewLink['scope'] = kind === 'service' ? { kind: 'service', serviceId: chosen?.id ?? '' } : { kind: 'range', from, to }
  const reversed = kind === 'range' && from > to
  const summary = reversed || (kind === 'service' && !chosen) ? null : estimate(services, scope, drafts)

  const allPast = summary !== null && summary.last < today
  // La API rechaza un enlace que nacería vencido.
  const tooOld = summary !== null && summary.activeUntil < today

  async function submit() {
    setSending(true)
    setFailure('')
    try {
      // Las notas van en el de predicaciones: son los puntos de quien predica. Alabanza y ministerio no admiten bloques.
      setCreated(await create({ version, scope, blocks: version === 'CUSTOM'
        ? { ...blocks, notes: blocks.preaching && blocks.notes }
        : { keys: false, notes: version === 'PREACHING', people: version !== 'CONGREGATION' } }))
    } catch (caught) { setFailure(createFailure(caught)) } finally { setSending(false) }
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-[480px] sm:max-w-[720px] flex-col">
      <TopBar name={church.name} settings={church.canConfigure} />
      <PageHeader title={title} back="/compartir" backLabel="Volver a compartir" />
      <form onSubmit={(event) => { event.preventDefault(); if (summary && !tooOld) void submit() }} noValidate className="grid flex-1 content-start gap-5 p-4">
        <Notice title="Qué muestra">
          {shows}
          {version === 'CONGREGATION' && church.usesPreaching && (church.congregationShowsPreacher ? ' También el predicador y el tema de cada servicio.' : ' No muestra predicador ni tema: se activa desde Compartir.')}
        </Notice>

        <fieldset className="m-0 grid gap-3 border-0 p-0">
          <legend className="mb-2 font-display text-xl font-extrabold">Qué cubre</legend>
          <Segmented label="Alcance" value={kind} onChange={(value) => { setKind(value); setFailure('') }}
            options={[{ value: 'service', label: 'Un servicio' }, { value: 'range', label: 'Rango de fechas' }]} />
          {kind === 'service' ? (
            <Field label="Servicio" error={!loading && !error && options.length === 0 ? 'No hay servicios próximos.' : undefined}>
              {(control) => (
                <select {...control} className={inputClass} value={chosen?.id ?? ''} onChange={(event) => { setServiceId(event.target.value); setFailure('') }} disabled={options.length === 0}>
                  {options.map((service) => <option key={service.id} value={service.id}>{formatDaySlot(service.date, service.slot)} · {service.title}</option>)}
                </select>
              )}
            </Field>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <DateField label="Desde" value={from} onChange={(date) => { setFrom(date); setFailure('') }} />
              <DateField label="Hasta" value={to} onChange={(date) => { setTo(date); setFailure('') }} error={reversed ? 'Debe ser posterior a «Desde».' : undefined} />
            </div>
          )}
        </fieldset>

        {version === 'CUSTOM' && (
          <fieldset className="m-0 grid gap-3 border-0 p-0">
            <legend className="mb-2 font-display text-xl font-extrabold">Qué incluye</legend>
            <Switch {...block('lyrics')} label="Letra" description="La letra publicada de cada canto." />
            <Switch {...block('keys')} label="Tonos y BPM" />
            {church.usesPreaching && <Switch {...block('preaching')} label="Predicación" description="El tema y las citas." />}
            {church.usesPreaching && blocks.preaching && <Switch {...block('notes')} label="Notas de predicación" description="Los puntos a considerar de cada tema." />}
            <Switch {...block('people')} label="Nombres" description={church.usesPreaching ? 'Quién dirige y, si incluyes la predicación, quién predica.' : 'Quién dirige.'} />
          </fieldset>
        )}

        <div aria-live="polite" className="grid gap-3">
          {loading && !reversed && <p role="status" className="m-0 text-text-2">Buscando servicios…</p>}
          {!loading && error && <Notice tone="warn" icon="alert" role="alert" title="No se pudieron cargar los servicios">Revisa tu conexión e inténtalo de nuevo.</Notice>}
          {!loading && !error && summary && !tooOld && (
            <Notice title={`${summary.count} ${summary.count === 1 ? 'servicio' : 'servicios'} · activo hasta ${formatFull(summary.activeUntil)}`}>
              {kind === 'service' ? `${LINK_DAYS.service} días después del servicio.` : `${LINK_DAYS.range} días después del último servicio que incluye.`} Cualquiera que tenga el enlace puede verlo, sin cuenta{version === 'CONGREGATION' ? '' : ': compártelo solo con quien corresponde'}.
            </Notice>
          )}
          {!loading && !error && allPast && !tooOld && <Notice tone="warn" icon="alert" title="Todos estos servicios ya pasaron">Puedes compartirlos como consulta, o elegir otras fechas.</Notice>}
          {!loading && !error && tooOld && <Notice tone="warn" icon="alert" title={`Estos servicios pasaron hace más de ${LINK_DAYS[kind]} días`}>Su enlace ya estaría vencido. Elige otras fechas.</Notice>}
          {!loading && !error && !summary && !reversed && <Notice tone="warn" icon="alert" title="No hay servicios en estas fechas">Elige otro rango.</Notice>}
          {failure && <Notice tone="warn" icon="alert" role="alert">{failure}</Notice>}
        </div>

        <div className="sticky bottom-0 -mx-4 mt-auto border-t border-line bg-bg px-4 py-3">
          <Button type="submit" block loading={sending} disabled={!summary || tooOld || loading}>Crear enlace</Button>
        </div>
      </form>
      <CreatedSheet link={created} onDone={() => void navigate('/compartir')} />
    </div>
  )
}
