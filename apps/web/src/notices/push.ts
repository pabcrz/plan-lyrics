import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, useApiFetch } from '../calendar/api'

export type PushState = 'loading' | 'unsupported' | 'ios-browser' | 'denied' | 'off' | 'on'

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
/** En iPhone el navegador solo ofrece avisos a la aplicación agregada a la pantalla de inicio. */
const missing = (): PushState => (/iphone|ipad|ipod/i.test(navigator.userAgent) ? 'ios-browser' : 'unsupported')
const registration = () => navigator.serviceWorker.getRegistration()

/** Cada pantalla que muestra los avisos tiene su propia copia del estado; lo que se activa o desactiva se avisa a las demás. */
const peers = new Set<(state: PushState) => void>()
const publish = (state: PushState) => peers.forEach((set) => set(state))

/** Los avisos de este dispositivo: si están activos y cómo activarlos o quitarlos. */
export function usePush() {
  const api = useApiFetch()
  const [state, setState] = useState<PushState>(() => (supported() ? 'loading' : missing()))
  const save = useCallback((subscription: PushSubscription) => api('/api/me/push-subscription', { method: 'PUT', body: subscription.toJSON() }), [api])

  useEffect(() => { peers.add(setState); return () => { peers.delete(setState) } }, [])

  const checked = useRef(false)
  useEffect(() => {
    if (!supported() || checked.current) return
    checked.current = true
    void registration().then(async (worker) => {
      if (!worker) return setState('unsupported')
      const current = await worker.pushManager.getSubscription()
      if (Notification.permission === 'denied') return setState('denied')
      // Sin llaves en el servidor (503) no se ofrece algo que siempre fallaría; sin red, el botón sí se muestra.
      if (!current && await api('/api/push/key').then(() => false, (error) => error instanceof ApiError && error.status === 503)) return setState('unsupported')
      setState(current ? 'on' : 'off')
      // Se vuelve a guardar para que quede a nombre de la cuenta que está usando el dispositivo.
      if (current) await save(current).catch(() => {})
    }).catch(() => setState('unsupported'))
  }, [api, save])

  const enable = async () => {
    // El permiso se pide primero: Safari solo lo permite justo después del toque.
    if (await Notification.requestPermission() !== 'granted') return publish(Notification.permission === 'denied' ? 'denied' : 'off')
    const { key } = await api<{ key: string }>('/api/push/key')
    const worker = await registration()
    if (!worker) throw new Error('No service worker')
    await save(await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }))
    publish('on')
  }
  const disable = async () => {
    const current = await (await registration())?.pushManager.getSubscription()
    if (current) {
      await api('/api/me/push-subscription', { method: 'DELETE', body: { endpoint: current.endpoint } })
      await current.unsubscribe()
    }
    publish('off')
  }
  return { state, enable, disable }
}
