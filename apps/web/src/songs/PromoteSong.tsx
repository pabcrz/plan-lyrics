import { useState } from 'react'
import { ApiError, useChurch } from '../calendar/api'
import type { Lyrics } from '../lyrics/lyrics-model'
import { Button, Notice, Sheet, showToast } from '../ui'
import { usePromoteSong } from './songs-api'

/** Un canto que solo tiene esta iglesia: quien administra la plataforma puede pasarlo a General, tras saber quién lo verá. */
export function PromoteSong({ songId, title, lyrics, visible, onDone }: { songId: string; title: string; lyrics: Lyrics; visible: boolean; onDone: () => void }) {
  const promote = usePromoteSong()
  const church = useChurch()
  const [confirming, setConfirming] = useState(false)
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState('')
  if (!lyrics.toGeneral) return null
  const pages = [visible && 'la lista pública de cantos', lyrics.published && lyrics.sections.length > 0 && 'el cancionero'].filter(Boolean).join(' y ')

  async function confirm() {
    setSending(true)
    setFailure('')
    try {
      await promote(songId)
      onDone()
      showToast('El canto ya está en General')
    } catch (caught) {
      setFailure(caught instanceof ApiError && caught.code === 'Song exists' ? 'General ya tiene un canto con ese título y autor. Usa ese, o cambia el título de este y guárdalo antes de pasarlo.'
        : caught instanceof ApiError && caught.code === 'Original in church' ? 'Es un arreglo y su original también es solo de esta iglesia. Pasa primero el original.'
          : 'No se pudo pasar a General. Inténtalo de nuevo.')
      setSending(false)
    }
  }

  return (
    <>
      <Notice tone="info" icon="info" title={`Este canto es solo de ${church.data?.name ?? 'esta iglesia'}.`}>
        {lyrics.toGeneral === 'original' ? 'Es un arreglo y su original también es solo de esta iglesia. Para pasarlo a General, pasa primero el original.' : 'Puedes pasarlo a General para que lo usen todas las iglesias.'}
      </Notice>
      {lyrics.toGeneral === 'ready' && <Button variant="secondary" block onClick={() => { setFailure(''); setConfirming(true) }}>Pasar a General</Button>}
      <Sheet open={confirming} onClose={() => setConfirming(false)} title={`¿Pasar «${title}» a General?`}>
        <div className="grid gap-3">
          <p className="m-0 text-[0.9375rem] text-text-2">Lo verán y podrán usar todas las iglesias, con su letra y sus acordes. Tu iglesia lo conserva, también en sus setlists. No se puede deshacer.</p>
          {pages && <p className="m-0 text-[0.9375rem] text-text-2">También aparecerá en {pages}.</p>}
          {failure && <Notice tone="warn" icon="alert" role="alert">{failure}</Notice>}
          <Button variant="primary" block loading={sending} onClick={() => void confirm()}>Pasar a General</Button>
          <Button variant="quiet" block onClick={() => setConfirming(false)}>Cancelar</Button>
        </div>
      </Sheet>
    </>
  )
}
