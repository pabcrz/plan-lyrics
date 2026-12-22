import { useState } from 'react'
import { Button, Icon, Notice } from '../ui'
import { usePush } from './push'

type Push = ReturnType<typeof usePush>

/**
 * Cada persona activa los avisos una vez en cada dispositivo. Con `invite` solo se ofrece mientras falta activarlos (el inicio);
 * una vez activos, y para desactivarlos, se usa la campanita (`PushBell`).
 */
export function PushPanel({ push: { state, enable, disable }, invite = false }: { push: Push; invite?: boolean }) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setFailed(false)
    await action().catch(() => setFailed(true))
    setBusy(false)
  }
  if (state === 'loading' || state === 'unsupported') return null
  // La invitación del inicio es una sola fila y solo mientras se pueden activar; lo demás (explicación, bloqueados, iPhone) está en la campanita.
  if (invite) {
    if (state !== 'off') return null
    return (
      <div className="grid gap-2">
        <Button variant="secondary" block loading={busy} onClick={() => void run(enable)}><Icon name="bell" />Activar avisos</Button>
        {failed && <Notice tone="warn" icon="alert" role="alert">No se pudo cambiar los avisos. Inténtalo de nuevo.</Notice>}
      </div>
    )
  }
  const help = 'm-0 text-[0.8125rem] text-text-3'
  if (state === 'ios-browser') return <p className={help}>Para recibir avisos en iPhone, agrega la aplicación a tu pantalla de inicio.</p>
  if (state === 'denied') return <p className={help}>Los avisos están bloqueados. Puedes permitirlos en los ajustes de tu navegador.</p>
  return (
    <div className="grid justify-items-start gap-1.5">
      {state === 'off' ? (
        <>
          <Button variant="secondary" loading={busy} onClick={() => void run(enable)}>Activar avisos</Button>
          <p className={help}>Te avisamos cuando se publique o cambie un servicio en el que participas.</p>
        </>
      ) : (
        <>
          <p className="m-0 text-text-2">Los avisos están activados en este dispositivo.</p>
          <Button variant="quiet" loading={busy} onClick={() => void run(disable)}>Desactivar avisos</Button>
        </>
      )}
      {failed && <Notice tone="warn" icon="alert" role="alert">No se pudo cambiar los avisos. Inténtalo de nuevo.</Notice>}
    </div>
  )
}

export function PushToggle({ invite = false }: { invite?: boolean }) {
  return <PushPanel push={usePush()} invite={invite} />
}
