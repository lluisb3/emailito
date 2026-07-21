import { defineConfig } from 'vite'
import { crx } from '@crxjs/vite-plugin'
import manifest from './manifest.config.ts'

export default defineConfig({
  plugins: [crx({ manifest })],
  build: {
    // The offscreen document is loaded by the extension itself (not referenced
    // in the manifest as a page), so register it as an explicit build input.
    rollupOptions: {
      input: {
        offscreen: 'src/offscreen/offscreen.html',
      },
    },
    target: 'esnext',
  },
  // WebLLM ships large wasm/worker assets; don't inline them.
  server: {
    port: 5173,
    strictPort: false,
  },
})
