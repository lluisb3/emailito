// The emailito panel: a floating launcher button + a draft panel, all mounted
// inside a Shadow DOM so Gmail's styles and ours never collide. Pure UI — it
// calls back into the caller for "generate" and "insert".

import type { Mode, Task, Tone } from '../core/types'
import type { InsertTarget } from './adapter'

const TONES: Tone[] = ['professional', 'friendly', 'concise', 'warm', 'formal', 'direct']

const STYLE = `
:host { all: initial; }
* { box-sizing: border-box; font-family: 'Google Sans', Roboto, Arial, sans-serif; }
.launcher {
  position: fixed; right: 24px; bottom: 24px; z-index: 2147483000;
  width: 54px; height: 54px; border-radius: 50%; cursor: pointer;
  background: #FFF7EF; border: 1px solid #EAD9C8; padding: 0;
  display: grid; place-items: center; box-shadow: 0 4px 14px rgba(0,0,0,.25);
  transition: transform .12s ease;
}
.launcher svg { width: 38px; height: 38px; display: block; }
.launcher:hover { transform: scale(1.06); }
.panel {
  position: fixed; right: 24px; bottom: 88px; z-index: 2147483000;
  width: 380px; max-width: calc(100vw - 32px); max-height: calc(100vh - 140px);
  display: none; flex-direction: column; overflow: hidden;
  background: #fff; color: #202124; border-radius: 14px;
  box-shadow: 0 10px 40px rgba(0,0,0,.28); border: 1px solid #e0e0e0;
}
.panel.open { display: flex; }
.head { display: flex; align-items: center; gap: 8px; padding: 12px 14px; background: #EF6417; color: #fff; }
.head .mark { width: 24px; height: 24px; background: #fff; border-radius: 7px; display: grid; place-items: center; flex: none; }
.head .mark svg { width: 18px; height: 18px; }
.head .title { font-weight: 600; font-size: 15px; flex: 1; }
.head button { background: transparent; border: none; color: #fff; cursor: pointer; font-size: 16px; opacity: .9; }
.head button:hover { opacity: 1; }
.body { padding: 14px; overflow-y: auto; }
label { display: block; font-size: 12px; font-weight: 600; color: #5f6368; margin: 10px 0 4px; }
textarea, select, input {
  width: 100%; padding: 8px 10px; font-size: 13px; border: 1px solid #dadce0; border-radius: 8px; background: #fff; color: #202124;
}
textarea { resize: vertical; min-height: 54px; }
.row { display: flex; gap: 8px; }
.row > * { flex: 1; }
.modewrap { display: flex; gap: 5px; margin-top: 4px; }
.modebtn { flex: 1; padding: 6px 3px; font-size: 11.5px; font-weight: 600; border: 1px solid #dadce0; border-radius: 8px; background: #f8f9fa; cursor: pointer; color: #3c4043; text-align: center; }
.modebtn.active { background: #FDE7D6; border-color: #EF6417; color: #B5490F; }
.modebtn .sub { display: block; font-weight: 400; font-size: 9px; color: #80868b; margin-top: 2px; line-height: 1.1; }
.modebtn.active .sub { color: #EF6417; }
.modebtn.active .sub { color: #EF6417; }
.primary { width: 100%; margin-top: 12px; padding: 10px; font-size: 14px; font-weight: 600; color: #fff; background: #EF6417; border: none; border-radius: 8px; cursor: pointer; }
.primary:disabled { background: #F3B183; cursor: default; }
.primary.stop { background: #c5221f; }
.secondary { width: 100%; margin-top: 8px; padding: 9px; font-size: 13px; font-weight: 600; border: 1px solid #dadce0; border-radius: 8px; background: #f8f9fa; color: #3c4043; cursor: pointer; }
.secondary:disabled { color: #9aa0a6; cursor: default; }
.status { font-size: 12px; color: #5f6368; margin-top: 10px; min-height: 16px; }
.status.err { color: #c5221f; }
.bar { height: 4px; background: #eee; border-radius: 3px; overflow: hidden; margin-top: 6px; display: none; }
.bar.show { display: block; }
.bar > i { display: block; height: 100%; width: 0%; background: #EF6417; transition: width .2s; }
.out { margin-top: 12px; display: none; }
.out.show { display: block; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.actions button { flex: 1 1 45%; padding: 8px; font-size: 13px; font-weight: 600; border-radius: 8px; cursor: pointer; border: 1px solid #dadce0; background: #f8f9fa; color: #3c4043; }
.actions .insert { flex-basis: 100%; background: #EF6417; color: #fff; border: none; }
.note { font-size: 11px; color: #80868b; margin-top: 10px; line-height: 1.4; }
.cloudsetup { display: none; }
.cloudhead { display: grid; place-items: center; width: 52px; height: 52px; margin: 2px auto 8px; background: #FFF7EF; border-radius: 14px; }
.cloudhead svg { width: 38px; height: 38px; }
.cloudsetup h3 { margin: 2px 0 6px; font-size: 15px; color: #202124; text-align: center; }
.cloudsetup p { font-size: 12.5px; color: #444; line-height: 1.5; margin: 8px 0; }
.cloudsetup input { width: 100%; padding: 8px 10px; font-size: 13px; border: 1px solid #dadce0; border-radius: 8px; }
.cloudsetup .hint { font-size: 11px; color: #80868b; margin: 6px 0 0; }
.cloudactions { display: flex; gap: 8px; margin-top: 14px; }
.cloudactions button { flex: 1; padding: 9px; font-size: 12.5px; font-weight: 600; border-radius: 8px; cursor: pointer; border: 1px solid #dadce0; background: #f8f9fa; color: #3c4043; }
.cloudactions .primary { border: none; background: #EF6417; color: #fff; }
.setupsteps { margin: 10px 0; padding-left: 20px; font-size: 12px; color: #444; line-height: 1.9; }
.setupsteps code { background: #f1f3f4; padding: 1px 5px; border-radius: 5px; font-size: 11.5px; }
`

