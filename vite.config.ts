import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import { crx } from '@crxjs/vite-plugin'
import manifest from './manifest.config.ts'

// InboxSDK's page-world script must ship as a plain file at the extension root
// (its background helper injects it by filename via chrome.scripting — see
// src/background.ts). It's prebuilt; copy it through unbundled.
function inboxSdkPageWorld(): Plugin {
  return {
    name: 'emailito:inboxsdk-pageworld',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'pageWorld.js',
        source: readFileSync('node_modules/@inboxsdk/core/pageWorld.js', 'utf8'),
      })
    },
  }
}

export default defineConfig({
  plugins: [crx({ manifest }), inboxSdkPageWorld()],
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
