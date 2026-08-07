# Chrome Web Store listing — emailito

Everything to paste into the Developer Dashboard, field by field. Character
limits are the dashboard's. Keep every claim here in sync with the manifest
and CHANGELOG — reviewers cross-check.

---

## Store listing tab

### Name (from manifest)

> emailito

### Summary (≤132 chars — this is the manifest `description`, shown in search)

> Write email replies with AI that never remembers your email. On-device by
> default; optional bring-your-own-key cloud.

### Category

**Productivity › Communication**

The dashboard now splits Productivity into Communication / Developer Tools /
Education / Tools / Workflow & Planning. Communication is where email and
messaging extensions sit, so it matches what emailito actually does and puts
it in front of people already looking for mail tools; Tools is the generic
catch-all — broader, more crowded, less relevant traffic. Deliberately NOT
"Make Chrome Yours › Privacy & Security": that category is for extensions
whose *function* is protection (blockers, VPNs, password managers). Privacy
is how emailito works, not what it does, and filing it there reads as
category-stuffing.

### Detailed description

```
Draft replies and summarize threads in Gmail and Outlook web — with AI that
runs on YOUR device.

Most AI email tools send every message you open to their servers. emailito
is built the other way around: the model runs locally, the extension has no
server, no account, no analytics, and no memory of your email.

WHAT IT DOES
• Draft a reply for the open email: tell it what to say ("politely decline,
  propose next Tuesday") and pick a tone — professional, friendly, concise,
  warm, formal, or direct.
• Summarize the whole thread: overview, key points, and action items for
  long conversations — the private alternative to cloud AI overviews.
• Insert the draft straight into the reply box, or copy it. You always
  review before sending.
• Writes in the language of the email — the draft and the summary come
  back in the thread's language, with nothing to switch on. English is
  the most reliable, Spanish and French read well; Italian, German and
  less common languages work but lean harder on the model you pick, and
  a 7B/8B or Claude clearly beats the 3B default. Worth trying on your
  own mail first. (emailito's own interface is English for now.)

THREE ENGINES — YOU CHOOSE WHERE YOUR EMAIL GOES
• Browser (default when your device supports it): a compact model runs
  inside Chrome on your GPU via WebGPU. Your email never leaves the machine.
• Ollama: use the Ollama app on your computer for bigger, better local
  models. Still fully on-device.
• Claude (cloud, opt-in): bring your own Anthropic API key. Only in
  this mode does email content go to a server — Anthropic's, directly, with
  your key. There is no emailito server in the path, ever. You get a clear
  disclosure before the first cloud request.

PRIVACY, ENFORCED — NOT JUST PROMISED
• No account. No sign-up. No telemetry. No analytics.
• Nothing about your email is stored: no history, no per-contact profiles.
  Drafts exist only in the panel until you insert or discard them.
• The extension's own security policy (CSP) allowlists the few hosts it can
  technically reach — so "your email never leaves this machine" in the
  on-device modes is enforced by the browser, not just by our code.
• No mail-account OAuth scopes, no mail APIs: emailito only reads the email
  already rendered on your screen.
• Open source: github.com/lluisb3/emailito

WORKS WITH
Gmail (mail.google.com) and Outlook on the web (outlook.office.com,
outlook.live.com, outlook.cloud.microsoft).

REQUIREMENTS
• Browser engine: a WebGPU-capable machine with ~3 GB of free VRAM
  (first use downloads the model, ~2 GB, cached by the browser).
  Settings can test whether your GPU can run it, download it up front so
  no reply waits on it, and remove it again to reclaim the space.
  Smaller and larger models are selectable there too.
• Ollama engine: the free Ollama app running locally, launched so it will
  accept the extension (one environment variable — emailito's settings
  page has the exact command, and a Test connection button that tells you
  if it is wrong).
• Claude engine: your own Anthropic API key with API credit
  (console.anthropic.com — separate from a Claude.ai subscription).

Your email is yours. emailito keeps it that way.
```

### Additional fields

