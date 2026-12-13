import { Link } from 'react-router'
import { Button, Icon } from '../ui'
import { guideSeen } from './guide-seen'

/** Tarjeta de bienvenida en Inicio: se quita al cerrarla o al abrir la guía. */
export function GuideInvite() {
  if (guideSeen.use()) return null
  return (
    <section aria-label="Guía para empezar" className="grid gap-2 rounded-lg bg-accent-soft p-4 text-accent-soft-text">
      <div className="flex items-center gap-2">
        <h2 className="m-0 flex-1 font-display text-lg font-extrabold">¿Primera vez aquí?</h2>
        <Button variant="quiet" icon aria-label="Cerrar la invitación a la guía" onClick={() => guideSeen.set(true)}><Icon name="x" /></Button>
      </div>
      <p className="m-0 text-sm">Aprende lo básico en unos minutos.</p>
      <Link to="/guia" className="flex min-h-touch-lg items-center justify-center rounded-md bg-accent font-semibold text-on-accent no-underline hover:bg-accent-hover">Ver la guía</Link>
    </section>
  )
}
