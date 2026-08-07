# Changelog

All notable changes to emailito are documented here. Versions follow
[semver](https://semver.org). Before 1.0.0 the scheme was pre-release:
**minor** for each feature merged to `main`, **patch** for bug-fixes, with
the **0.9.x** line reserved for Chrome Web Store launch prep.

**1.0.0 is the store release.** From here it is ordinary semver against the
published extension: **1.x.0** for features, **1.0.x** for bug-fixes. There
is no 0.10.x — that line was only ever the plan if features had landed
before launch, and they didn't. Every submission needs a version the store
has not seen before; it rejects a re-upload that reuses one.

## [1.1.2] — 2026-08-07

- **Settings: the sign-off fields are no longer split by an unrelated one.**
  "Your name" and the signature box had the tone dropdown between them, so three
  settings read as a flat list and which of the two won was left to be guessed.
  They are now grouped under "How your replies end", the signature box says
  outright that it replaces the closing line *and* the name, and "Default tone"
  says what it actually governs: where the panel's picker starts, overridable
  per reply. No behaviour changed — the tone default and the name are both still
  load-bearing (the name is what repairs "[Your Name]" placeholders, so it
  cannot be folded into the signature block).
- **Bug-fix: the toolbar icon did nothing when clicked.** The manifest declared
  an action with an icon and the tooltip "emailito — draft a reply", but there
  was no popup and no `onClicked` handler, so the click was dead. It now opens
  settings — the one route Chrome offers no other single click for — and the
  tooltip says so instead of promising drafting, which starts from the launcher
  inside the mail tab.

## [1.1.1] — 2026-08-07

- **Bug-fix: summaries came back in English** whatever language the thread was
  in — shipped that way since summarization landed, and found only because the
  store listing was about to advertise the behaviour. Two causes. The rule
  ("Match the language of the thread") was buried at the head of the
  faithfulness line and simply ignored; and the required output format named an
  English heading, `an "Action items" list`, which anchored the whole summary to
  English. Replies were never affected — their prompt contains no English output
  literal, which is exactly why the two paths diverged.
- **The thread's language is now detected in code, not inferred by the model.**
  `chrome.i18n.detectLanguage` (Chrome's own detector — no permission, no
  network, nothing added to the package) names the language, and the prompt says
  "Write the summary in German." outright, in both the system prompt and the
  final line before generation. Three abstract phrasings were tried first and
  all failed: two were ignored, and the one that illustrated the rule with
  example languages made the model answer *Spanish* threads *in German* — a
  small model treats named examples as targets, not illustrations. Detection is
  discarded below 60% confidence or 40 characters, falling back to the old
  wording. Summary headings now appear in the thread's language
  ("Aktionen:", "Sumario:"), and the browser 3B stopped emitting invented German
  words in replies.

## [1.1.0] — 2026-08-06

*Never submitted to the store: 1.1.1 and 1.1.2 landed the same week, so the
published extension goes 1.0.0 → 1.1.2 and these three entries ship together.*

The browser (WebGPU) engine gets the three controls Ollama users always had —
check it, fetch the model, throw the model away — and stops quoting VRAM figures
that were wrong for the build it actually loads.

- **"Test browser engine"** — the WebGPU counterpart of the Ollama connection
  test. It reports whether a GPU adapter is available (and which GPU, when the
  browser says), whether the adapter supports the `shader-f16` feature or the
  f32 build will be substituted, whether the selected model is already
  downloaded, how much VRAM it needs, and whether the browser's storage quota is
  too small to cache it. Like the Ollama test it never generates — and it never
  starts a download either, since a test button that pulls several gigabytes
  would be a trap. The probe runs inside the offscreen document, the same
  context that really loads the model, so a pass is evidence about the actual
  engine and not about a lookalike environment. An unreadable cache reports
  "couldn't read the model cache" rather than guessing "not downloaded".
- **"Download model now"** — the browser's answer to `ollama pull`. The
  multi-gigabyte first-run download happens in settings, where the user is
  already expecting to wait, instead of in the middle of their first reply;
  loading it also leaves the engine warm, so that reply starts immediately. It
  never takes ownership of the engine, so a draft streaming in a mail tab is not
  abandoned mid-sentence — and a draft started during a download now shows the
  download's progress instead of sitting on "Starting on-device model…".
- **"Remove download"** — several gigabytes of weights had no way back short of
  clearing the extension's site data. Removal sweeps the browser cache by URL
  prefix rather than calling WebLLM's `deleteModelAllInfoInCache`: that helper
  reads the shard manifest with `fetchWithCache`, which *downloads* it from
  huggingface.co when it isn't cached (a delete button must never open a network
  connection), and it only deletes shards the manifest lists, stranding
  half-finished downloads. Afterwards it re-asks the question the Test button
  asks and reports that answer, so "Removed ✓" means verified gone rather than
  "no exception was thrown". VRAM is freed too, unless a draft is mid-flight.
