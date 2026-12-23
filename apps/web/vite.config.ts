import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vitest/config'
import { serviceWorkerBuild } from './sw-build.ts'

export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorkerBuild()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:3001' },
  },
  test: { environment: 'jsdom' },
})
