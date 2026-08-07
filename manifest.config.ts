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
    // Clicking opens settings (see the onClicked handler in background.ts).
    // Drafting starts from the launcher inside the mail tab, so the tooltip
    // must not promise something the click does not do.
    default_title: 'emailito — settings',
    default_icon: { '16': 'icons/icon-16.png', '32': 'icons/icon-32.png', '48': 'icons/icon-48.png' },
  },
  // storage: save settings (mode, tone, signature, BYO key) locally.
  // offscreen: run the on-device model in an isolated document with WebGPU.
  // scripting: lets the background inject InboxSDK's pageWorld.js into Gmail
  //   (MAIN world) — required by the hardened Gmail reader. Gmail only.
  permissions: ['storage', 'offscreen', 'scripting'],
  // anthropic.com for cloud mode (user's key); localhost for the Ollama on-device
  // engine. Both are only contacted when the user picks that mode. mail.google.com
  // is needed by chrome.scripting for the InboxSDK injection above — it grants
  // access to a page the content script already runs on, nothing new. Deliberately
  // ABSENT: api.inboxsdk.com — InboxSDK's telemetry is disabled in code
  // (gmail-inboxsdk.ts) and never granted a host permission here.
  host_permissions: [
    'https://api.anthropic.com/*',
    'https://mail.google.com/*',
    'http://localhost/*',
    'http://127.0.0.1/*',
  ],
  // The on-device engine (WebLLM) runs on WebAssembly, which MV3 blocks unless
  // 'wasm-unsafe-eval' is granted for extension pages (the offscreen document).
  // The wasm runtimes themselves are BUNDLED in the package (public/webllm-wasm,
  // fetched at build time) — MV3 forbids fetching executable code at runtime,
  // and the offscreen document loads them via chrome.runtime.getURL ('self').
  //
  // connect-src makes the "your email never leaves this machine" promise
  // browser-enforced, not just code-reviewed: extension pages (offscreen,
  // background, options) can only ever reach
  //   - api.anthropic.com        cloud mode (user's own key, opt-in)
  //   - huggingface.co + *.hf.co WebLLM weight/config downloads (GET only;
  //                              model weights are data, not code; *.hf.co
  //                              covers the regional CDNs, e.g.
  //                              us.aws.cdn.hf.co, cas-bridge.xethub.hf.co)
  //   - localhost/127.0.0.1      Ollama (any port — the URL is configurable)
  // Anything else is blocked by Chrome even if code (ours or a dependency's)
  // tried. Email content only ever flows to the first and last of these, and
  // only in the mode the user explicitly picked.
  content_security_policy: {
    extension_pages:
      "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; " +
      "connect-src 'self' https://api.anthropic.com https://huggingface.co https://*.hf.co " +
      'http://localhost:* http://127.0.0.1:*',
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
