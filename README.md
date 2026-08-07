<p align="center">
  <img src="branding/emailito-logo.svg" alt="emailito" width="320" />
</p>

<p align="center">
  Privacy-first AI email reply assistant that lives inside Gmail and Outlook.<br />
  <strong>On-device by default — your email never leaves your machine.</strong>
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/emailito/plchfkkkjnfgibiplmmnmjioibkfdoep"><strong>Install from the Chrome Web Store</strong></a>
  ·
  <a href="https://lluisb3.github.io/emailito/">Website</a>
</p>

Drafts and summaries come back in **the language of the email** — no setting,
the model is told to match. How well it writes that language depends on its
size: at 3B the big Romance languages are good, harder ones like German are
recognisably right but rough, and a 7B/8B or Claude closes the gap. See the
[model guide](https://lluisb3.github.io/emailito/models.html#languages).

## The privacy model (read this)

emailito is **not** end-to-end encrypted, and it never claims to be. An AI has
to *read* your email to draft a reply, so the honest promise is different:

- **On-device mode (default):** a small language model runs **inside your browser**
  (WebGPU / [WebLLM](https://github.com/mlc-ai/web-llm)) in an isolated offscreen
  document. Your email content **never touches the network** — not our servers,
  not Anthropic's, nowhere. This is the *"even we can't see it"* tier.
- **Claude mode (cloud, explicit opt-in):** your browser calls the Anthropic API
  **directly, with your own API key**. There is **no backend of ours** in the
  path, so there is nothing for us to log, store, or leak. Anthropic does not
  train on API inputs by default, but your email **is** processed in plaintext
  on their servers to draft the reply — a *contractual* guarantee, not a
  cryptographic one. That's why on-device is the default.

No Gmail OAuth scopes, no Gmail API, no server. The content script only reads the
email already rendered on the page (least privilege — and it sidesteps Google's
CASA security audit entirely).

## Develop / build

```bash
npm install
npm run build      # typechecks, then builds to ./dist
npm run dev        # Vite dev server with HMR
```

## Load in Chrome/Edge

1. `npm run build`
2. Open `chrome://extensions`, enable **Developer mode** (top right).
3. Click **Load unpacked** and select the `dist/` folder.
4. The settings page opens on install — set your default mode (and, for Claude
   mode, paste your Anthropic key).
5. Open Gmail, open an email, click the floating **✍️** button, describe the
   reply you want, and **Generate**. Review, then **Insert into reply**.

> Browser mode downloads the model on first use — about 2 GB for the Qwen 2.5
> 3B default, cached afterward — and needs a WebGPU-capable browser (recent
> Chrome/Edge) with roughly 3 GB of free VRAM. Smaller and larger models are
> selectable in settings; see the
> [model-choice guide](https://lluisb3.github.io/emailito/models.html).

## Architecture

```
content script (Gmail / Outlook web)  ⇄  background service worker (router)
        │                                   ├─ Browser: offscreen doc (WebLLM/WebGPU)
        │                                   ├─ Ollama:  fetch localhost (loopback only)
        │                                   └─ Claude:  fetch api.anthropic.com (your key)
        └─ Shadow-DOM panel UI
```

| File | Role |
|------|------|
| `src/content/main.ts` | content-script entry; picks a mail adapter by hostname |
| `src/content/adapter.ts` | the interface Gmail and Outlook each implement |
| `src/content/gmail-inboxsdk.ts` | Gmail reading via InboxSDK (telemetry disabled) |
| `src/content/gmail-dom.ts` | Gmail selector fallback — the brittle layer |
| `src/content/outlook-dom.ts` | Outlook-web reading |
| `src/content/compose-insert.ts` | draft insertion, shared so it can't drift per client |
| `src/content/capability.ts` | WebGPU probe that resolves `auto` to a real engine |
| `src/content/panel.ts` | Shadow-DOM panel + launcher UI |
| `src/background.ts` | router; manages offscreen lifecycle; holds no content |
| `src/offscreen/offscreen.ts` | on-device WebLLM engine (WebGPU) |
| `src/core/cloud.ts` | Anthropic call (BYO key) |
| `src/core/ollama.ts` | local Ollama call (refuses non-loopback URLs) |
| `src/core/prompt.ts` | prompt building + draft sanitising, shared by all engines |
| `src/core/messages.ts` | message protocol across the three extension contexts |
| `src/core/webgpu.ts` | WebGPU failure reasons + their wording, shared by panel and settings |
| `src/core/language.ts` | detects the thread's language so the prompt can name it |
| `src/core/stream.ts` | line-stream reader for SSE (Claude) and NDJSON (Ollama) |
| `src/core/settings.ts`, `types.ts` | settings storage/migrations, shared domain types |
| `src/options/` | settings + privacy explainer |

## Roadmap

- [x] **Outlook web** support in the extension (plus an Office.js add-in scaffold — see [OUTLOOK.md](OUTLOOK.md)).
- [x] Token streaming into the panel for faster perceived responses.
- [x] ~~Per-contact tone memory (stored locally)~~ — shipped in 0.4, then
      removed in 0.5.2: keeping a map of correspondent addresses contradicted
      the "never remembers your email" promise.
- [x] Harden Gmail DOM reading with [InboxSDK](https://www.inboxsdk.com/)
      (telemetry disabled; legacy selectors kept as automatic fallback).
- [x] Cloud setup card: clarify that Claude mode needs *API credit* from
      console.anthropic.com — a separate balance from a Claude.ai / Claude
      Code subscription ("I have Claude Pro, why doesn't my key work?" is a
      predictable support question). Also renamed the mode "Cloud" → "Claude"
      across the UI (0.8.2).
- [x] Chrome Web Store submission at 1.0.0, and a landing page at
      [lluisb3.github.io/emailito](https://lluisb3.github.io/emailito/) with a
      [model-choice guide](https://lluisb3.github.io/emailito/models.html)
      (VRAM per on-device model, replies vs summaries, how to size your GPU).
- [x] **Published**, and the landing page's install button points at the
      listing. The CTA is now plain markup in `docs/index.html` — the
      `STORE_URL` placeholder and the script that un-hid the button are gone,
      so the button also works with JavaScript disabled.
- [x] Marquee promo tile (1400×560) — `store/promo-tile-marquee.html`, with
      all three engines inside and outside the "your machine" boundary.
      `npm run tiles` renders both store tiles from their HTML sources and
      asserts the dimensions, so they cannot drift from the landing page's
      palette or come out the wrong size.
- [x] **Test / download / remove for the browser engine** — the three controls
      Ollama users always had. Test is the WebGPU counterpart of the connection
      test (usable adapter and which GPU, f16 or the substituted f32 build, model
      already cached, VRAM needed, storage quota); Download is the browser's
      `ollama pull`, so the multi-gigabyte wait happens in settings instead of
      mid-draft; Remove deletes the weights again and verifies they are gone.
      All three run inside the offscreen document, so they exercise the real
      engine rather than a lookalike. The dropdown's VRAM figures are now
      generated from WebLLM's own records (`src/core/model-vram.json`) and switch
      to the f32 numbers on adapters without f16 — the hand-written ones had
      drifted by up to 1.4 GB. The section is now "Browser model (WebGPU)":
      "On-device" described Ollama just as well and read as if it were the only
      local option (1.1.0).
- [ ] Promo video for the listing (a YouTube URL on the Store listing tab).
      Shoot the offline demo: draft a reply, disconnect the network, draft
      another. No competitor can film that. If it also goes on the landing
      page it must be self-hosted in `docs/img/` — a YouTube embed would
      falsify the page's own colophon ("loads no fonts, scripts, or assets
      from anyone else").
- [x] Official URL — the store's dropdown does accept a path-scoped Search
      Console property, so no custom domain was needed. Verified with the
      HTML-file method; `docs/google603ac5804d90c1e5.html` must stay put or
      the property un-verifies.
- [ ] Interface localization — Spanish, French, Italian, German — via MV3
      `_locales` + `chrome.i18n`, plus the store listing's own per-locale copy.
      Note what is *not* missing: the **drafts already follow the language of
      the email**. `buildSystemPrompt` tells the model "Match the language of
      the incoming email" (and "Match the language of the thread" for
      summaries), which is part of why Qwen 2.5 is the default browser model —
      Llama 3.2 officially covers eight languages, Qwen 2.5 covers far more.
      English-only is emailito's own UI: panel labels, tone names, settings.
- [ ] Multi-provider cloud (BYO key for OpenAI / Gemini alongside Claude):
      one API adapter per provider, and the extra hosts added as
      *optional* host permissions requested only when the user picks that
      provider — the default install keeps today's minimal allowlist.
- [ ] "Max Trust" cloud tier: open-weight model in a confidential-computing
      (TEE) enclave with remote attestation, à la Apple Private Cloud Compute.
- [x] Whole-thread summarization (on-device by default — the private
      alternative to Gmail's cloud AI overview).

## Versioning

Before 1.0.0: **minor** per feature merged to `main`, **patch** per bug-fix,
with the **0.9.x** line reserved for Chrome Web Store launch prep. **1.0.0 is
the store release**; from here it is ordinary semver against the published
extension — **1.x.0** for features, **1.0.x** for fixes. The store rejects a
re-upload that reuses a version it has already seen, so every submission needs
a fresh one. Release history lives in [CHANGELOG.md](CHANGELOG.md).

## Status

Working on Gmail + Outlook web with all four engines, streaming, and full
branding. Builds and typechecks.

**1.0.0 is live on the Chrome Web Store:**
[emailito](https://chromewebstore.google.com/detail/emailito/plchfkkkjnfgibiplmmnmjioibkfdoep).
The landing page at [lluisb3.github.io/emailito](https://lluisb3.github.io/emailito/)
links to it. Remaining launch work is listing-only — marquee tile, promo video,
Official URL — and needs no new package.
