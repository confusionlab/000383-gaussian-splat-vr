import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const clips = JSON.parse(await fs.readFile(new URL('scripts/aist-clips.json', root), 'utf8'));
const catalog = [];
for (const entry of clips) {
  execFileSync('python3', ['scripts/download-aist.py', '--id', entry.id], { cwd: root, stdio: 'inherit' });
  execFileSync(process.execPath, ['scripts/prepare-aist.mjs', `.cache/aist/${entry.id}.json`, entry.path],
    { cwd: root, stdio: 'inherit' });
  const capture = JSON.parse(await fs.readFile(new URL(`public/${entry.path}`, root), 'utf8'));
  catalog.push({ ...entry, duration: capture.clip.duration, musicId: capture.source.audio.musicId });
}
const output = new URL('public/animations/catalog.json', root);
await fs.writeFile(output, `${JSON.stringify({ defaultId: 'gJB_sBM_cAll_d08_mJB1_ch01', clips: catalog }, null, 2)}\n`);
console.log(`Saved ${catalog.length} motion options: ${fileURLToPath(output)}`);
