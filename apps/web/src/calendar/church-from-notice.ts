import { useEffect } from 'react'
import { useSearchParams } from 'react-router'
import { getActiveChurch } from './active-church'
import { useSwitchChurch } from './api'

/** Un aviso abre lo de la iglesia que lo mandó (`?iglesia=`), que puede no ser la que está elegida. */
export function useChurchFromNotice() {
  const [params, setParams] = useSearchParams()
  const from = params.get('iglesia')
  const switchTo = useSwitchChurch()
  useEffect(() => {
    if (!from) return
    if (from !== getActiveChurch()) switchTo(from)
    setParams({}, { replace: true })
  }, [from, switchTo, setParams])
}