export interface GenerateArgs {
  task: Task
  instruction: string
  tone: Tone
  mode: Mode
}

export interface PanelCallbacks {
  onGenerate: (args: GenerateArgs) => void
  onStop: () => void
  onRegenerate: () => void
  /** Fired each time the panel is opened (used to apply per-contact tone). */
  onOpened?: () => void
  /** First-run cloud setup: user saved their key (and accepted the disclosure). */
  onCloudSetupSubmit?: (apiKey: string) => void
  /** First-run cloud setup: user chose to stay on-device. */
  onCloudSetupCancel?: () => void
  /** Ollama setup card: user started the server and wants to try again. */
  onOllamaRetry?: () => void
  onInsert: (text: string) => void
  onCopy: (text: string) => void
  onOpenSettings: () => void
}

// The emailito robot mark, inlined so the launcher needs no network/resource.
const ROBOT_SVG = `<svg viewBox="0 0 256 256" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs><linearGradient id="emlg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FF8A4C"/><stop offset="1" stop-color="#EF6417"/></linearGradient></defs>
  <g transform="translate(0,26)">
    <line x1="128" y1="46" x2="128" y2="30" stroke="#2A2320" stroke-width="8" stroke-linecap="round"/>
    <circle cx="128" cy="18" r="18" fill="#1F7A8C"/>
    <text x="128" y="25" text-anchor="middle" font-family="system-ui, sans-serif" font-size="22" font-weight="800" fill="#EAFBFD">@</text>
    <rect x="40" y="120" width="16" height="40" rx="8" fill="#D2551A"/><rect x="200" y="120" width="16" height="40" rx="8" fill="#D2551A"/>
    <rect x="52" y="46" width="152" height="150" rx="46" fill="url(#emlg)" stroke="#2A2320" stroke-width="9"/>
    <rect x="74" y="82" width="108" height="88" rx="28" fill="#241E1B"/>
    <rect x="98" y="104" width="22" height="26" rx="8" fill="#37C6D6"/><rect x="136" y="104" width="22" height="26" rx="8" fill="#37C6D6"/>
    <rect x="102" y="108" width="7" height="8" rx="3" fill="#EAFBFD" opacity="0.9"/><rect x="140" y="108" width="7" height="8" rx="3" fill="#EAFBFD" opacity="0.9"/>
    <path d="M112 150 q16 13 32 0" fill="none" stroke="#37C6D6" stroke-width="5" stroke-linecap="round"/>
  </g>
</svg>`

