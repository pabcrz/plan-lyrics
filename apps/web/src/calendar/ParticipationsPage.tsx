import { useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Avatar, Button, Icon, Notice, Segmented, Sheet, Switch } from '../ui'
import { ChurchGate, PageHeader, TopBar } from './ChurchGate'
import { ApiError, usePeople, usePersonActions } from './api'
import { formatDay } from './dates'
import type { Church, Person } from './model'
import { PersonList } from './PeopleSheet'
import { useParticipations, useSaveParticipation, type RoleParticipation } from './participations-api'
import { NewRoleSheet, RemoveRoleSheet } from './RoleSheets'
import { useRoleActions } from './roles-api'

const count = (n: number) => `${n} ${n === 1 ? 'persona' : 'personas'}`
const card = 'overflow-hidden rounded-lg bg-surface'
const heading = 'm-0 font-display text-xl font-extrabold'

/** Resumen de una línea para la lista de roles. */
function summary({ team, takeTurns }: RoleParticipation) {
  const names = team.map((person) => person.name.split(' ')[0]).join(', ')
  if (team.length === 1) return `Siempre: ${names}`
  return `${takeTurns ? 'Se turnan' : 'Van todos'}: ${names}`
}

/** Dicen quién toca en las próximas fechas: solo para quien edita los servicios. */
function onlyEditors(church: Church, page: ReactNode) {
  return church.canEdit ? page : (
    <Shell church={church} title="Participaciones" back="/" backLabel="Volver al inicio">
      <Notice>Solo quien edita los servicios ve las participaciones y la rotación.</Notice>
    </Shell>
  )
}

export function ParticipationsPage() {
  return <ChurchGate>{(church) => onlyEditors(church, <RolesList church={church} />)}</ChurchGate>
}

export function RoleParticipationPage() {
  const { roleId = '' } = useParams()
  return <ChurchGate>{(church) => onlyEditors(church, <RoleDetail church={church} roleId={roleId} />)}</ChurchGate>
}

function Shell({ church, title, back, backLabel, children }: { church: Church; title: string; back: string; backLabel: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-[480px] sm:max-w-[720px] flex-col">
      <TopBar name={church.name} />
      <PageHeader title={title} back={back} backLabel={backLabel} />
      <div className="grid flex-1 content-start gap-5 p-4">{children}</div>
    </main>
  )
}

function RolesList({ church }: { church: Church }) {
  const roles = useParticipations()
  const navigate = useNavigate()
  const { createRole } = useRoleActions()
  const [adding, setAdding] = useState(false)
  return (
    <Shell church={church} title="Participaciones" back="/ajustes" backLabel="Volver a ajustes">
      <p className="m-0 text-sm text-text-2">Quién entra en cada rol al crear un servicio: todo el equipo, o una persona por turno.</p>
      {roles.isPending && <p role="status" className="m-0 text-sm text-text-3">Cargando roles…</p>}
      {roles.error && <Notice tone="warn" icon="alert" role="alert">No se pudieron cargar las participaciones. Inténtalo de nuevo más tarde.</Notice>}
      {roles.data && (
        <>
          {roles.data.length === 0 && <p className="m-0 text-sm text-text-3">Esta iglesia no tiene roles musicales.</p>}
          <ul aria-label="Roles" className={`m-0 grid list-none p-0 ${roles.data.length > 0 ? card : ''}`}>
            {roles.data.map((role) => {
              return (
                <li key={role.roleId} className="border-b border-line last:border-b-0">
                  <button type="button" onClick={() => void navigate(`/participaciones/${encodeURIComponent(role.roleId)}`)}
                    className="flex min-h-16 w-full cursor-pointer items-center gap-2 border-0 bg-transparent px-4 py-3 text-left hover:bg-surface-2">
                    <span className="flex-1">
                      <b className="block font-display text-lg leading-tight font-extrabold">{role.name}</b>
                      {role.team.length > 0 ? <small className="block text-[0.8125rem] text-text-2">{summary(role)}</small>
                        : <small className="block text-[0.8125rem] text-text-3">Sin equipo</small>}
                    </span>
                    <Icon name="right" className="text-text-3" />
                  </button>
                </li>
              )
            })}
          </ul>
          {church.canConfigure && <Button variant="quiet" block onClick={() => setAdding(true)}><Icon name="plus" />Agregar rol</Button>}
        </>
      )}
      <p className="m-0 text-[0.8125rem] text-text-3">
        Una persona puede tener varios roles en un servicio, salvo las combinaciones que la iglesia no permite (se definen en Ajustes).
        Cantar mientras toca piano o guitarra no requiere asignarla también a voces.
      </p>
      <NewRoleSheet open={adding} existing={(roles.data ?? []).map((role) => ({ id: role.roleId, name: role.name }))} onClose={() => setAdding(false)} onCreate={createRole} />
    </Shell>
  )
}

