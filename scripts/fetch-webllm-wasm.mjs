// Downloads the WebLLM model-runtime .wasm files into public/webllm-wasm/ so
// they ship INSIDE the extension package instead of being fetched (and
// executed) from raw.githubusercontent.com at runtime — the Chrome Web Store
// MV3 policy counts fetched-and-executed wasm as remotely hosted code.
//
// Runs before `vite build` / `vite dev` (see package.json scripts). The URLs
// come from the installed @mlc-ai/web-llm's prebuiltAppConfig, so the bundled
// wasm always matches the WebLLM runtime version in node_modules. The model
// list is src/core/local-models.json (shared with the offscreen document);
// each model's q4f32 sibling is included because offscreen.ts substitutes it
// on GPUs without shader-f16 support.

import { createRequire } from 'node:module'
import { mkdir, stat, writeFile, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const outDir = path.join(root, 'public', 'webllm-wasm')

const require = createRequire(import.meta.url)
const { prebuiltAppConfig } = require('@mlc-ai/web-llm')

const modelIds = JSON.parse(await readFile(path.join(root, 'src', 'core', 'local-models.json'), 'utf8'))
const wanted = new Set(modelIds.flatMap((id) => [id, id.replace('q4f16_1', 'q4f32_1')]))

const records = prebuiltAppConfig.model_list.filter((m) => wanted.has(m.model_id))
const missing = [...wanted].filter((id) => !records.some((m) => m.model_id === id))
if (missing.length) {
  console.error(`webllm-wasm: model ids not in prebuiltAppConfig: ${missing.join(', ')}`)
  process.exit(1)
}

// VRAM per bundled model, straight from the same records — the settings
// dropdown shows these, and hand-typed figures had already drifted (Phi 3.5
// mini's f32 build needs 5.4 GB, the label claimed 4). Both quantizations are
// emitted because the f32 sibling is what a GPU without shader-f16 actually
// loads. Regenerated on every build, so a WebLLM upgrade that moves a number
// shows up as a diff in this file instead of as a wrong label in the UI.
const vram = Object.fromEntries(
  records
    .filter((m) => typeof m.vram_required_MB === 'number')
    .sort((a, b) => a.model_id.localeCompare(b.model_id))
    .map((m) => [m.model_id, m.vram_required_MB]),
)
const vramPath = path.join(root, 'src', 'core', 'model-vram.json')
await writeFile(vramPath, `${JSON.stringify(vram, null, 2)}\n`)

await mkdir(outDir, { recursive: true })

for (const m of records) {
  const file = path.join(outDir, path.basename(new URL(m.model_lib).pathname))
  const exists = await stat(file).then((s) => s.size > 0, () => false)
  if (exists) continue
  console.log(`webllm-wasm: downloading ${path.basename(file)}…`)
  const res = await fetch(m.model_lib)
  if (!res.ok) {
    console.error(`webllm-wasm: ${res.status} ${res.statusText} for ${m.model_lib}`)
    process.exit(1)
  }
  await writeFile(file, Buffer.from(await res.arrayBuffer()))
}
console.log(`webllm-wasm: ${records.length} runtimes present in public/webllm-wasm/`)
