// vite.config.ts - settings for Vite, the "build tool" that turns the TypeScript in
// src/ into the plain JavaScript a browser can run.
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  // GitHub Pages serves this project from a SUBFOLDER:
  //   https://coolcmo.github.io/antenna-bench/
  // "base" is glued onto the front of every file address. If you rename the repo or
  // move to Cloudflare, change this to match ('/' when the site is not in a subfolder).
  base: '/antenna-bench/',

  // Teaches Vite to understand JSX, the HTML-looking syntax in .tsx files.
  plugins: [react()],

  // Build the background solver as a modern JavaScript module.
  worker: { format: 'es' },

  // The 3D library is about 1 MB and loads separately, so raise the size warning.
  // "license" collects the notices of every library we use into one file, which the
  // About box links to.
  build: { chunkSizeWarningLimit: 1200, license: { fileName: 'third-party-licenses.txt' } },
})