function RoleDetail({ church, roleId }: { church: Church; roleId: string }) {
  const roles = useParticipations()
  const people = usePeople(true)
  const save = useSaveParticipation()
  const navigate = useNavigate()
  const { removeRole } = useRoleActions()
  const [removing, setRemoving] = useState(false)
  const [teamOpen, setTeamOpen] = useState(false)
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const role = roles.data?.find((item) => item.roleId === roleId)
  const editable = church.canEdit

  if (roles.isPending) return <Shell church={church} title="Rol" back="/participaciones" backLabel="Volver a participaciones"><p role="status" className="m-0 text-sm text-text-3">Cargando rol…</p></Shell>
  if (roles.error || !role) {
    return (
      <Shell church={church} title="Rol" back="/participaciones" backLabel="Volver a participaciones">
        <Notice tone="warn" icon="alert" role="alert">{roles.error ? 'No se pudo cargar este rol. Inténtalo de nuevo más tarde.' : 'Este rol no existe en tu iglesia.'}</Notice>
      </Shell>
    )
  }

  async function choose(takeTurns: boolean, onePerService?: boolean) {
    if (busy || (onePerService === undefined && takeTurns === role!.takeTurns)) return
    setBusy(true)
    setFailure('')
    try {
      await save(roleId, takeTurns, onePerService)
    } catch (caught) {
      setFailure(caught instanceof ApiError && caught.status === 403 ? 'No tienes permiso para cambiar las participaciones.' : 'No se pudo guardar el cambio. Inténtalo de nuevo.')
    } finally { setBusy(false) }
  }
  const { team, takeTurns, onePerService } = role

  return (
    <Shell church={church} title={role.name} back="/participaciones" backLabel="Volver a participaciones">
      <p className="m-0 text-sm text-text-2">Participaciones de {role.name.toLowerCase()} en {church.name}.</p>
      {!editable && <Notice title="Solo lectura">Cambiar las participaciones requiere ser editor o administrador de tu iglesia.</Notice>}
      {failure && <Notice tone="warn" icon="alert" role="alert">{failure}</Notice>}

      <section aria-labelledby="team" className="grid gap-2">
        <h2 id="team" className={heading}>Equipo</h2>
        <div className={`${card} flex items-center gap-3 p-3`}>
          <span className="flex-1 text-[0.9375rem]">
            {team.length === 0 ? 'Aún no hay nadie en el equipo.' : `${count(team.length)} en el equipo de ${role.name.toLowerCase()}.`}
            {team.length > 1 && <small className="block text-[0.8125rem] text-text-2">{team.map((person) => person.name).join(', ')}</small>}
          </span>
          {church.canConfigure && <Button variant="quiet" onClick={() => setTeamOpen(true)}>Administrar equipo</Button>}
        </div>
        {team.length === 1 && <p className="m-0 text-[0.9375rem] text-text-2">{team[0]!.name} entra en todos los servicios nuevos.</p>}
        {editable && <Switch label="Una sola persona por servicio" description="El equipo se turna y no se puede agregar a una segunda persona."
          checked={onePerService} disabled={busy} onCheckedChange={(value) => void choose(takeTurns, value)} />}
        {team.length > 1 && (editable && !onePerService ? (
          <Segmented label="En cada servicio" value={takeTurns ? 'turns' : 'all'} onChange={(value) => void choose(value === 'turns')}
            options={[{ value: 'all', label: 'Van todos' }, { value: 'turns', label: 'Se turnan' }]} />
        ) : <p className="m-0 text-sm font-semibold">En cada servicio: {takeTurns ? 'se turnan' : 'van todos'}.</p>)}
        {team.length > 1 && <p className="m-0 text-[0.8125rem] text-text-3">{takeTurns ? 'Una persona por servicio, en orden alfabético y volviendo a empezar.' : 'Todo el equipo entra en cada servicio nuevo.'}</p>}
      </section>

      <section aria-labelledby="preview" className="grid gap-2">
        <h2 id="preview" className={heading}>Próximos servicios</h2>
        <p className="m-0 text-[0.8125rem] text-text-3">Así quedaría este rol. No cambia los servicios que ya existen.</p>
        <ul aria-labelledby="preview" className={`m-0 grid list-none p-0 ${role.preview.length > 0 ? card : ''}`}>
          {role.preview.map((row) => (
            <li key={`${row.date}-${row.slot}`} className="grid grid-cols-[88px_1fr] gap-2 border-b border-line px-3 py-2 text-sm last:border-b-0">
              <b className="font-semibold">{formatDay(row.date)}{row.slot === 'MORNING' ? ' · mañana' : row.slot === 'AFTERNOON' ? ' · tarde' : ''}</b>
              {row.people.length > 0 ? <span>{row.people.map((person) => person.name).join(', ')}</span> : <span className="text-text-3">Sin asignar</span>}
            </li>
          ))}
        </ul>
      </section>

      {church.canConfigure && <Button variant="danger" block onClick={() => setRemoving(true)}>Eliminar rol</Button>}

      <TeamSheet open={teamOpen} onClose={() => setTeamOpen(false)} roleId={role.roleId} roleName={role.name} everyone={people.data ?? []} />
      <RemoveRoleSheet role={removing ? { id: role.roleId, name: role.name } : null} onClose={() => setRemoving(false)}
        onRemove={async (id, confirmed) => { await removeRole(id, confirmed); void navigate('/participaciones') }} />
    </Shell>
  )
}

