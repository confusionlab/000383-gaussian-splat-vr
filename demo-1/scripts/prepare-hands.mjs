// Copy the pinned runtime into public/, then fetch the versioned local model.
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
const root = new URL('../', import.meta.url);
const destination = new URL('public/vendor/mediapipe/', root);
await fs.mkdir(new URL('wasm/', destination), { recursive: true });
const files = ['vision_bundle.js', 'wasm/vision_wasm_internal.js', 'wasm/vision_wasm_internal.wasm',
  'wasm/vision_wasm_nosimd_internal.js', 'wasm/vision_wasm_nosimd_internal.wasm'];
for (const file of files) await fs.copyFile(new URL(`node_modules/@mediapipe/tasks-vision/${file}`, root), new URL(file, destination));
const url = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const response = await fetch(url);
if (!response.ok) throw new Error(`Hand model download failed: ${response.status}`);
const model = Buffer.from(await response.arrayBuffer());
await fs.writeFile(new URL('public/models/hand_landmarker.task', root), model);
console.log(`Hand runtime copied; model SHA-256 ${createHash('sha256').update(model).digest('hex')}`);
