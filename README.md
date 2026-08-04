<p align="center">
  <img src="branding/emailito-logo.svg" alt="emailito" width="320" />
</p>

<p align="center">
  Privacy-first AI email reply assistant that lives inside Gmail and Outlook.<br />
  <strong>On-device by default — your email never leaves your machine.</strong>
</p>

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
- [ ] **On approval: flip `STORE_URL` in `docs/index.html`.** It is one string
      in the inline script at the bottom of the file, currently `'PENDING'`.
      Replacing it with the listing URL un-hides the "Add to Chrome — free"
      button as the primary CTA, demotes "Read the source" to a ghost button,
      and swaps the pending note for "Free and open source." Nothing else
      needs touching — no rebuild, no version bump, since the page is served
      from `docs/` by GitHub Pages and is not part of the extension package.
- [ ] Promo video and marquee tile for the listing, and a custom domain if the
      store's Official URL field rejects a path-scoped Search Console property.
      All three are listing-only fields, editable without a new package.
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

**1.0.0 is submitted to the Chrome Web Store and pending review.** Until it is
approved the landing page shows a "pending review" note in place of the install
button — see the roadmap above for the one-string change that flips it.