export class Panel {
  private root: ShadowRoot
  private panelEl!: HTMLElement
  private instruction!: HTMLTextAreaElement
  private toneSel!: HTMLSelectElement
  private statusEl!: HTMLElement
  private bar!: HTMLElement
  private barFill!: HTMLElement
  private outWrap!: HTMLElement
  private outText!: HTMLTextAreaElement
  private outLabel!: HTMLElement
  private genBtn!: HTMLButtonElement
  private summarizeBtn!: HTMLButtonElement
  private insertBtn!: HTMLButtonElement
  private modeBtns: Record<Mode, HTMLButtonElement> = {} as any
  private mode: Mode = 'auto'
  private generating = false
  private controlsEl!: HTMLElement
  private cloudSetupEl!: HTMLElement
  private cloudKeyInput!: HTMLInputElement
  private ollamaSetupEl!: HTMLElement
  private ollamaReasonEl!: HTMLElement

  constructor(private cb: PanelCallbacks) {
    const host = document.createElement('div')
    host.id = 'emailito-root'
    document.documentElement.appendChild(host)
    // Closed so the mail page's own scripts can't reach into the panel via
    // host.shadowRoot and read the draft or the (pre-filled) API key input.
    this.root = host.attachShadow({ mode: 'closed' })
    // Key events from inside the panel cross the shadow boundary retargeted to
    // this bare <div> host, so Gmail's document-level shortcut handler can't
    // see they came from a text field. With Gmail keyboard shortcuts enabled
    // it runs the letters as shortcuts and preventDefaults them — typing in
    // the panel silently drops o/l/a/e/… (and `e` can archive the thread).
    // Keyboard events therefore never leave the panel.
    for (const type of ['keydown', 'keypress', 'keyup'] as const) {
      host.addEventListener(type, (e) => e.stopPropagation())
    }
    this.render()
  }

  setMode(mode: Mode) {
    this.mode = mode
    for (const m of ['auto', 'local', 'ollama', 'cloud'] as Mode[]) {
      this.modeBtns[m].classList.toggle('active', m === mode)
    }
  }

  setTone(tone: Tone) {
    this.toneSel.value = tone
  }

