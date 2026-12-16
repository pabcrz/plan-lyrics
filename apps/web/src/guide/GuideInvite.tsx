import { Link } from 'react-router'
import { Button, Icon } from '../ui'
import { guideSeen } from './guide-seen'

/** Invitación compacta a la guía en Inicio: una fila que se quita al cerrarla o al abrir la guía. */
export function GuideInvite() {
  if (guideSeen.use()) return null
  return (
    <section aria-label="Guía para empezar" className="flex items-center rounded-lg bg-accent-soft text-accent-soft-text">
      <Link to="/guia" className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-lg px-4 text-inherit no-underline">
        <Icon name="info" className="flex-none" />
        <span className="min-w-0 flex-1">¿Primera vez aquí? <b>Ver la guía</b></span>
      </Link>
      <Button variant="quiet" icon aria-label="Cerrar la invitación a la guía" onClick={() => guideSeen.set(true)}><Icon name="x" /></Button>
    </section>
  )
}
