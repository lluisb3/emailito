# emailito — Privacy Policy

**Effective date: August 4, 2026**

emailito is a browser extension that drafts email replies and summarizes
email threads inside Gmail and Outlook on the web. It is designed so that
your email is processed on your own device by default, and so that the
developer never receives any of your data.

## The short version

- emailito has **no server, no account system, no analytics, and no
  telemetry**. The developer receives nothing: not your email, not your
  settings, not usage statistics — nothing.
- By default, all AI processing happens **on your device** (in your browser
  via WebGPU, or through the Ollama app on your computer).
- Email content leaves your machine **only** if you explicitly enable Claude
  mode with your own Anthropic API key — and then it goes directly to
  Anthropic, with no intermediary.
- emailito **stores no email content** and keeps no history or per-contact
  profiles.

## What emailito reads

To draft a reply or summarize a thread, the extension reads the email
conversation you currently have open on screen in Gmail or Outlook web —
the same text you see rendered on the page. It does not use Gmail or
Outlook APIs, does not request mail-account OAuth scopes, and cannot access
your mailbox beyond the page you are viewing.

The text of the open thread is held in memory only for the duration of one
drafting request and is discarded when the request completes. Generated
drafts exist only in the extension's panel until you insert, copy, or
discard them.

## Where your email goes, per engine

You choose the engine; each behaves differently:

| Engine | Where the email is processed | Network use |
|---|---|---|
| **Browser** (on-device) | Inside your browser, on your GPU (WebLLM/WebGPU) | None for your email. Model weights (data files) are downloaded from huggingface.co on first use and cached by your browser. |
| **Ollama** (on-device) | By the Ollama app on your computer, via localhost | None — the connection is loopback-only; the extension refuses non-localhost Ollama servers. |
| **Claude** (cloud, opt-in) | On Anthropic's servers (the Claude API), using **your own API key** | The open thread, your instruction, and your name/signature are sent directly from your browser to api.anthropic.com. No emailito server exists in the path. |

Claude mode is never enabled silently: it requires you to enter your own
Anthropic API key and accept an explicit disclosure first. Content sent in
Claude mode is handled under
[Anthropic's Commercial Terms and privacy documentation](https://www.anthropic.com/legal/commercial-terms);
Anthropic's commercial API does not train on API inputs by default.

These boundaries are enforced technically, not just by policy: the
extension's Content Security Policy allowlists the only hosts extension
pages can reach (api.anthropic.com, huggingface.co and its CDNs for model
weights, and localhost). The browser blocks anything else.

## What emailito stores

Only your settings, in your browser's local extension storage
(`chrome.storage.local`), on your device:

- chosen engine mode and default tone;
- your name and/or signature (used to sign drafts);
- Ollama server URL and model name;
- your Anthropic API key, **only if** you set one for Claude mode.

Settings never leave your device and are not synced. Your API key is used
solely to authenticate your own requests to api.anthropic.com and is never
transmitted anywhere else. Uninstalling the extension deletes all of it.

emailito stores **no email content, no drafts, no history, and no
per-contact data**.

## What the developer collects

Nothing. There is no emailito backend, no crash reporting, no analytics
SDK, and no tracking of any kind. The developer has no way to see your
email, your settings, your key, or even whether you use the extension.

## Third parties

- **Anthropic** (api.anthropic.com) — only in opt-in Claude mode, as
  described above.
- **Hugging Face** (huggingface.co and its CDNs) — only in Browser mode, to
  download AI model *weights* (data files) on first use. No email content
  is ever sent there.
- No other third parties. emailito contains no advertising and sells no
  data.

## Children

emailito is a general-audience productivity tool and does not knowingly
collect any data from anyone, including children.

## Changes to this policy

Any change will be published in this file in the extension's public
repository, with the effective date updated above and the change visible in
the repository history.

## Contact

Questions or concerns: open an issue at
https://github.com/lluisb3/emailito/issues or email emailito.dev@gmail.com.
