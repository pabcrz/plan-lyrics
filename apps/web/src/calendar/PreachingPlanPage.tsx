import { useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router'
import { Button, Icon, Notice, Sheet } from '../ui'
import { AppShell } from './AppShell'
import { ChurchGate } from './ChurchGate'
import { formatDay, monthOf, monthTitle, shiftMonth, todayIn } from './dates'
import type { Church, Service } from './model'
import { EditBody, Notes, SwapBody } from './PreachingSection'
import { usePreachingPlan, type PreachingPlanItem } from './preaching-api'

const slotText = { SINGLE: '', MORNING: ' · Mañana', AFTERNOON: ' · Tarde' } as const

/** Lugar propio de la predicación: fechas, predicador y tema de cada mes, sin pasar por el setlist. */
export function PreachingPlanPage() {
  return <ChurchGate>{(church) => church.canEdit || church.seesPreaching !== false ? <Plan church={church} /> : <Navigate to="/" replace />}</ChurchGate>
}

function Plan({ church }: { church: Church }) {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [openId, setOpenId] = useState<string | null>(null)
  const today = todayIn()
  const requested = params.get('mes') ?? ''
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) ? requested : monthOf(today)
  const plan = usePreachingPlan(month, church.usesPreaching)
  const go = (target: string) => setParams(target === monthOf(today) ? {} : { mes: target })
  const open = plan.data?.find((item) => item.service.id === openId)

  const add = church.canEdit && church.usesPreaching ? () => void navigate('/servicios/nuevo') : undefined

  return (
    <AppShell church={church} current="preaching" action={add ? { label: 'Nueva predicación', onAction: add } : undefined}>
      <main className="grid flex-1 content-start gap-3 pb-4">
        <div className="flex items-center gap-1 px-4 py-3">
          <h1 className="m-0 flex-1 font-display text-2xl leading-tight font-extrabold">Predicaciones · {monthTitle(month)}</h1>
          <Button variant="quiet" icon aria-label="Mes anterior" onClick={() => go(shiftMonth(month, -1))}><Icon name="right" className="-scale-x-100" /></Button>
          <Button variant="quiet" icon aria-label="Mes siguiente" onClick={() => go(shiftMonth(month, 1))}><Icon name="right" /></Button>
          {add && <Button variant="primary" onClick={add} className="max-lg:hidden"><Icon name="plus" />Nueva</Button>}
        </div>
        <div className="grid gap-3 px-4">
          {!church.usesPreaching && <Notice title="Tu iglesia no usa predicación">{church.canConfigure ? 'Actívala en Ajustes para planear predicadores y temas.' : 'Quien administra la iglesia puede activarla en Ajustes.'}</Notice>}
          {church.usesPreaching && plan.isPending && <p role="status" className="m-0 text-text-2">Cargando predicaciones…</p>}
          {plan.isError && !plan.data && (
            <>
              <Notice tone="warn" icon="alert" role="alert" title="No se pudo cargar el mes">Revisa tu conexión e inténtalo de nuevo.</Notice>
              <Button variant="quiet" onClick={() => void plan.refetch()}>Reintentar</Button>
            </>
          )}
          {plan.data?.length === 0 && <p className="m-0 text-text-2">No hay servicios en {monthTitle(month).toLowerCase()}. {church.canEdit ? 'Crea el primero con «Nueva»: no necesita setlist ni director.' : ''}</p>}
          {plan.data && plan.data.length > 0 && <ul aria-label="Predicaciones del mes" className="m-0 grid list-none gap-2 p-0">{plan.data.map((item) => <Row key={item.service.id} item={item}
            // Los servicios de fechas pasadas son un registro: la API tampoco los modifica.
            onEdit={church.canEdit && item.service.date >= today ? () => setOpenId(item.service.id) : undefined} />)}</ul>}
        </div>
      </main>
      <Sheet open={Boolean(open)} onClose={() => setOpenId(null)} title={open ? `${formatDay(open.service.date)}${slotText[open.service.slot]}` : 'Predicación'}>
        {open && <Editor key={open.service.id} item={open} onClose={() => setOpenId(null)} />}
      </Sheet>
    </AppShell>
  )
}

/** Todo lo de la predicación a la vista; quien edita toca la tarjeta y entra directo a cambiarla. */
function Row({ item, onEdit }: { item: PreachingPlanItem; onEdit?: () => void }) {
  const { service, preaching } = item
  return (
    <li className="relative grid min-h-20 grid-cols-[4rem_1fr] items-start gap-3 rounded-lg bg-surface p-3">
      <span className="grid h-14 place-items-center rounded-md bg-accent-soft px-1 text-center font-display text-sm leading-tight font-extrabold text-accent-soft-text">{formatDay(service.date)}</span>
      <div className="grid min-w-0 gap-1">
        <span className="font-display text-lg leading-tight font-extrabold">{preaching?.topic || 'Sin tema'}</span>
        <span className="text-[0.8125rem] text-text-2">{preaching?.preacher?.name ?? 'Sin predicador'}{slotText[service.slot]}</span>
        {preaching && preaching.passages.length > 0 && <span className="text-[0.8125rem] font-semibold text-accent-soft-text">{preaching.passages.join(' · ')}</span>}
        {preaching?.notes && <Notes notes={preaching.notes} />}
      </div>
      {onEdit && <button type="button" aria-label={`Editar predicación del ${formatDay(service.date)}${slotText[service.slot]}`} onClick={onEdit} className="absolute inset-0 cursor-pointer rounded-lg border-0 bg-transparent" />}
    </li>
  )
}

/** La hoja de una fecha: el formulario de la predicación y, desde ahí, el intercambio de predicador. */
function Editor({ item, onClose }: { item: PreachingPlanItem; onClose: () => void }) {
  const [swapping, setSwapping] = useState(false)
  const preaching = item.preaching
  const data = { serviceId: item.service.id, preacher: null, topic: '', passages: [], canSeeNotes: true, notes: '', ...preaching }
  const service = { ...item.service, director: null, songCount: 0 } satisfies Service
  if (swapping && preaching?.preacher) return <SwapBody service={service} current={preaching.preacher} onClose={() => setSwapping(false)} onDone={onClose} />
  return (
    <div className="grid gap-2">
      <EditBody service={service} data={data} onClose={onClose} onDone={onClose} />
      {preaching?.preacher && <Button variant="quiet" block onClick={() => setSwapping(true)}>Intercambiar predicador con otra fecha</Button>}
    </div>
  )
}