/** Quién forma el equipo de un rol: alta y baja desde aquí en lugar de entrar a la ficha de cada persona. Solo lo abre quien administra. */
function TeamSheet({ open, onClose, roleId, roleName, everyone }: {
  open: boolean; onClose: () => void; roleId: string; roleName: string; everyone: ReadonlyArray<Person>
}) {
  const { setRoles } = usePersonActions()
  const [adding, setAdding] = useState(false)
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const team = everyone.filter((person) => person.roleIds.includes(roleId)).sort((a, b) => a.name.localeCompare(b.name, 'es'))
  async function change(person: Person, roleIds: string[], problem: string) {
    setBusy(true)
    setFailure('')
    try { await setRoles(person.id, roleIds); setAdding(false) } catch { setFailure(problem) }
    setBusy(false)
  }
  const close = () => { setAdding(false); setFailure(''); onClose() }
  return (
    <Sheet open={open} onClose={close} title={`Equipo de ${roleName.toLowerCase()}`}>
      <div className="grid gap-3">
        {failure && <Notice tone="warn" icon="alert" role="alert">{failure}</Notice>}
        {adding ? (
          <>
            <p className="m-0 text-[0.8125rem] text-text-3">Solo aparecen quienes están en el grupo de alabanza; se marca en la ficha de cada persona.</p>
            <PersonList people={everyone.filter((person) => person.canPlay && !person.roleIds.includes(roleId))} empty="Nadie más del grupo de alabanza falta aquí. Para sumar a otra persona, actívala en «Grupo de alabanza» desde su ficha."
              onSelect={(person) => void change(person, [...person.roleIds, roleId], 'No se pudo agregar al equipo. Inténtalo de nuevo.')} />
            <Button variant="quiet" block onClick={() => setAdding(false)}>Volver al equipo</Button>
          </>
        ) : (
          <>
            {team.length === 0 && <p className="m-0 text-sm text-text-2">Aún no hay nadie. Agrega a quienes ocupan este rol.</p>}
            {team.length > 0 && (
              <ul aria-label="Equipo" className="m-0 list-none overflow-hidden rounded-lg bg-surface-2 p-0">
                {team.map((person) => (
                  <li key={person.id} className="flex min-h-14 items-center gap-3 border-b border-line px-3 last:border-b-0">
                    <Avatar name={person.name} />
                    <b className="flex-1 text-[0.9375rem] font-semibold">{person.name}</b>
                    <Button variant="quiet" icon aria-label={`Quitar a ${person.name} del equipo`} disabled={busy}
                      onClick={() => void change(person, person.roleIds.filter((id) => id !== roleId), 'No se pudo quitar del equipo. Inténtalo de nuevo.')}><Icon name="x" /></Button>
                  </li>
                ))}
              </ul>
            )}
            <Button variant="primary" block onClick={() => setAdding(true)}><Icon name="plus" />Agregar al equipo</Button>
            <Button variant="quiet" block onClick={close}>Listo</Button>
          </>
        )}
      </div>
    </Sheet>
  )
}
