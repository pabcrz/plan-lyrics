import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import {
  Button, Notice, PersonPicker, Segmented, Sheet, TextField, TimeWheel, Field, inputClass,
  fold, format12h, from24h, to24h, type Person, type Time12,
} from '../ui'
import { ChurchGate, PageHeader, TopBar } from './ChurchGate'
import { ApiError, useClosedDates, useCreateService, usePeople, usePersonActions, useServices } from './api'
import { formatDay, formatLongDay, monthOf, todayIn, weekdayOf } from './dates'
import { serviceTitle } from './service-title'
import { freeSlots, habitualFor, upcomingDates, type Church, type Slot } from './model'

const timeText = (time: string | null) => (time ? format12h(from24h(time)) : 'Sin hora fija')
const slotName = { SINGLE: '', MORNING: 'Mañana', AFTERNOON: 'Tarde' } as const
type Role = 'direct' | 'preach'
const roleFlag = { direct: { canDirect: true }, preach: { canPreach: true } } as const
const roleName = { direct: 'director', preach: 'predicador' } as const

export function ServiceFormPage() {
  return <ChurchGate>{(church) => (church.canEdit ? <Form church={church} /> : <ReadOnly />)}</ChurchGate>
}

function ReadOnly() {
  return (
    <main className="mx-auto max-w-[480px] sm:max-w-[720px]">
      <TopBar />
      <PageHeader title="Nuevo servicio" />
      <div className="p-4"><Notice title="Solo lectura">Crear servicios requiere ser editor o administrador de tu iglesia.</Notice></div>
    </main>
  )
}