  private render() {
    const style = document.createElement('style')
    style.textContent = STYLE
    this.root.appendChild(style)

    const launcher = document.createElement('button')
    launcher.className = 'launcher'
    launcher.title = 'Draft a reply with emailito'
    launcher.innerHTML = ROBOT_SVG
    launcher.onclick = () => this.toggle()
    this.root.appendChild(launcher)

    const panel = document.createElement('div')
    panel.className = 'panel'
    panel.innerHTML = `
      <div class="head">
        <span class="mark">${ROBOT_SVG}</span>
        <span class="title">emailito</span>
        <button data-act="settings" title="Settings">⚙️</button>
        <button data-act="close" title="Close">✕</button>
      </div>
      <div class="body">
        <div data-el="controls">
          <div class="modewrap">
            <button class="modebtn" data-mode="auto">Auto<span class="sub">recommended</span></button>
            <button class="modebtn" data-mode="local">Browser<span class="sub">WebGPU</span></button>
            <button class="modebtn" data-mode="ollama">Ollama<span class="sub">local app</span></button>
            <button class="modebtn" data-mode="cloud">Claude<span class="sub">cloud · your key</span></button>
          </div>
          <label>What should the reply say?</label>
          <textarea data-el="instruction" placeholder="e.g. politely decline, propose next Tuesday"></textarea>
          <label>Tone</label>
          <select data-el="tone">${TONES.map((t) => `<option value="${t}">${t}</option>`).join('')}</select>
          <button class="primary" data-el="gen">Generate reply</button>
          <button class="secondary" data-el="summarize">Summarize thread</button>
          <div class="out" data-el="out">
            <label data-el="outlabel">Draft (edit freely)</label>
            <textarea data-el="outtext" style="min-height:150px"></textarea>
            <div class="actions">
              <button data-act="discard">Discard</button>
              <button data-act="regen">↻ Regenerate</button>
              <button data-act="copy">Copy</button>
              <button class="insert" data-act="insert">Insert into reply</button>
            </div>
          </div>
          <!-- Status sits BELOW the output block: while nothing is generated the
               block is hidden and the status reads directly under the buttons;
               once a draft is shown, insert feedback lands next to the Insert
               button that caused it instead of scrolled away above the draft. -->
          <div class="status" data-el="status"></div>
          <div class="bar" data-el="bar"><i data-el="barfill"></i></div>
          <div class="note" data-el="note"></div>
        </div>
        <div class="cloudsetup" data-el="cloudsetup">
          <div class="cloudhead">${ROBOT_SVG}</div>
          <h3>Use Claude (cloud)?</h3>
          <p>Claude writes higher-quality drafts. Claude runs in the cloud: this email is sent to Anthropic using <b>your own API key</b>. Anthropic doesn't train on it by default and, on a zero-retention tier, doesn't store it — but it <b>is</b> processed in plaintext on their servers (a contractual guarantee, not a cryptographic one). The on-device modes (Ollama / Browser) keep everything on your machine.</p>
          <label>Your Anthropic API key</label>
          <input type="password" data-el="cloudkey" placeholder="sk-ant-…" autocomplete="off" />
          <p class="hint">Stored only in this browser. Get one at console.anthropic.com — needs API credit there (separate from a Claude.ai or Claude Code subscription).</p>
          <div class="cloudactions">
            <button data-act="cloudcancel">Use on-device instead</button>
            <button class="primary" data-act="cloudsave">Save &amp; use Claude</button>
          </div>
        </div>
        <div class="cloudsetup" data-el="ollamasetup">
          <div class="cloudhead">${ROBOT_SVG}</div>
          <h3>Turn on Ollama to draft on-device</h3>
          <p data-el="ollamareason">emailito couldn't reach Ollama on your machine.</p>
          <ol class="setupsteps">
            <li>Install it from <b>ollama.com</b>.</li>
            <li>Get a model: <code>ollama pull qwen2.5:7b</code></li>
            <li>Start it so the extension is allowed:<br /><code>OLLAMA_ORIGINS='chrome-extension://*' ollama serve</code></li>
          </ol>
          <p class="hint">The full model list &amp; a connection test are in Settings.</p>
          <div class="cloudactions">
            <button data-act="ollamasettings">Open settings</button>
            <button class="primary" data-act="ollamaretry">I've started it — retry</button>
          </div>
        </div>
      </div>`
    this.root.appendChild(panel)
    this.panelEl = panel

    const $ = <T extends Element>(sel: string) => panel.querySelector(sel) as T
    this.instruction = $('[data-el="instruction"]')
    this.toneSel = $('[data-el="tone"]')
    this.statusEl = $('[data-el="status"]')
    this.bar = $('[data-el="bar"]')
    this.barFill = $('[data-el="barfill"]')
    this.outWrap = $('[data-el="out"]')
    this.outText = $('[data-el="outtext"]')
    this.outLabel = $('[data-el="outlabel"]')
    this.genBtn = $('[data-el="gen"]')
    this.summarizeBtn = $('[data-el="summarize"]')
    this.insertBtn = $('[data-act="insert"]')
    this.controlsEl = $('[data-el="controls"]')
    this.cloudSetupEl = $('[data-el="cloudsetup"]')
    this.cloudKeyInput = $('[data-el="cloudkey"]')
    this.ollamaSetupEl = $('[data-el="ollamasetup"]')
    this.ollamaReasonEl = $('[data-el="ollamareason"]')
    this.modeBtns.auto = $('[data-mode="auto"]')
    this.modeBtns.local = $('[data-mode="local"]')
    this.modeBtns.ollama = $('[data-mode="ollama"]')
    this.modeBtns.cloud = $('[data-mode="cloud"]')

    this.modeBtns.auto.onclick = () => this.setModeWithNote('auto')
    this.modeBtns.local.onclick = () => this.setModeWithNote('local')
    this.modeBtns.ollama.onclick = () => this.setModeWithNote('ollama')
    this.modeBtns.cloud.onclick = () => this.setModeWithNote('cloud')
    ;(panel.querySelector('[data-act="close"]') as HTMLButtonElement).onclick = () => this.close()
    ;(panel.querySelector('[data-act="settings"]') as HTMLButtonElement).onclick = () => this.cb.onOpenSettings()
    ;(panel.querySelector('[data-act="copy"]') as HTMLButtonElement).onclick = () => this.cb.onCopy(this.outText.value)
    ;(panel.querySelector('[data-act="insert"]') as HTMLButtonElement).onclick = () => this.cb.onInsert(this.outText.value)
    ;(panel.querySelector('[data-act="discard"]') as HTMLButtonElement).onclick = () => {
      this.resetOutput()
      this.setStatus('')
    }
    ;(panel.querySelector('[data-act="regen"]') as HTMLButtonElement).onclick = () => this.cb.onRegenerate()
    ;(panel.querySelector('[data-act="cloudsave"]') as HTMLButtonElement).onclick = () =>
      this.cb.onCloudSetupSubmit?.(this.cloudKeyInput.value.trim())
    ;(panel.querySelector('[data-act="cloudcancel"]') as HTMLButtonElement).onclick = () => this.cb.onCloudSetupCancel?.()
    ;(panel.querySelector('[data-act="ollamaretry"]') as HTMLButtonElement).onclick = () => this.cb.onOllamaRetry?.()
    ;(panel.querySelector('[data-act="ollamasettings"]') as HTMLButtonElement).onclick = () => this.cb.onOpenSettings()

    this.genBtn.onclick = () => {
      if (this.generating) {
        this.cb.onStop()
      } else {
        this.setTask('reply')
        this.cb.onGenerate({
          task: 'reply',
          instruction: this.instruction.value,
          tone: this.toneSel.value as Tone,
          mode: this.mode,
        })
      }
    }
    this.summarizeBtn.onclick = () => {
      if (this.generating) return
      this.setTask('summary')
      this.cb.onGenerate({
        task: 'summary',
        // Deliberately NOT this.instruction.value: that field is "What should
        // the reply say?" — reply steering. Feeding it into the summary skews
        // it ("the user wants option A…") instead of summarizing the thread.
        instruction: '',
        tone: this.toneSel.value as Tone,
        mode: this.mode,
      })
    }
  }

