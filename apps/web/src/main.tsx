/// <reference types="vite/client" />
import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Route, Routes } from 'react-router'
import { ClerkApp } from './ClerkApp'
import { markDevelopment } from './dev-mark'
import { ProposalPage } from './proposal/ProposalPage'
import { PublicLinkPage } from './share/PublicLinkPage'
import { watchInstall } from './install'
import { persistCache, restoreCache } from './offline-cache'
import { registerServiceWorker } from './pwa'
import { SongListPage } from './share/SongListPage'
import { SongbookPage } from './share/SongbookPage'
import { Toaster, initAppearance } from './ui'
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
          {/* Lista pública de cantos de la iglesia: sin Clerk ni sesión. */}
          <Route path="/cantos" element={<SongListPage />} />
          <Route path="*" element={<ClerkApp publishableKey={import.meta.env.VITE_CLERK_PUBLISHABLE_KEY} />} />
        </Routes>
        {/* Avisos breves que siguen a la vista al cambiar de pantalla (`showToast`). */}
        <Toaster />
      </QueryClientProvider>
    </BrowserRouter>
  </StrictMode>,
)
