# Changelog

All notable changes to emailito are documented here. Versions follow
[semver](https://semver.org) pre-1.0: **minor** for each feature merged to
`main`, **patch** for bug-fixes, and **1.0.0** when emailito is published to
the Chrome Web Store.

## [0.5.1] — 2026-07-22

- **Bug-Fix:** Chrome's MV3 idle timer killed the service worker ~30s into
  loading a large Ollama model (the load aborted and the panel hung on
  "Loading…"). A keepalive ping now holds the worker for the whole
  generation, the panel surfaces a lost background instead of hanging, and
  the load status is honest about multi-minute big-model loads.

## [0.5.0] — 2026-07-22

- **Ollama onboarding:** guided 3-step setup in settings, model dropdown
  with an "ⓘ Which model?" comparison table (disk, VRAM, email quality,
  from 3B to 32B), and a "Test connection" button that diagnoses a down
  server, a missing model, or the `OLLAMA_ORIGINS` CORS block.
- Default Ollama model is now `qwen2.5:7b` (fits ~6 GB VRAM, clearly
  out-drafts the 3B).
- In-panel setup card when Ollama is unreachable, with retry; friendly
  out-of-memory message suggesting a lighter model.

## [0.4.0] — 2026-07-22

- **Branding:** the emailito robot + em@ilito wordmark (Baloo 2, converted
  to outlines) across the launcher, panel header, settings, cloud
  disclosure modal, README, and the extension/app icons.
- Panel and settings recolored to the brand orange.

## [0.3.0] — 2026-07-21

- **Cloud first-run flow:** choosing Cloud without a key shows an in-panel
  disclosure + key setup card instead of an error; tone memory per contact.

## [0.2.0] — 2026-07-21

- **Outlook web support** (outlook.office.com, outlook.live.com,
  outlook.cloud.microsoft) via a mail-adapter layer over the same
  extension; streaming drafts token-by-token across all engines; Stop /
  Regenerate / Discard.

## [0.1.0] — 2026-07-21

- MVP: privacy-first AI email replies inside Gmail. Four engines (Auto /
  Browser WebLLM / Ollama / bring-your-own-key Claude), on-device by
  default, no storage of email content, no backend.
