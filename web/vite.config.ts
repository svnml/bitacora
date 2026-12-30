import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  // Los labs viven fuera de web/ y se leen directamente desde ahí.
  server: { fs: { allow: ['..'] } },
  // La CSP de nginx no admite fuentes incrustadas como data:.
  build: { assetsInlineLimit: 0 },
  test: { environment: 'jsdom' },
})
