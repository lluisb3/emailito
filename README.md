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

> On-device mode downloads the model on first use (hundreds of MB–GB, cached
> afterward) and needs a WebGPU-capable browser (recent Chrome/Edge).

## Architecture

```
content script (Gmail DOM only)  ⇄  background service worker (router)
        │                                     ├─ cloud: fetch Anthropic (your key)
        │                                     └─ local: offscreen document (WebLLM/WebGPU)
        └─ Shadow-DOM panel UI
```

| File | Role |
|------|------|
| `src/content/gmail.ts` | content-script entry, wires UI ⇄ background |
| `src/content/gmail-dom.ts` | **only** place that touches Gmail's DOM (brittle layer) |
| `src/content/panel.ts` | Shadow-DOM panel + launcher UI |
| `src/background.ts` | router; manages offscreen lifecycle; holds no content |
| `src/offscreen/offscreen.ts` | on-device WebLLM engine |
| `src/core/cloud.ts` | Anthropic call (BYO key), used by background |
| `src/core/prompt.ts` | shared prompt building (tone/instruction/signature) |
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
- [ ] Multi-provider cloud (BYO key for OpenAI / Gemini alongside Claude):
      one API adapter per provider, and the extra hosts added as
      *optional* host permissions requested only when the user picks that
      provider — the default install keeps today's minimal allowlist.
- [ ] "Max Trust" cloud tier: open-weight model in a confidential-computing
      (TEE) enclave with remote attestation, à la Apple Private Cloud Compute.
- [x] Whole-thread summarization (on-device by default — the private
      alternative to Gmail's cloud AI overview).

## Versioning

Semver pre-1.0: **minor** per feature merged to `main`, **patch** per
bug-fix, **1.0.0** at Chrome Web Store publish. Release history lives in
[CHANGELOG.md](CHANGELOG.md).

## Status

Working on Gmail + Outlook web with all four engines, streaming, and full
branding. Builds and typechecks. Not yet published to any store.
