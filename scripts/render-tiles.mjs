// Renders the Chrome Web Store promotional tiles from their HTML sources.
//
// The tiles are HTML rather than a design file so the palette, type and the
// "your machine" enclosure stay in sync with docs/style.css by construction —
// a store asset that drifts from the landing page is worse than no asset.
//
// Both sizes are fixed by the store: 440x280 is required (listings without it
// rank lower), 1400x560 is the optional marquee that editorial featuring is
// judged on. Headless Chrome screenshots at exactly the window size with
// --force-device-scale-factor=1, so the output needs no resizing step.
//
//   npm run tiles

import { execFile } from 'node:child_process'
import { mkdtemp, stat, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

const TILES = [
  { src: 'store/promo-tile.html', out: 'store/promo-tile-440x280.png', w: 440, h: 280 },
  { src: 'store/promo-tile-marquee.html', out: 'store/promo-tile-1400x560.png', w: 1400, h: 560 },
]

// Chrome's binary name varies; take the first one that exists.
const CANDIDATES = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']
let chrome
for (const c of CANDIDATES) {
  try {
    await run('command', ['-v', c], { shell: '/bin/sh' })
    chrome = c
    break
  } catch {}
}
if (!chrome) {
  console.error(`render-tiles: no Chrome found (tried: ${CANDIDATES.join(', ')})`)
  process.exit(1)
}

// A throwaway profile: rendering must not touch — or be blocked by — the
// Chrome the user has open.
const profile = await mkdtemp(path.join(tmpdir(), 'emailito-tiles-'))

/** Width and height straight out of the PNG's IHDR chunk. */
async function pngSize(file) {
  const head = await readFile(file)
  return { w: head.readUInt32BE(16), h: head.readUInt32BE(20) }
}

let failed = false

for (const tile of TILES) {
  const src = path.join(root, tile.src)
  const out = path.join(root, tile.out)
  if (!(await stat(src).then(() => true, () => false))) {
    console.error(`render-tiles: missing source ${tile.src}`)
    failed = true
    continue
  }

  await run(chrome, [
    '--headless',
    '--disable-gpu',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--allow-file-access-from-files',
    `--user-data-dir=${profile}`,
    `--window-size=${tile.w},${tile.h}`,
    `--screenshot=${out}`,
    pathToFileURL(src).href,
  ])

  // The store rejects a tile that is not exactly the stated size, so verify
  // the pixels rather than trusting the window-size flag.
  const got = await pngSize(out)
  const ok = got.w === tile.w && got.h === tile.h
  if (!ok) failed = true
  console.log(`render-tiles: ${tile.out} — ${got.w}x${got.h} ${ok ? 'OK' : `MISMATCH (want ${tile.w}x${tile.h})`}`)
}

process.exit(failed ? 1 : 0)