| Field | Value |
|---|---|
| Official URL | `https://lluisb3.github.io/emailito/` |
| Homepage URL | `https://github.com/lluisb3/emailito` |
| Support URL | `https://github.com/lluisb3/emailito/issues` |
| Mature content | No |

**Official URL is the one users see.** Checked against the rendered listing:
with Official URL unset and Homepage URL pointing at the repo, the repo link
appeared nowhere on the public page — only Support URL and the privacy policy
rendered. Listings that do show a website link (Dark Reader, say) show it from
their Official URL. So Official URL carries the landing page, and Homepage URL
stays on the repo: it costs nothing, records the second URL against the item,
and there is no visible duplicate to avoid.

"Official URL" is a *dropdown* of sites verified in Google Search Console, not
a free-text field. Verification used the HTML-file method:
`docs/google603ac5804d90c1e5.html`, which Pages serves at
`/emailito/google603ac5804d90c1e5.html`. **Do not delete that file** — Google
re-checks it, and losing it un-verifies the property and the Official URL with
it.

A path-scoped URL-prefix property (`https://lluisb3.github.io/emailito/`) is
accepted by the dropdown — the whole-domain worry was unfounded. Note that the
*Domain* property type is impossible here regardless: it requires a DNS TXT
record on `github.io`, which is Google's host, not ours.

Support URL points at Issues, matching where PRIVACY.md already sends people.
All three are listing fields: editable later without a new package, a version
bump, or a full re-review.

**Item support: ON.** The listing's built-in support tab needs no GitHub
account, so it reaches the non-developer users Issues filters out — and it
catches the complaints that otherwise land in the rating, which matters most
while there are few reviews. It only works if it is actually monitored: an
abandoned tab with unanswered posts reads as an abandoned extension. Expect
early questions about the on-device engine (no WebGPU, wedged driver, the
first-run model download).

---

## Privacy practices tab

### Single purpose description

> emailito drafts email replies and summarizes email threads inside Gmail
> and Outlook web using AI, processing the email on the user's own device by
> default (optional user-keyed Claude mode).

### Permission justifications

**storage**

> Saves the user's settings locally: chosen engine (on-device or Claude),
> default tone, name/signature for sign-offs, Ollama server URL and model,
> and — only if the user opts into Claude mode — their own Anthropic API key.
> Stored in chrome.storage.local on the device only; nothing is synced or
> transmitted to the developer. No email content is ever stored.

**offscreen**

> Runs the on-device language model (WebLLM over WebGPU) in an offscreen
> document. The model needs a document context with WebGPU access, which the
> MV3 service worker does not provide. Inference happens entirely in this
> offscreen document so email content processed on-device never touches the
> network.

**scripting**

> Injects the bundled InboxSDK page script (pageWorld.js, packaged in the
> extension) into Gmail's MAIN world. InboxSDK is the maintained open-source
> library the extension uses to read the open thread and compose box
> reliably as Gmail's markup changes. Used exclusively on mail.google.com;
> the injected file ships inside the package (no remote code).

**All host permissions — ONE combined field**

The dashboard has a single "Host permission justification" box (1,000 char
limit) covering every match pattern in `permissions` and `content_scripts`,
not one box per host. Paste this, which fits at 994 characters:

> emailito drafts replies inside webmail the user already has open. Every host is either that webmail site or a service the user explicitly chose.
>
> mail.google.com, outlook.office.com, outlook.live.com, outlook.cloud.microsoft: the content script shows the drafting panel, reads the email thread already rendered on screen, and inserts the finished draft into the compose box. mail.google.com is also required by chrome.scripting to inject the bundled InboxSDK page script, which keeps thread reading reliable as Gmail's markup changes. No Gmail or Outlook API is called and no mail OAuth scope is requested.
>
> api.anthropic.com: contacted only in the optional, opt-in Claude mode, where the user supplies their own Anthropic API key. The thread goes from the browser straight to Anthropic's Messages API; no developer server is in the path.
>
> localhost, 127.0.0.1: the user's own Ollama app (default port 11434). Loopback only — non-localhost Ollama URLs are refused, so email stays on the device.

