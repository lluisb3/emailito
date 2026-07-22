import { defineManifest } from '@crxjs/vite-plugin'
import pkg from './package.json'

// emailito — privacy-first AI email drafting inside Gmail and Outlook web.
// Least-privilege by design: no mail OAuth scopes, no mail API. The content
// script only reads the email already rendered on the page. Inference happens
// either fully on-device (offscreen document) or via the user's own Anthropic
// key (cloud opt-in) — never through a server we control.
export default defineManifest({
  manifest_version: 3,
  name: 'emailito',
  description:
    'Write email replies with AI that never remembers your email. On-device by default; optional bring-your-own-key cloud.',
  version: pkg.version,
  icons: {
    '16': 'icons/icon-16.png',
    '32': 'icons/icon-32.png',
    '48': 'icons/icon-48.png',
    '128': 'icons/icon-128.png',
  },
  action: {
    default_title: 'emailito — draft a reply',
    default_icon: { '16': 'icons/icon-16.png', '32': 'icons/icon-32.png', '48': 'icons/icon-48.png' },
  },
  // storage: save settings (mode, tone, signature, BYO key) locally.
  // offscreen: run the on-device model in an isolated document with WebGPU.
  permissions: ['storage', 'offscreen'],
  // anthropic.com for cloud mode (user's key); localhost for the Ollama on-device
  // engine. Both are only contacted when the user picks that mode.
  host_permissions: [
    'https://api.anthropic.com/*',
    'http://localhost/*',
    'http://127.0.0.1/*',
  ],
  // The on-device engine (WebLLM) runs on WebAssembly, which MV3 blocks unless
  // 'wasm-unsafe-eval' is granted for extension pages (the offscreen document).
  content_security_policy: {
    extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
  },
  background: {
    service_worker: 'src/background.ts',
    type: 'module',
  },
  content_scripts: [
    {
      // Outlook web now serves from outlook.cloud.microsoft (new M365 domain);
      // keep office.com/live.com for tenants/accounts still on the old hosts.
      matches: [
        'https://mail.google.com/*',
        'https://outlook.office.com/*',
        'https://outlook.live.com/*',
        'https://outlook.cloud.microsoft/*',
      ],
      js: ['src/content/main.ts'],
      run_at: 'document_idle',
    },
  ],
  options_page: 'src/options/options.html',
  web_accessible_resources: [
    {
      resources: ['src/offscreen/offscreen.html'],
      matches: [
        'https://mail.google.com/*',
        'https://outlook.office.com/*',
        'https://outlook.live.com/*',
        'https://outlook.cloud.microsoft/*',
      ],
    },
  ],
})