- **The model dropdown's VRAM figures are generated, not typed.**
  `scripts/fetch-webllm-wasm.mjs` now emits `src/core/model-vram.json` from the
  same WebLLM records the extension loads, and the dropdown switches to the f32
  build's numbers on an adapter without f16 support — the build those users
  actually get. The hand-written labels had drifted: Phi 3.5 mini's f32 build
  needs 5.4 GB where the label promised 4, on a card the label had convinced the
  user was big enough.

- **Renamed the settings section** "On-device model" → **"Browser model
  (WebGPU)"**. Ollama is on-device too, so the old heading described both while
  naming one, and implied the browser engine was the only local option. The
  heading now matches the "Browser" mode button it configures.
- The WebGPU failure messages moved to `src/core/webgpu.ts` so the panel and the
  settings test share one copy instead of drifting apart.

## [1.0.0] — 2026-08-04

- **First public release** — [live on the Chrome Web Store](https://chromewebstore.google.com/detail/emailito/plchfkkkjnfgibiplmmnmjioibkfdoep).
- No functional change from 0.9.3. The version marks publication, so that
  the listing goes live at 1.0.0 rather than needing a second review purely
  to bump the number afterwards.
- The five listing screenshots are now tracked in the repo alongside the
  listing copy.

## [0.9.3] — 2026-08-03

- **Bug-fix:** the on-device (Browser) engine could break permanently until the
  extension was reloaded. When the WebGPU device was lost — driver reset, VRAM
  pressure, sleep/wake, Chrome's experimental Linux Vulkan backend — the
  disposed engine stayed cached, so every later draft failed with "Object has
  already been disposed". A lost device is now recognised, the engine dropped,
  and the model reloaded once automatically (before the first token only, so a
  retry can't append a second draft to a partial one).
- **Bug-fix:** the panel could hang on "Starting on-device model…" forever with
  no error. Three causes, all closed: a rejected promise in the offscreen
  document's request queue stopped every later generation from running at all;
  `navigator.gpu.requestAdapter()` can hang without ever rejecting on a wedged
  WebGPU stack, so it is now raced against a timeout in both the offscreen
  document and the `auto` capability probe; and the background now gives the
  on-device engine a deadline to show any sign of life before reporting that it
  is unreachable. WebGPU failures also get their own messages now — missing,
  unavailable and unresponsive are no longer one generic string.
- **Bug-fix:** drafts from small on-device models could open with the sign-off
  ("Best regards, / <name>") followed by the subject line, with the actual
  reply underneath. The reply prompt used to *end* with a literal sign-off
  example, which a 1B model simply continued; it now ends with an instruction
  about ordering instead. `sanitizeDraft` also strips a sign-off or subject
  line left above the body, guarded so it can't eat a reply that legitimately
  opens with "Thanks," or one that is only a sign-off.
- **Bug-fix:** drafts could come back wrapped in quotation marks, mirroring the
  `"""` fence the prompt puts around the email thread. The prompt now forbids
  it and the sanitiser unwraps a quoted or code-fenced draft — only when the
  marks wrap the whole thing, so a reply that quotes a phrase keeps its quotes.
- **Bug-fix:** the reply prompt never asked for any layout, so smaller models
  returned one run-on paragraph with the greeting and closing inline. It now
  specifies real line breaks, and the in-browser engine applies a mild
  frequency penalty to stop small models restating the same clause.
- **Change:** the default on-device model is now **Qwen 2.5 3B** (~2 GB
  download, ~3 GB VRAM) instead of Llama 3.2 1B. The 1B was chosen to run
  anywhere, but it repeats itself, flattens the layout and drifts on facts —
  a poor first impression of the engine the listing leads with. Qwen 2.5 at
  this size covers far more languages than Llama 3.2's official eight, which
  matters because the prompt asks the model to match the language of the
  incoming mail. 7B and 8B remain one click away in settings, and the 1B is
  still there as a fallback for weak GPUs. Existing installs keep whatever
  model they have saved; change it in settings to pick up the new default.

## [0.9.2] — 2026-07-27

- **Bug-fix:** the Drafting preferences examples on the settings page no longer
  use the developer's real name and personal details. "Your name" now shows
  `e.g. John Smith` and the signature box shows a generic `Best regards, / John
  Smith / Emailito Inc.` placeholder.

## [0.9.1] — 2026-07-27

- **UX:** the Insert button now announces what it will do *before* the click:
  it reads "Insert into reply (Reply all)" when inserting will open a
  reply-to-all, "(Reply)" when the thread has a single counterpart, and plain
  "Insert into reply" when a reply box is already open. The label refreshes
  when the panel opens, when a draft is ready, and after each insert.
- **UX:** the status line moved below the draft and its action buttons, so
  insert feedback appears next to the Insert button instead of above the
  draft; the post-insert reply-all message is shorter now that the button
  label carries the warning.

## [0.9.0] — 2026-07-27

- **New feature:** "Insert into reply" now opens the reply box for you when
  none is open: it clicks Gmail's own Reply-all control (plain Reply when the
  thread has a single counterpart), waits for the editor and inserts the
  draft. An auto-opened reply is **always reply-to-all** on multi-recipient
  threads, and the status line says so every time — trim the To/Cc line if you
  mean to answer one person. No new permissions involved; the extension only
  clicks Gmail's own buttons. On Outlook the previous behavior (clipboard
  fallback) is kept for now.

