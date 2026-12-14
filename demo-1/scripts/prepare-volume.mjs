import fs from 'node:fs/promises';
import { loadRig } from './load-rig.mjs';
import { sampleVolume, encodeVolume } from '../src/volume.js';

const rig = await loadRig(new URL('../public/models/ballerina.glb', import.meta.url));
let mesh;
rig.scene.traverse(object => { if (object.isSkinnedMesh) mesh = object; });
const { samples, stats } = sampleVolume(mesh.geometry, 80000);
await fs.writeFile(new URL('../public/models/ballerina-volume.bin', import.meta.url), Buffer.from(encodeVolume(samples)));
console.log(JSON.stringify(stats));