function Form({ church }: { church: Church }) {
  const navigate = useNavigate()
  const create = useCreateService()
  const today = todayIn()
  const options = upcomingDates(church, today, 4)
  // Desde el calendario llega `?fecha=YYYY-MM-DD`: esa fecha queda elegida de entrada.
  const requested = useSearchParams()[0].get('fecha') ?? ''
  const preset = /^\d{4}-\d{2}-\d{2}$/.test(requested) ? requested : ''
  const [choice, setChoice] = useState(preset ? (options.includes(preset) ? preset : 'other') : '') // una fecha habitual, «other» o vacío
  const [other, setOther] = useState(preset)
  const [slot, setSlot] = useState<Slot | ''>('')
  const [time, setTime] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [director, setDirector] = useState<Person | null>(null)
  const [preacherQuery, setPreacherQuery] = useState('')
  const [preacher, setPreacher] = useState<Person | null>(null)
  const [topic, setTopic] = useState('')
  const [name, setName] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState('')
  const [wheel, setWheel] = useState<Time12 | null>(null)

  const date = choice === 'other' ? other : choice
  const validOther = /^\d{4}-\d{2}-\d{2}$/.test(other)
  const months = [...new Set([...options.map(monthOf), ...(choice === 'other' && validOther ? [monthOf(other)] : [])])]
  const monthServices = useServices(months)
  const monthClosed = useClosedDates(months)
  const { services } = monthServices
  const loading = monthServices.loading || monthClosed.loading
  const error = monthServices.error ?? monthClosed.error
  const isClosed = (target: string) => monthClosed.closed.some((item) => item.date === target)
  const usesPreaching = church.usesPreaching
  const people = usePeople(true, 'direct')
  const preachers = usePeople(usesPreaching, 'preach')
  const { create: createPerson, update: updatePerson } = usePersonActions()
  // Una persona que ya existe sin el rol pedido: se ofrece asociárselo en lugar de crear otra.
  const [duplicate, setDuplicate] = useState<{ person: Person; role: Role } | null>(null)
  const [personFailure, setPersonFailure] = useState('')
  const slots = date ? freeSlots(church, date, services) : []
  const past = Boolean(date) && date < today
  const closed = Boolean(date) && !loading && isClosed(date)
  const full = Boolean(date) && !loading && !closed && slots.length === 0
  // Sin nombre especial, el título sale de la fecha; quién dirige o predica se muestra aparte.
  const title = name.trim() || (date && slot ? serviceTitle({ date, slot: slot || undefined }) : '')
  const doubleDay = church.sundayDouble && Boolean(date) && weekdayOf(date) === 0
  const matches = (people.data ?? []).filter((person) => fold(person.name).includes(fold(query)))
  const preacherMatches = (preachers.data ?? []).filter((person) => fold(person.name).includes(fold(preacherQuery)))

  /** Elegir fecha o franja precarga título y hora habituales; un día no habitual queda sin precarga. */
  function prefill(target: string, chosen: Slot | '') {
    const habitual = chosen ? habitualFor(church, target, chosen) : undefined
    setTime(habitual?.time ?? null)
  }
  function pickDate(target: string, from: string) {
    setChoice(from)
    if (from === 'other') setOther(target)
    const free = freeSlots(church, target, services)
    const first = free[0] ?? ''
    setSlot(first)
    prefill(target, first)
  }

  const presetApplied = useRef(false)
  useEffect(() => {
    if (!preset || loading || presetApplied.current) return
    presetApplied.current = true
    pickDate(preset, options.includes(preset) ? preset : 'other')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- se aplica una sola vez, al terminar de cargar el mes
  }, [loading])

  /** Alta desde el selector con el rol de ese selector; el servidor aplica la regla del nombre completo. */
  async function addPerson(name: string, role: Role) {
    setDuplicate(null)
    setPersonFailure('')
    try {
      const person = await createPerson({ name, ...roleFlag[role] })
      choose(person, role)
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409 && caught.existing) setDuplicate({ person: caught.existing, role })
      else setPersonFailure(caught instanceof ApiError && caught.status === 403 ? 'No tienes permiso para agregar personas.' : 'No se pudo agregar a la persona. Inténtalo de nuevo.')
    }
  }
  function choose(person: Person, role: Role) {
    if (role === 'direct') { setDirector(person); setQuery(person.name) } else { setPreacher(person); setPreacherQuery(person.name) }
  }
  /** La persona ya existe: se le añade este rol (su otro rol se conserva) y queda elegida. */
  async function associate(person: Person, role: Role) {
    setPersonFailure('')
    try {
      await updatePerson(person.id, roleFlag[role])
      choose(person, role)
      setDuplicate(null)
    } catch {
      setPersonFailure('No se pudo asociar el rol. Inténtalo de nuevo.')
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setAttempted(true)
    setFailure('')
    if (!date || past || closed || full || !slot || !(director || preacher)) return
    setSending(true)
    try {
      await create({
        title, date, time,
        ...(director ? { directorId: director.id } : {}),
        // El tema se guarda aunque todavía no se sepa quién predica.
        ...(preacher || topic.trim() ? { preacher: { ...(preacher ? { personId: preacher.id } : {}), ...(topic.trim() ? { topic: topic.trim() } : {}) } } : {}),
        ...(slot === 'SINGLE' ? {} : { slot }),
      })
      void navigate({ pathname: '/', search: monthOf(date) === monthOf(today) ? '' : `?mes=${monthOf(date)}` }, { state: { created: true } })
    } catch (caught) {
      const code = caught instanceof ApiError ? caught.status : 0
      setFailure(caught instanceof ApiError && caught.code === 'Date closed' ? 'Esa fecha está marcada como «No hay culto». Elige otra.' : code === 409 ? 'Esa fecha ya está completa. Elige otra.' : code === 403 ? 'No tienes permiso para crear servicios.' : 'No se pudo crear el servicio. Inténtalo de nuevo.')
      setSending(false)
    }
  }

  const meridiems = slot === 'MORNING' ? (['am'] as const) : slot === 'AFTERNOON' ? (['pm'] as const) : (['am', 'pm'] as const)
  const initialTime = time ?? (slot === 'AFTERNOON' ? '17:00' : slot === 'MORNING' ? '09:00' : '10:00')

  return (
    <main className="mx-auto flex min-h-dvh max-w-[480px] sm:max-w-[720px] flex-col">
      <TopBar name={church.name} settings={church.canConfigure} />
      <PageHeader title="Nuevo servicio" />
      <form onSubmit={(event) => void submit(event)} noValidate className="grid flex-1 content-start gap-5 p-4">
        <fieldset className="m-0 grid gap-2 border-0 p-0">
          <legend className="mb-2 font-display text-xl font-extrabold">Fecha</legend>
          {error && <Notice tone="warn" icon="alert" role="alert">No se pudo comprobar qué fechas están ocupadas.</Notice>}
          <div className="grid grid-cols-2 gap-2">
            {options.map((option) => {
              const off = !loading && isClosed(option)
              const busy = off || (!loading && freeSlots(church, option, services).length === 0)
              const habitual = church.days.filter((day) => day.weekday === weekdayOf(option))
              return (
                <button key={option} type="button" disabled={loading || busy} aria-pressed={choice === option} onClick={() => pickDate(option, option)}
                  className={`grid min-h-16 cursor-pointer content-center justify-items-start rounded-lg border-2 px-4 text-left aria-pressed:border-accent aria-pressed:bg-accent-soft ${busy ? 'cursor-not-allowed border-dashed border-line-strong text-text-3 line-through' : 'border-transparent bg-surface'}`}>
                  <span className="font-semibold">{formatDay(option)}</span>
                  <span className="text-[0.8125rem] text-text-2">{off ? 'No hay culto' : busy ? 'Completo' : habitual.map((day) => format12h(from24h(day.time))).join(' · ')}</span>
                </button>
              )
            })}
            <button type="button" aria-pressed={choice === 'other'} onClick={() => { setChoice('other'); setOther(''); setSlot(''); prefill('', '') }}
              className="min-h-16 cursor-pointer rounded-lg border-2 border-transparent bg-surface px-4 text-left font-semibold aria-pressed:border-accent aria-pressed:bg-accent-soft">
              Otra fecha
              <span className="block text-[0.8125rem] font-normal text-text-2">Servicio especial</span>
            </button>
          </div>
          {choice === 'other' && (
            <TextField label="Día del servicio" type="date" min={today} value={other} onChange={(event) => pickDate(event.target.value, 'other')}
              error={other && other < today ? 'No se pueden crear servicios en fechas pasadas.' : undefined} />
          )}
          {attempted && !date && <p role="alert" className="m-0 text-[0.8125rem] font-medium text-cancel-fg">Elige una fecha.</p>}
          {date && <p className="m-0 text-[0.8125rem] text-text-2">{formatLongDay(date)}</p>}
          {closed && <Notice tone="warn" icon="ban" role="status" title="No hay culto">Esa fecha está marcada sin reunión. Elige otra o desmárcala en el calendario.</Notice>}
          {full && <Notice tone="warn" icon="alert" role="status" title="Fecha completa">Esa fecha ya tiene {doubleDay ? 'sus dos servicios' : 'un servicio'}. Elige otra.</Notice>}
        </fieldset>

        {doubleDay && !full && (
          <Segmented label="Franja del domingo" value={slot || 'MORNING'} onChange={(next) => { setSlot(next); prefill(date, next) }}
            options={(['MORNING', 'AFTERNOON'] as const).map((value) => {
              const habitual = habitualFor(church, date, value)
              return { value, label: `${slotName[value]}${habitual ? ` ${format12h(from24h(habitual.time))}` : ''}`, disabled: !slots.includes(value) }
            })} />
        )}

        <Field label="Hora de inicio" help={choice === 'other' && !time ? 'Un servicio especial no tiene hora precargada.' : undefined}>
          {(control) => (
            <button type="button" {...control} aria-label={`Hora de inicio: ${timeText(time)}`} className={`${inputClass} cursor-pointer text-left`} onClick={() => setWheel(from24h(initialTime))}>
              {timeText(time)}
            </button>
          )}
        </Field>

        <PersonPicker label="Dirección" query={query} onQueryChange={(next) => { setQuery(next); setDirector(null); setDuplicate(null); setPersonFailure('') }} people={matches}
          onSelect={(person) => { choose(person, 'direct'); setDuplicate(null) }} onAddNew={(name) => void addPerson(name, 'direct')}
          help={people.isError ? undefined : usesPreaching ? 'Opcional si ya tienes al predicador: elige a quien dirige la alabanza, o agrega a alguien con su nombre completo.' : 'Obligatoria: elige a quien dirige, o agrega a alguien con su nombre completo (se guarda en el directorio).'}
          error={people.isError ? 'No se pudo cargar el directorio.' : attempted && !director && !preacher ? (usesPreaching ? 'Elige quién dirige o quién predica.' : 'Elige quién dirige el servicio.') : undefined} />
        {usesPreaching && (
          <>
            <PersonPicker label="Predicador" query={preacherQuery} onQueryChange={(next) => { setPreacherQuery(next); setPreacher(null); setDuplicate(null); setPersonFailure('') }} people={preacherMatches}
              onSelect={(person) => { choose(person, 'preach'); setDuplicate(null) }} onAddNew={(name) => void addPerson(name, 'preach')}
              help={preachers.isError ? undefined : 'Opcional si ya tienes al director: elige a quien predica. Las citas y las notas se completan después.'}
              error={preachers.isError ? 'No se pudo cargar a los predicadores.' : undefined} />
            <TextField label="Tema" value={topic} onChange={(event) => setTopic(event.target.value)} maxLength={160} />
          </>
        )}
        <TextField label="Nombre especial" help="Opcional, por ejemplo «Santa Cena». Lo ve todo el que ve el servicio." value={name} onChange={(event) => setName(event.target.value)} maxLength={120} />
        {duplicate && (
          <Notice tone="warn" icon="alert" role="alert" title={`Ya existe «${duplicate.person.name}»`}>
            No se crea otra persona con el mismo nombre. Completa el nombre completo para distinguirla, o{' '}
            <button type="button" className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-accent underline" onClick={() => void associate(duplicate.person, duplicate.role)}>añadir a {duplicate.person.name} también como {roleName[duplicate.role]}</button>.
          </Notice>
        )}
        {personFailure && <Notice tone="warn" icon="alert" role="alert">{personFailure}</Notice>}

        {failure && <Notice tone="warn" icon="alert" role="alert">{failure}</Notice>}
        <Button type="submit" variant="primary" block loading={sending} disabled={full || past || closed}>Crear servicio</Button>
      </form>

      <Sheet open={Boolean(wheel)} onClose={() => setWheel(null)} title="Hora de inicio">
        {wheel && (
          <div className="grid gap-3">
            <TimeWheel value={wheel} onChange={setWheel} meridiems={meridiems} />
            <Button variant="primary" block onClick={() => { setTime(to24h(wheel)); setWheel(null) }}>Listo</Button>
            <Button variant="quiet" block onClick={() => { setTime(null); setWheel(null) }}>Sin hora fija</Button>
          </div>
        )}
      </Sheet>
    </main>
  )
}