## [0.8.5] — 2026-07-27

- **Bug-fix:** typing in the panel's text fields dropped every letter that is
  a Gmail keyboard shortcut (o, l, a, e, c, r, Space, …) when Gmail's
  shortcuts are enabled — Gmail saw the keystrokes as retargeted events from
  the panel's shadow host and ran them as shortcuts (which could even archive
  the open thread). Keyboard events now stay inside the panel.

## [0.8.4] — 2026-07-24

- **Bug-fix:** "Summarize thread" no longer feeds the "What should the reply
  say?" text into the summary — that field steers replies, and it was skewing
  summaries ("the user wants option A…") instead of summarizing the thread.
- **UX:** when a long draft or summary finishes, the output box now scrolls
  back to the top so you read from the beginning (it still follows the tail
  while streaming).

## [0.8.3] — 2026-07-24

- **Bug-fix:** clicking "Insert into reply" twice (e.g. after a Regenerate)
  duplicated the draft in the compose box. A re-insert now replaces the
  previously inserted draft — unless you've edited it in the compose box, in
  which case your edits are left untouched.

## [0.8.2] — 2026-07-24

- **"Cloud" mode is now called "Claude"** everywhere in the UI (panel mode
  button, setup card, settings) — the mode has always been Claude-only, and
  the brand name says more than "Cloud". The setup card and settings still
  state clearly that Claude runs in the cloud and the email goes to
  Anthropic.
- **Clearer key requirements:** the setup card and settings now note that
  Claude mode needs API credit at console.anthropic.com, which is separate
  from a Claude.ai / Claude Code subscription.

## [0.8.1] — 2026-07-24

Fixes from a full code + security review ahead of the Chrome Web Store
submission. The security review of the whole codebase found no
vulnerabilities; the code review's ten confirmed findings are all fixed:

- **Web Store compliance (remote code):** the WebLLM model runtimes (.wasm)
  are no longer fetched from raw.githubusercontent.com at runtime — MV3
  forbids remotely hosted executable code. They are downloaded at build time
  (`scripts/fetch-webllm-wasm.mjs`) and shipped inside the package
  (~64 MB for 6 models × f16/f32 builds); the CSP no longer allows GitHub.
  Model weights (data) still stream from huggingface.co.
- **Privacy:** updating from a pre-0.5.2 build now deletes the legacy
  per-contact tone-memory key, so no correspondent addresses linger in
  storage — keeping the "never remembers your email" promise for upgraders.
- **Update safety:** the Ollama default-model migration is now gated on the
  version being updated from (pre-0.5 only) instead of re-running — and
  mis-pinning `llama3.2:3b` — on every update.
- **On-device engine:** switching Browser models unloads the old engine
  first (previously leaked its VRAM until the browser restarted — an OOM on
  8 GB cards), and model-download progress now reaches a request queued
  behind an in-flight load instead of freezing at "Starting…".
- **Ollama:** a down server is detected within 3 seconds even when the
  connection hangs rather than refuses (previously the panel could sit on
  "Connecting…" for minutes); same fail-fast timeout on the settings
  connection test.