  /** Switch the output area between reply-draft and summary presentation. */
  setTask(task: Task) {
    this.outLabel.textContent = task === 'summary' ? 'Summary' : 'Draft (edit freely)'
    // Inserting a summary into a reply box makes little sense — hide the action.
    this.insertBtn.style.display = task === 'summary' ? 'none' : ''
  }

  /**
   * Label the Insert button with what clicking it will actually do, so an
   * auto-opened reply-to-all is announced BEFORE the click, not after.
   */
  setInsertTarget(target: InsertTarget) {
    this.insertBtn.textContent =
      target === 'opens-reply-all'
        ? 'Insert into reply (Reply all)'
        : target === 'opens-reply'
          ? 'Insert into reply (Reply)'
          : 'Insert into reply'
  }

  private setModeWithNote(mode: Mode) {
    this.setMode(mode)
    const note = this.panelEl.querySelector('[data-el="note"]') as HTMLElement
    const notes: Record<Mode, string> = {
      auto:
        'Auto (recommended): emailito uses an on-device model if your device can run one — your email never leaves the machine. If it can\'t, it uses Claude (cloud) and tells you before sending.',
      local:
        'Browser mode: the reply is written by a model running inside your browser (WebGPU). Your email never leaves this machine.',
      ollama:
        'Ollama mode: the reply is written by a model running in your local Ollama app (localhost). Your email never leaves this machine, and it uses your GPU.',
      cloud:
        'Claude mode: Claude runs in the cloud — your email is sent to Anthropic (with your own API key) to draft the reply. Not used for training by default, but processed in plaintext on their servers. The on-device modes keep everything on this machine.',
    }
    note.textContent = notes[mode]
  }

