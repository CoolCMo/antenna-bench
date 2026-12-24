// vite.config.ts - settings for Vite, the "build tool" that turns the TypeScript in
// src/ into the plain JavaScript a browser can run.
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  // "base" is glued onto the front of every file address. The site has an address to itself
  // (https://bench.qdflabs.com), so that's just "/".
  base: '/',

  // Teaches Vite to understand JSX, the HTML-looking syntax in .tsx files.
  plugins: [react()],

  // Build the background solver as a modern JavaScript module.
  worker: { format: 'es' },

  // The 3D library is about 1 MB and loads separately, so raise the size warning.
  // "license" collects the notices of every library we use into one file, which the
  // About box links to.
  build: { chunkSizeWarningLimit: 1200, license: { fileName: 'third-party-licenses.txt' } },
})
