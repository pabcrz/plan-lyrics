/// <reference types="vite/client" />
import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Route, Routes } from 'react-router'
import { markDevelopment } from './dev-mark'
import { ProposalPage } from './proposal/ProposalPage'
import { PublicLinkPage } from './share/PublicLinkPage'
import { watchInstall } from './install'
import { persistCache, restoreCache } from './offline-cache'
import { registerServiceWorker } from './pwa'
import { SongListPage } from './share/SongListPage'
import { SongbookPage } from './share/SongbookPage'
import { Button, Toaster, initAppearance } from './ui'
import { App } from './App'
import { ScrollToTop } from './calendar/ScrollToTop'
import './styles.css'

initAppearance()
markDevelopment()
watchInstall()
registerServiceWorker()

// Lo precargado para leer sin conexión no se descarta a los 5 minutos por no estar en pantalla.
const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })
restoreCache(client)
persistCache(client)
// Página interna del sistema visual: solo existe en desarrollo.
const Reference = import.meta.env.DEV ? lazy(() => import('./ui/Reference')) : null

// Quien abre una página pública no descarga la aplicación con sesión.
const ClerkApp = lazy(() => import('./ClerkApp').then(({ ClerkApp }) => ({ default: ClerkApp }), () => ({ default: Unreachable })))
function Unreachable() {
  return <App authentication={<><Button variant="primary" onClick={() => window.location.reload()}>Reintentar</Button><p role="alert" className="m-0 text-sm text-text-2">No se pudo abrir la aplicación. Revisa tu conexión.</p></>} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ScrollToTop />
      <QueryClientProvider client={client}>
        <Routes>
          {Reference && (
            <Route path="/dev/ui" element={<Suspense fallback={null}><Reference /></Suspense>} />
          )}
          {/* Vista pública de un enlace del ministerio: sin Clerk ni sesión. */}
          <Route path="/m/:token" element={<PublicLinkPage />} />
          {/* Propuesta de setlist de un director sin cuenta: sin Clerk ni sesión. */}
          <Route path="/p/:token" element={<ProposalPage />} />
          {/* Cancionero público: letras publicadas, sin Clerk ni sesión. */}
          <Route path="/cancionero" element={<SongbookPage />} />
          {/* Listas públicas de cantos, la general y la de cada iglesia: sin Clerk ni sesión. */}
          <Route path="/cantos" element={<SongListPage />} />
          <Route path="/cantos/:address" element={<SongListPage />} />
          <Route path="*" element={<Suspense fallback={null}><ClerkApp publishableKey={import.meta.env.VITE_CLERK_PUBLISHABLE_KEY} /></Suspense>} />
        </Routes>
        {/* Avisos breves que siguen a la vista al cambiar de pantalla (`showToast`). */}
        <Toaster />
      </QueryClientProvider>
    </BrowserRouter>
  </StrictMode>,
)