  toggle() {
    this.panelEl.classList.contains('open') ? this.close() : this.open()
  }
  open() {
    this.panelEl.classList.add('open')
    this.setModeWithNote(this.mode)
    this.cb.onOpened?.()
  }
  close() {
    this.panelEl.classList.remove('open')
  }

  setGenerating(on: boolean) {
    this.generating = on
    // The button becomes a Stop control while generating (never disabled, so the
    // user can always cancel).
    this.genBtn.disabled = false
    this.genBtn.textContent = on ? '■ Stop' : 'Generate reply'
    this.genBtn.classList.toggle('stop', on)
    this.summarizeBtn.disabled = on
    this.bar.classList.toggle('show', on)
    if (!on) this.setProgress(null)
  }

  setStatus(text: string, isError = false) {
    this.statusEl.textContent = text
    this.statusEl.classList.toggle('err', isError)
  }

  setProgress(fraction: number | null) {
    if (fraction === null) {
      this.barFill.style.width = '0%'
      return
    }
    this.barFill.style.width = `${Math.round(fraction * 100)}%`
  }

  /** Clear/hide any previous draft before a new generation starts. */
  resetOutput() {
    this.outText.value = ''
    this.outWrap.classList.remove('show')
  }

  /** Append a streamed fragment, revealing the draft box on the first chunk. */
  appendChunk(text: string) {
    this.outWrap.classList.add('show')
    this.outText.value += text
    this.outText.scrollTop = this.outText.scrollHeight
  }

  showResult(text: string) {
    this.outWrap.classList.add('show')
    this.outText.value = text
    // While streaming we follow the tail (appendChunk); once the text is
    // final, jump back to the top so the user reads from the beginning.
    this.outText.scrollTop = 0
  }

  /**
   * First-run cloud disclosure + key entry (replaces the normal controls).
   * The saved key is never passed in or pre-filled — an in-page input lives in
   * the mail document, so echoing the key there would expose it. When a key is
   * already saved the field can be left blank and the background reuses it.
   */
  showCloudSetup(hasSavedKey = false) {
    this.cloudKeyInput.value = ''
    this.cloudKeyInput.placeholder = hasSavedKey ? 'Using your saved key — leave blank' : 'sk-ant-…'
    this.controlsEl.style.display = 'none'
    this.cloudSetupEl.style.display = 'block'
    this.cloudKeyInput.focus()
  }

  hideCloudSetup() {
    this.cloudSetupEl.style.display = 'none'
    this.controlsEl.style.display = 'block'
  }

  /** Show the Ollama setup card (server unreachable) instead of a raw error. */
  showOllamaSetup(reason?: string) {
    if (reason) this.ollamaReasonEl.textContent = reason
    this.controlsEl.style.display = 'none'
    this.cloudSetupEl.style.display = 'none'
    this.ollamaSetupEl.style.display = 'block'
  }

  hideOllamaSetup() {
    this.ollamaSetupEl.style.display = 'none'
    this.controlsEl.style.display = 'block'
  }
}