- **Panel correctness:** double-clicking Generate/Summarize can no longer
  interleave two streams into one draft; saving the cloud key no longer
  bounces the mode toggle back to Auto; summarize no longer stalls 5 s on
  threads Gmail keeps visually collapsed; one giant pasted message can no
  longer blow past the prompt budget (it's truncated in place).
- **Cloud mode:** adaptive thinking is explicitly disabled for drafting
  requests — on Claude Sonnet 5 it silently consumed the output-token budget
  (long pause, truncated drafts on complex threads).

## [0.8.0] — 2026-07-23

- **Whole-thread summarization:** a "Summarize thread" button in the panel
  produces an overview + key points + action items for the open conversation,
  through the same engines as drafting (on-device by default, BYO-key cloud
  opt-in) — the private alternative to Gmail's cloud AI overview. Summarizing
  loads the *complete* thread first: collapsed and hidden messages are expanded
  via Gmail's own "Expand all" control (the thread visibly expands — harmless),
  since InboxSDK offers no programmatic expansion.
- **Better reply context:** reply drafting now includes any loaded-but-collapsed
  messages (previously only expanded ones), with no UI side effects.
- **Long-thread safety:** thread text is capped (~24k chars, oldest messages
  dropped with an explicit marker) and the Ollama engine now requests an 8k
  context (`num_ctx`) — Ollama's small default was silently clipping long
  prompts.

## [0.7.0] — 2026-07-23

- **Hardened Gmail reading (InboxSDK):** the Gmail adapter now reads threads
  and compose boxes through [InboxSDK](https://www.inboxsdk.com/) — a
  maintained, open-source abstraction over Gmail's markup — instead of relying
  solely on our reverse-engineered class-name selectors. When Gmail reshuffles
  its DOM, an `npm update` fixes emailito instead of a re-reverse-engineering
  session. The old selector adapter remains as an automatic fallback: it
  answers until the SDK loads and whenever the SDK comes up empty, so a broken
  SDK degrades to exactly the previous behavior.
- **Privacy unchanged:** the SDK is bundled locally (MV3, no remote code), its
  usage telemetry and remote error reporting are explicitly disabled, its
  `api.inboxsdk.com` endpoint is deliberately never granted a host permission,
  and the version is pinned exactly so updates are deliberate, reviewable
  events. Draft insertion still goes through the same XSS-safe
  text-node-only path (`compose-insert.ts`).
- New permissions: `scripting` + `mail.google.com` host permission, needed to
  inject the SDK's page-world script into Gmail — a page the content script
  already ran on, so no new data access.

## [0.6.2] — 2026-07-22

- **Security hardening (Ollama setup):** the recommended launch command is
  now `OLLAMA_ORIGINS='chrome-extension://*' ollama serve` instead of
  `OLLAMA_ORIGINS='*'` — the wildcard let any website's JavaScript call the
  local Ollama server; the scoped value admits browser extensions only
  (verified: extension 200, web origins 403). Ollama's defaults reject
  extensions entirely, so the variable itself is still required.

## [0.6.1] — 2026-07-22

- **Security hardening:** the "your email never leaves this machine" promise
  is now enforced by the browser, not just by code review — a `connect-src`
  CSP on extension pages allowlists only api.anthropic.com (cloud opt-in),
  the WebLLM weight/runtime hosts (huggingface.co, `*.hf.co`,
  raw.githubusercontent.com — model downloads only, never email content),
  and loopback for Ollama. Chrome blocks any other connection, even from a
  compromised dependency.

## [0.6.0] — 2026-07-22

- **Fix (Browser mode on Linux):** Chrome's experimental WebGPU on Linux
  exposes a GPU adapter without `shader-f16`, so every q4f16 model failed
  shader compilation ("Invalid ShaderModule … index_kernel") *after*
  downloading the full weights. The on-device engine now detects missing f16
  support and transparently loads the q4f32 build of the same model (no f16
  shaders; slightly larger download and VRAM).
- **Stronger on-device models:** the settings dropdown gains Qwen 2.5 7B
  (same family as the Ollama default) and Llama 3.1 8B — both ~6 GB VRAM —
  and every model label now shows its approximate VRAM need.

## [0.5.2] — 2026-07-22

Security + correctness hardening from a full code & security review.

- **Security:** closed the panel's shadow root and stopped pre-filling the
  saved Anthropic key into an in-page input (page scripts could read it);
  draft insertion no longer round-trips through `innerHTML` (mutation-XSS
  surface on quoted sender HTML); message listeners verify the sender;
  prompt hardened to treat the thread as untrusted, non-instruction input.
- **Concurrency:** overlapping generations can no longer interleave into one
  draft; the on-device engine serializes and cancels superseded/stopped runs
  instead of double-loading a model; request ids are unique across
  service-worker restarts.
- **Correctness:** drafts hitting the token cap are flagged instead of shown
  as complete; Ollama `<think>` tags split across chunks no longer corrupt
  the stream; the Ollama default bump is migrated so it doesn't break
  existing users; remote/LAN Ollama URLs get an honest message; Outlook
  subject fallback restored and the sender is read from the header only.
- **Privacy:** removed per-contact tone memory, which persisted correspondent
  email addresses locally — the tone is now a per-reply choice, nothing about
  who you email is stored.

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
