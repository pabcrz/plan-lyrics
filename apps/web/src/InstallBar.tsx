import { Button, Icon } from './ui'
import { useInstall } from './install'

/** Franja para instalar la aplicación en el dispositivo; se puede posponer y desaparece sola una vez instalada. */
export function InstallBar() {
  const { offer, install, postpone } = useInstall()
  if (!offer) return null
  return (
    <div role="region" aria-label="Instalar la aplicación" className="grid gap-2 border-b border-line bg-accent-soft px-4 py-3 text-sm text-accent-soft-text sm:flex sm:items-center sm:gap-3 sm:py-2">
      <p className="m-0 flex min-w-0 flex-1 items-start gap-3 sm:items-center">
        <Icon name="home" className="flex-none" />
        <span>
          {offer === 'prompt'
            ? 'Instala Plan & Lyrics en tu dispositivo: se abre como una app y carga más rápido.'
            : 'Para instalar Plan & Lyrics, toca Compartir y luego «Añadir a pantalla de inicio».'}
        </span>
      </p>
      <div className="flex justify-end gap-2">
        <Button variant="quiet" onClick={postpone}>Ahora no</Button>
        {offer === 'prompt' && <Button variant="primary" onClick={() => void install()}>Instalar</Button>}
      </div>
    </div>
  )
}
