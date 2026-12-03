import { useLocation, useNavigate } from 'react-router'

/**
 * Vuelve a la pantalla anterior sin apilar otra (así «atrás» nunca da vueltas). Si se entró directo a esta dirección,
 * no hay a dónde volver dentro de la app: va a `fallback` reemplazando la entrada.
 */
export function useGoBack() {
  const navigate = useNavigate()
  const first = useLocation().key === 'default'
  return (fallback: string, state?: unknown) => void (first ? navigate(fallback, { replace: true, state }) : navigate(-1))
}
