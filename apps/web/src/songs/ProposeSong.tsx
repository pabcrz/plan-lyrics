import { useState } from 'react'
import { useChurch } from '../calendar/api'
import type { Lyrics } from '../lyrics/lyrics-model'
import { Button, Notice, Sheet, showToast } from '../ui'
import { useProposeSong } from './songs-api'

/** Un canto que solo tiene esta iglesia: quien lo edita puede proponerlo a General y ve cómo va su propuesta. */
export function ProposeSong({ songId, title, state }: { songId: string; title: string; state: Lyrics['propose'] }) {
  const propose = useProposeSong()
  const church = useChurch()
  const [confirming, setConfirming] = useState(false)
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState('')
  if (!state) return null
  const own = `Este canto es solo de ${church.data?.name ?? 'esta iglesia'}.`

  async function confirm() {
    setSending(true)
    setFailure('')
    try {
      const result = await propose(songId)
      setConfirming(false)
      if (result === 'sent') showToast('Propuesta enviada')
    } catch {
      setFailure('No se pudo enviar la propuesta. Inténtalo de nuevo.')
    }
    setSending(false)
  }

  if (state === 'sent') return <Notice tone="info" icon="info" title="Propuesto a General.">Está en revisión. Puedes seguir editándolo: se revisa lo último que guardes.</Notice>
  if (state === 'original') return <Notice tone="info" icon="info" title={own}>Es un arreglo y su original también es solo de esta iglesia. Para proponerlo a General, primero debe entrar el original.</Notice>
  return (
    <>
      {state === 'rejected'
        ? <Notice tone="info" icon="info" title="La propuesta a General no se aceptó.">El canto sigue en tu iglesia, sin cambios. Puedes volver a proponerlo.</Notice>
        : <Notice tone="info" icon="info" title={own}>Puedes proponerlo a General para que lo usen todas las iglesias.</Notice>}
      <Button variant="secondary" block onClick={() => { setFailure(''); setConfirming(true) }}>Proponer a General</Button>
      <Sheet open={confirming} onClose={() => setConfirming(false)} title={`¿Proponer «${title}» a General?`}>
        <div className="grid gap-3">
          <p className="m-0 text-[0.9375rem] text-text-2">Se envía lo que está guardado. Quien administra la plataforma lo revisa y decide si entra a General; mientras tanto, nada cambia en tu iglesia.</p>
          {failure && <Notice tone="warn" icon="alert" role="alert">{failure}</Notice>}
          <Button variant="primary" block loading={sending} onClick={() => void confirm()}>Enviar propuesta</Button>
          <Button variant="quiet" block onClick={() => setConfirming(false)}>Cancelar</Button>
        </div>
      </Sheet>
    </>
  )
}