(Per-host reasoning, kept for reference if a reviewer asks about one of them:
mail.google.com is needed by chrome.scripting for the InboxSDK injection and
by the panel/reader/inserter; the Outlook domains are content-script matches
giving the same feature set; api.anthropic.com is Claude mode only and is
additionally fenced by the CSP connect-src allowlist; localhost/127.0.0.1 is
loopback-only for Ollama.)

---

### Remote code

**Answer: "No, I am not using remote code."**

All executable code — JavaScript and the WebLLM WebAssembly model runtimes —
ships inside the package (the .wasm runtimes are bundled at build time under
`webllm-wasm/`). The on-device model **weights** are downloaded from
huggingface.co on first use: these are data files (tensors), not executable
code, and are cached by the browser. If a reviewer asks about
`wasm-unsafe-eval` in the CSP: it is required for the browser to instantiate
the *bundled* wasm in extension pages; every wasm byte instantiated is
packaged in the CRX.

### Data usage disclosures (checkboxes)

Chrome counts data as "collected" when it is transmitted off the device.
Recommended declarations:

Everything below is about **opt-in Claude mode only** — the on-device engines
transmit nothing. The form asks what the item collects "now or in the future",
so the capability is what gets declared, not the default path.

| Category | Declare? | Why |
|---|---|---|
| Personal communications | **Yes** | The category's own example is "emails". The open thread is sent to Anthropic's API in Claude mode. |
| Personally identifiable information | **Yes** | The prompt carries `From: <sender.emailAddress>` for each message (gmail-inboxsdk.ts), plus the user's own name and signature from the system prompt. |
| Authentication information | **Yes** | The user's own Anthropic API key authenticates their Claude-mode requests. Stored locally; never sent to the developer. |
| Website content | **Yes** | The thread is read as text rendered on the page rather than through any mail API. |
| Health / financial / location / web history / user activity | No | Never read or transmitted. No analytics, no history, no per-contact profiles. |

Do NOT trim this to "Website content" alone on the grounds that the email was
read from a page. That describes how the data is obtained, not what it is —
and for an extension whose single purpose is processing email, omitting
"Personal communications" is not defensible. Under-declaring is what gets
items pulled after launch; over-declaring costs only listing optics, and the
description and PRIVACY.md already carry the context (opt-in, direct to
Anthropic, no emailito server in the path, nothing to the developer).

Certifications (all three must be tickable, and are):

- ✅ Not sold to third parties, outside of approved use cases
- ✅ Not used or transferred for purposes unrelated to the item's single purpose
- ✅ Not used or transferred to determine creditworthiness or for lending

### Privacy policy URL

Required (the extension handles user email content). Paste:

> https://github.com/lluisb3/emailito/blob/main/PRIVACY.md

Lives in the repo as `PRIVACY.md`. Keep its claims in sync with the
"Data usage disclosures" table above — reviewers cross-check the two.

---

## Submission notes (not pasted anywhere — for us)

- Package: zip the *contents* of `dist/` after `npm run build` — `manifest.json`
  must sit at the zip root, not inside a `dist/` folder. ~71 MB unpacked,
  ~13 MB zipped (well under the 2 GB limit; the bulk is `webllm-wasm/`).
  Current package: `store/emailito-1.0.0.zip`. Re-zip on every version bump —
  the uploaded manifest version must match `package.json`, and the store
  rejects a re-upload that reuses a version it has already seen.
- The review-facing story is strong: no remote code, least-privilege
  permissions, CSP-enforced network allowlist, on-device default, BYO key.
  Keep the listing claims exactly aligned with it — never claim
  "end-to-end encrypted" (it isn't; Claude mode processes plaintext at
  Anthropic per their API terms).
- Screenshots needed (1280×800 or 640×400, up to 5): panel over Gmail with
  a drafted reply; the engine picker (Auto/Browser/Ollama/Claude); thread
  summary; settings page; the Claude disclosure card (shows privacy candor).
- Small promo tile 440×280 required; marquee 1400×560 optional.
