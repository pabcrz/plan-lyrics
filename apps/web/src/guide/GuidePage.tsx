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

/** Una línea por rol: lo que puede hacer cada quien lo muestra la lista de partes de abajo; los permisos de verdad los decide el servidor. */
const SUMMARY: Record<Role, string> = {
  MEMBER: 'Consultas los servicios, las letras y el modo en vivo.',
  EDITOR: 'Además armas servicios, setlists y canciones, y compartes con tu equipo.',
  ADMIN: 'Además administras las personas, los accesos y los ajustes.',
}

function YourRole({ church }: { church: Church }) {
  const role: Role = church.canConfigure ? 'ADMIN' : church.canEdit ? 'EDITOR' : 'MEMBER'
  const title = `Tu rol: ${ROLE_LABEL[role]}`
  return (
    <section aria-label={title} className="mx-4 mt-4 grid gap-0.5 rounded-lg bg-accent-soft px-4 py-3 text-accent-soft-text">
      <h2 className="m-0 font-display text-lg font-extrabold">{title}</h2>
      <p className="m-0 text-sm">{SUMMARY[role]}</p>
    </section>
  )
}

function Topics({ church }: { church: Church }) {
  const topics = TOPICS.filter((topic) => !topic.needs || church[topic.needs])
  return (
    <>
      <PageHeader title="Guía" />
      <YourRole church={church} />
      {/* Con una sola parte (un integrante) no hay nada que elegir: sus pasos van directo, sin una lista de un elemento. */}
      {topics.length === 1 ? <StepList topic={topics[0]!} /> : (
        <ul aria-label="Partes de la guía" className="m-4 list-none divide-y divide-line overflow-hidden rounded-lg bg-surface p-0">
          {topics.map((topic) => (
            <li key={topic.id}>
              <Link to={`/guia/${topic.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3 text-text no-underline hover:bg-surface-2">
                <span className="grid flex-1"><b>{topic.title}</b><small className="text-sm text-text-2">{topic.hint}</small></span>
                <Icon name="right" className="text-text-3" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function Steps({ topic }: { topic: Topic }) {
  return (
    <>
      <PageHeader title={topic.title} back="/guia" backLabel="Volver a la guía" />
      <StepList topic={topic} />
    </>
  )
}

/** Las partes de un tema, plegadas: se ven sus títulos y se abre la que se necesita (la primera ya viene abierta). */
function StepList({ topic }: { topic: Topic }) {
  return (
    <div className="grid gap-3 p-4">
      {topic.parts.map((part, partIndex) => (
        <details key={part.title} open={partIndex === 0} className="group rounded-lg bg-surface">
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 [&::-webkit-details-marker]:hidden">
            <h2 className="m-0 flex-1 font-display text-lg font-extrabold">{part.title}</h2>
            <Icon name="down" className="flex-none text-text-3 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
          </summary>
          <ol className="m-0 grid list-none gap-3 px-4 pt-1 pb-4">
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
        </details>
      ))}
      {topic.link && <Link to={topic.link.to} className="flex min-h-touch-lg items-center justify-center rounded-md bg-accent font-semibold text-on-accent no-underline hover:bg-accent-hover">{topic.link.label}</Link>}
    </div>
  )
}
