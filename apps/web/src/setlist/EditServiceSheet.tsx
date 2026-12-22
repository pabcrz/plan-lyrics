import { useState } from 'react'
import { Button, Notice, Segmented, Sheet, TextField } from '../ui'
import { ApiError, useClosedDates, usePeople, useServices, useUpdateService, useDeleteService, type ServicePatch } from '../calendar/api'
import { DateOptions, MonthPicker } from '../calendar/DateOptions'
import { TimeField } from '../calendar/PickerFields'
import { formatLongDay, monthOf, todayIn, weekdayOf } from '../calendar/dates'
import { PersonList } from '../calendar/PeopleSheet'
import { serviceTitle, specialName } from '../calendar/service-title'
import { upcomingDates, type Church, type Service, type Status } from '../calendar/model'

type Current = { id: string; title: string; date: string; slot: Service['slot']; time: string | null; status: Status }

/** Texto de un rechazo al corregir un servicio; el servidor decide siempre. */
export function updateFailure(error: unknown) {
  const status = error instanceof ApiError ? error.status : 0
  const code = error instanceof ApiError ? error.code : ''
  if (status === 403) return 'No tienes permiso para editar servicios.'
  if (code === 'Directs and preaches') return 'Esa persona predica en este servicio: no puede dirigirlo también. Si no ves la predicación, actívala en Ajustes para cambiarla.'
  if (code === 'Date in the past') return 'No puedes mover el servicio a una fecha pasada.'
  if (code === 'Date closed') return 'Esa fecha está marcada como «No hay culto».'
  if (code === 'Date full') return 'Esa fecha ya tiene el máximo de servicios.'
  if (code === 'Combination not allowed') return 'Esa persona no puede dirigir y tener además su rol en este servicio. Cambia primero su participación.'
  if (status === 404) return 'Este servicio ya no existe.'
  if (status === 400) return 'Revisa la fecha, la hora y la franja.'
  return 'No se pudo guardar. Inténtalo de nuevo.'
}

