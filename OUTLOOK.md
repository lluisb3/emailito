# emailito for Outlook (Office Add-in)

A task-pane add-in that drafts replies inside Outlook, reusing the same engines
and prompt logic as the Gmail extension (`src/core/`). It reads the open message
via Office.js and inserts the draft into a reply.

**Engines in this MVP:** Cloud (Claude, your key) and Ollama (local). The
in-browser WebLLM/`auto` engines are Gmail-only for now and fall back to Cloud
here.

## Architecture

```
outlook/taskpane.ts   -> UI + Office.js (read message / open reply)
        reuses -->       src/core/prompt.ts   (buildSystemPrompt/buildUserPrompt/sanitizeDraft)
                         src/core/cloud.ts    (Anthropic, streaming)
                         src/core/ollama.ts   (local Ollama, streaming)
outlook/manifest.xml  → Office add-in manifest (task pane, message-read surface)
```

Unlike the Chrome extension, the task pane is a plain web app with no background
service worker — the engines run directly in the pane via `fetch`.

## Develop & run

```bash
# 1. Trust a dev HTTPS cert (recommended — Office requires trusted HTTPS)
npx office-addin-dev-certs install

# 2. Start the add-in dev server (https://localhost:3000)
npm run dev:outlook

# 3. Build a production bundle (optional)
npm run build:outlook   # → dist-outlook/
```

> The dev server uses a self-signed cert via `@vitejs/plugin-basic-ssl`; if you
> skip step 1, accept the browser warning once at https://localhost:3000/taskpane.html.

## Sideload into Outlook

**Outlook on the web** (works on Linux/any OS — you need a Microsoft/Outlook.com
or Microsoft 365 account):

1. With `npm run dev:outlook` running, open [outlook.office.com](https://outlook.office.com)
   (or outlook.live.com) and open any email.
2. **Settings ⚙ → General → Manage add-ins** (or **Get add-ins → My add-ins →
   Custom add-ins → Add from file**).
3. Upload `outlook/manifest.xml`.
4. Open a message → the **emailito** button appears on the ribbon / "…" menu →
   click **Draft reply** to open the task pane.

**New Outlook / classic desktop:** same manifest via **Get Add-ins → My add-ins →
Add a custom add-in → Add from File**.

## Using it

1. Open an email, open the emailito task pane.
2. (First time) expand **Settings**, set your **name**, pick an **engine**, and —
   for Cloud — paste your Anthropic API key. Save.
3. Type what the reply should say → **Generate reply** (streams in live).
4. **Insert into reply** opens Outlook's reply form prefilled with the draft.

## Notes / caveats

- **Ollama from Outlook web:** the task pane is HTTPS and Ollama is
  `http://localhost` — Chromium treats localhost as a secure origin, so it works
  in Edge/WebView-based Outlook, but some environments may block it. Cloud always
  works.
- The manifest `<Id>` is a placeholder — generate a fresh GUID before publishing.
- For production, replace `https://localhost:3000` throughout `manifest.xml` with
  your hosted URL, and host `dist-outlook/` there.
- Not yet published to AppSource (which requires a validated manifest + hosting).
