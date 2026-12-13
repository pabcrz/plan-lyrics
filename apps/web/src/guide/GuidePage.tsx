import { useEffect } from 'react'
import { Link, Navigate, useParams } from 'react-router'
import type { Role } from '../access/access-api'
import { ROLE_LABEL } from '../access/access-model'
import { ChurchGate, PageHeader, TopBar } from '../calendar/ChurchGate'
import type { Church } from '../calendar/model'
import { Icon } from '../ui'
import { guideSeen } from './guide-seen'
import { TOPICS, type Topic } from './topics'

/** La guía: sin tema en la ruta, la lista; con tema, sus pasos. */
export function GuidePage() {
  const { topicId } = useParams()
  const topic = TOPICS.find((item) => item.id === topicId)
  useEffect(() => guideSeen.set(true), [])
  return (
    <ChurchGate>{(church) => (topicId && (!topic || (topic.needs && !church[topic.needs])) ? <Navigate to="/guia" replace /> : (
      <main className="mx-auto max-w-[480px] sm:max-w-[720px]">
        <TopBar name={church.name} />
        {topic ? <Steps topic={topic} /> : <Topics church={church} />}
      </main>
    ))}</ChurchGate>
  )
}

/** Lo que puede hacer cada rol; los permisos de verdad los decide el servidor. */
const CAN: Record<Role, string[]> = {
  MEMBER: ['Ver los servicios, las letras y el modo en vivo'],
  EDITOR: ['Ver los servicios, las letras y el modo en vivo', 'Crear y editar servicios y setlists', 'Editar canciones, letras y acordes', 'Compartir con tu equipo'],
  ADMIN: ['Ver los servicios, las letras y el modo en vivo', 'Crear y editar servicios y setlists', 'Editar canciones, letras y acordes', 'Compartir con tu equipo', 'Administrar las personas y quién tiene acceso', 'Cambiar los ajustes de la iglesia y la rotación'],
}

function YourRole({ church }: { church: Church }) {
  const role: Role = church.canConfigure ? 'ADMIN' : church.canEdit ? 'EDITOR' : 'MEMBER'
  const title = `Tu rol: ${ROLE_LABEL[role]}`
  return (
    <section aria-label={title} className="m-4 mb-0 grid gap-2 rounded-lg bg-accent-soft p-4 text-accent-soft-text">
      <h2 className="m-0 font-display text-lg font-extrabold">{title}</h2>
      <p className="m-0 text-sm">En esta iglesia puedes:</p>
      <ul className="m-0 grid list-none gap-1.5 p-0 text-sm">
        {CAN[role].map((item) => <li key={item} className="flex gap-2"><Icon name="check" width={16} height={16} className="mt-0.5 flex-none" />{item}</li>)}
      </ul>
    </section>
  )
}

function Topics({ church }: { church: Church }) {
  return (
    <>
      <PageHeader title="Guía" />
      <YourRole church={church} />
      <ul aria-label="Partes de la guía" className="m-4 list-none divide-y divide-line overflow-hidden rounded-lg bg-surface p-0">
        {TOPICS.filter((topic) => !topic.needs || church[topic.needs]).map((topic) => (
          <li key={topic.id}>
            <Link to={`/guia/${topic.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3 text-text no-underline hover:bg-surface-2">
              <span className="grid flex-1"><b>{topic.title}</b><small className="text-sm text-text-2">{topic.hint}</small></span>
              <Icon name="right" className="text-text-3" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}

function Steps({ topic }: { topic: Topic }) {
  return (
    <>
      <PageHeader title={topic.title} back="/guia" backLabel="Volver a la guía" />
      <div className="grid gap-6 p-4">
        {topic.parts.map((part) => (
          <section key={part.title} className="grid gap-3">
            <h2 className="m-0 font-display text-lg font-extrabold">{part.title}</h2>
            <ol className="m-0 grid list-none gap-3 p-0">
              {part.steps.map((step, index) => (
                <li key={index} className="flex gap-3">
                  <span aria-hidden="true" className="grid h-7 w-7 flex-none place-items-center rounded-full bg-accent-soft text-sm font-bold text-accent-soft-text">{index + 1}</span>
                  <div className="grid min-w-0 flex-1 gap-2">
                    <p className="m-0">{step.text}</p>
                    {step.shot && <img src={step.shot.src} alt={step.shot.alt} loading="lazy" className="w-full rounded-lg border-2 border-line" />}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        ))}
        <Link to={topic.link.to} className="flex min-h-touch-lg items-center justify-center rounded-md bg-accent font-semibold text-on-accent no-underline hover:bg-accent-hover">{topic.link.label}</Link>
      </div>
    </>
  )
}