/** Corrige fecha, hora, nombre especial y dirección de un servicio; solo se envía lo que cambió. Sin nombre especial, el título se regenera al cambiar la fecha. */
export function EditServiceSheet({ church, service, directorId, onClose, onSaved, onDeleted, onPropose }: {
  church: Pick<Church, 'sundayDouble' | 'days'>; service: Current; directorId: string | undefined; onClose: () => void; onSaved: () => void; onDeleted: () => void; onPropose?: () => void
}) {
  const people = usePeople(true, 'direct')
  const update = useUpdateService()
  const remove = useDeleteService()
  const [confirming, setConfirming] = useState(false)
  // Como al crear: la fecha que ya tiene, los próximos días de servicio o, aparte, cualquier otra.
  const today = todayIn()
  const options = [service.date, ...upcomingDates(church, today, 4).filter((option) => option !== service.date)]
  const [choice, setChoice] = useState(service.date)
  const [other, setOther] = useState('')
  const date = choice === 'other' ? other : choice
  const months = [...new Set(options.map(monthOf))]
  const monthServices = useServices(months)
  const monthClosed = useClosedDates(months)
  const [time, setTime] = useState(service.time ?? '')
  const [slot, setSlot] = useState<'MORNING' | 'AFTERNOON'>(service.slot === 'AFTERNOON' ? 'AFTERNOON' : 'MORNING')
  const [director, setDirector] = useState(directorId ?? '')
  const [name, setName] = useState(specialName(service.title))
  const [failure, setFailure] = useState('')
  const [sending, setSending] = useState(false)

  const doubleDay = church.sundayDouble && /^\d{4}-\d{2}-\d{2}$/.test(date) && weekdayOf(date) === 0
  const slotNow = doubleDay ? slot : service.slot
  const title = name.trim() || (/^\d{4}-\d{2}-\d{2}$/.test(date) ? serviceTitle({ date, slot: slotNow }) : service.title)
  const retitled = name.trim() !== specialName(service.title) || date !== service.date || slotNow !== service.slot
  const patch: ServicePatch = {
    ...(retitled && title !== service.title ? { title } : {}),
    ...(date !== service.date ? { date } : {}),
    ...(time !== (service.time ?? '') ? { time: time || null } : {}),
    ...(doubleDay && (service.slot === 'SINGLE' || slot !== service.slot) ? { slot } : {}),
    ...(director && director !== directorId ? { directorId: director } : {}),
  }
  const dirty = Object.keys(patch).length > 0
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && (date === service.date || date >= today)

  async function save() {
    setSending(true)
    setFailure('')
    try {
      await update(service.id, patch)
      onSaved()
    } catch (caught) {
      setFailure(updateFailure(caught))
      setSending(false)
    }
  }

  async function reactivate() {
    setSending(true)
    setFailure('')
    try {
      await update(service.id, { status: 'PUBLISHED' })
      onSaved()
    } catch (caught) {
      setFailure(updateFailure(caught))
      setSending(false)
    }
  }

  async function erase() {
    setSending(true)
    setFailure('')
    try {
      await remove(service.id)
      onDeleted()
    } catch (caught) {
      setFailure(caught instanceof ApiError && caught.status === 403 ? 'No tienes permiso para eliminar servicios.' : caught instanceof ApiError && caught.status === 404 ? 'Este servicio ya no existe.' : 'No se pudo eliminar. Inténtalo de nuevo.')
      setSending(false)
    }
  }

  return (
    <Sheet open onClose={onClose} title="Editar servicio">
      <form onSubmit={(event) => { event.preventDefault(); if (dirty && valid) void save() }} noValidate className="grid gap-4">
        <fieldset className="m-0 grid gap-2 border-0 p-0">
          <legend className="mb-2 text-sm font-semibold">Fecha</legend>
          <DateOptions church={church} options={options} choice={choice} current={service.date} loading={monthServices.loading || monthClosed.loading}
            services={monthServices.services.filter((item) => item.id !== service.id)} closed={monthClosed.closed}
            onPick={setChoice} onOther={() => { setChoice('other'); setOther('') }} />
          {choice === 'other' && <MonthPicker church={church} value={other} current={service.date} ignore={service.id} onPick={setOther} />}
          {valid && <p className="m-0 text-[0.8125rem] text-text-2">{formatLongDay(date)}</p>}
        </fieldset>
        {doubleDay && <Segmented label="Franja" value={slot} onChange={setSlot} options={[{ value: 'MORNING', label: 'Mañana' }, { value: 'AFTERNOON', label: 'Tarde' }]} />}
        <TimeField value={time || null} onChange={(next) => setTime(next ?? '')} help="Puede quedarse sin hora fija."
          initial={slotNow === 'AFTERNOON' ? '17:00' : slotNow === 'MORNING' ? '09:00' : '10:00'}
          meridiems={slotNow === 'MORNING' ? ['am'] : slotNow === 'AFTERNOON' ? ['pm'] : ['am', 'pm']} />
        <TextField label="Nombre especial" help="Opcional, por ejemplo «Santa Cena». Lo ve todo el que ve el servicio." value={name} onChange={(event) => setName(event.target.value)} maxLength={120} />
        {service.status === 'CANCELLED' && (
          <Notice tone="warn" icon="ban" title="Este servicio estaba cancelado">
            No aparece en los enlaces compartidos ni cuenta para el uso de canciones.
            <div className="mt-3"><Button variant="secondary" loading={sending} onClick={() => void reactivate()}>Reactivar servicio</Button></div>
          </Notice>
        )}
        <div className="grid gap-1.5">
          <span className="text-sm font-semibold">Dirección</span>
          {people.data
            ? <PersonList people={people.data} selectedId={director} onSelect={(person) => setDirector(person.id)} empty="No hay personas en el directorio." />
            : <p role="status" className="m-0 text-[0.8125rem] text-text-3">{people.isError ? 'No se pudo cargar la lista de personas.' : 'Cargando personas…'}</p>}
        </div>
        {failure && <Notice tone="warn" icon="alert" role="alert">{failure}</Notice>}
        <Button type="submit" block loading={sending} disabled={!dirty || !valid}>Guardar cambios</Button>
        <Button variant="quiet" block onClick={onClose}>Cancelar</Button>
        {onPropose && <Button variant="quiet" block onClick={onPropose}>Habilitar propuesta del director</Button>}
        {confirming ? (
          <Notice tone="warn" icon="alert" role="alert" title="¿Eliminar este servicio?">
            Se borran también su lista de canciones, sus participaciones y su predicación. No se puede deshacer.
            <div className="mt-3 grid gap-2">
              <Button variant="danger" block loading={sending} onClick={() => void erase()}>Sí, eliminar servicio</Button>
              <Button variant="quiet" block onClick={() => setConfirming(false)}>No, conservarlo</Button>
            </div>
          </Notice>
        ) : <Button variant="quiet" block onClick={() => setConfirming(true)}>Eliminar servicio</Button>}
      </form>
    </Sheet>
  )
}
