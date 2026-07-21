import { defineConfig } from 'vite'
import basicSsl from '@vitejs/plugin-basic-ssl'

// Build/serve the Outlook add-in (separate from the Chrome extension build).
// Office add-ins must be served over HTTPS; in dev we use a self-signed cert
// (trust it once, or use `npx office-addin-dev-certs install` for a CA-trusted
// cert). The task pane imports directly from ../src/core (shared engines/prompt).
export default defineConfig({
  root: 'outlook',
  base: './',
  plugins: [basicSsl()],
  server: {
    port: 3000,
    strictPort: true,
    https: {},
  },
  build: {
    outDir: '../dist-outlook',
    emptyOutDir: true,
    target: 'esnext',
    rollupOptions: {
      input: {
        taskpane: 'outlook/taskpane.html',
        commands: 'outlook/commands.html',
      },
    },
  },
})
