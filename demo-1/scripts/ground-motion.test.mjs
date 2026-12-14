import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as THREE from 'three';
import { loadRig } from './load-rig.mjs';
import { airborneClearance, FootSoles } from './ground-motion.mjs';

test('small foot-height errors stay planted while a continuous captured jump retains its height', () => {
  const heights = new Array(100).fill(1);
  heights.splice(10, 5, 1.04, 1.06, 1.08, 1.05, 1.03);
  heights.splice(40, 9, 1.02, 1.04, 1.12, 1.25, 1.4, 1.25, 1.12, 1.04, 1.02);
  const { clearance } = airborneClearance(heights);
  assert(clearance.slice(0, 40).every(value => value === 0));
  assert(clearance[44] > 0.35);
  assert(clearance.slice(41, 48).every(value => value > 0));
  assert(clearance.slice(49).every(value => value === 0));
});

test('all delivered takes place real shoe soles at the floor and preserve airborne intervals', async () => {
  const { scene: model } = await loadRig(new URL('../public/models/ballerina.glb', import.meta.url));
  model.updateMatrixWorld(true);
  let mesh;
  model.traverse(object => { if (object.isSkinnedMesh) mesh = object; });
  const soles = new FootSoles(mesh), p = new THREE.Vector3();
  const catalog = JSON.parse(await fs.readFile(new URL('../public/animations/catalog.json', import.meta.url), 'utf8'));
  for (const option of catalog.clips) {
    const capture = JSON.parse(await fs.readFile(new URL(`../public/${option.path}`, import.meta.url), 'utf8'));
    const grounding = capture.source.validation.grounding;
    assert(grounding, `${option.id} must carry grounding provenance`);
    const clip = THREE.AnimationClip.parse(capture.clip);
    const mixer = new THREE.AnimationMixer(model);
    mixer.clipAction(clip).play();
    let contacts = 0, maxContactError = 0, maxAir = 0;
    for (let frame = 0; frame < grounding.airborneClearance.length - 1; frame += 7) {
      for (const fraction of [0, 0.25, 0.5, 0.75]) {
        mixer.setTime((frame + fraction) / capture.source.fps);
        model.updateMatrixWorld(true);
        const height = soles.minimumY();
        const air = THREE.MathUtils.lerp(grounding.airborneClearance[frame], grounding.airborneClearance[frame + 1], fraction);
        const target = grounding.floor + grounding.soleClearance + air;
        assert(Math.abs(height - target) < 0.004, `${option.id} frame ${frame + fraction}: sole ${height}, target ${target}`);
        assert(height > grounding.floor - 0.002, `${option.id} penetrates the floor`);
        maxAir = Math.max(maxAir, air);
        if (!air) { contacts++; maxContactError = Math.max(maxContactError, Math.abs(height - target)); }
      }
    }
    // Independently compare the optimized solver with Three.js's CPU skinning.
    for (const fraction of [0, 0.14, 0.28, 0.55, 0.8, 0.99]) {
      mixer.setTime(clip.duration * fraction);
      model.updateMatrixWorld(true);
      let minimum = Infinity;
      for (const { index } of soles.vertices) minimum = Math.min(minimum, mesh.getVertexPosition(index, p).applyMatrix4(mesh.matrixWorld).y);
      assert(Math.abs(minimum - soles.minimumY()) < 1e-6);
    }
    assert(contacts > 20);
    if (option.id.includes('_sFM_')) assert(maxAir > 0.15, 'Recorded solo jumps must remain airborne');
    else assert(maxAir === 0, 'Basic standing steps must not float');
    console.log(JSON.stringify({ id: option.id, contacts, maxContactError, maxAir }));
    mixer.stopAllAction();
    mixer.uncacheRoot(model);
  }
});
