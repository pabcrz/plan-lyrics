import { useEffect } from 'react'
import { useLocation, useNavigationType } from 'react-router'

/** Una pantalla que se abre empieza arriba; al regresar (atrás) no se toca el desplazamiento. Va una vez, en la raíz. */
export function ScrollToTop() {
  const { pathname } = useLocation()
  const type = useNavigationType()
  useEffect(() => {
    if (type !== 'POP') window.scrollTo(0, 0)
  }, [pathname, type])
  return null
}
