import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadRig } from './load-rig.mjs';
import { HandParticleField, HandTrailPool, HAND_DEFAULTS, normalizeHandParameters, sampleHandSurface, MAX_HAND_POINTS } from '../src/hand-particles.js';

async function fixture(parameters = {}) {
  const { scene } = await loadRig(new URL('../public/models/xr-hands/right.glb', import.meta.url));
  const parent = new THREE.Group(); parent.add(scene); parent.updateMatrixWorld(true);
  let mesh; const bones = []; scene.traverse(object => { if (object.isSkinnedMesh) mesh = object; if (object.isBone) bones.push(object); });
  const field = new HandParticleField(parent, { ...HAND_DEFAULTS, style: 'particles', trailRate: 4200, scatter: 0, ...parameters }); field.addHand('right', mesh);
  return { scene, parent, mesh, field, hand: field.hands.get('right'), update(now, dt = .02, tracked = true) {
    scene.updateWorldMatrix(true, true); field.update(new Set(tracked ? ['right'] : []), now, dt);
  } };
}

test('surface samples are deterministic, lie on hand triangles and retain normalized skeletal influences', async () => {
  const { mesh } = await fixture();
  const first = sampleHandSurface(mesh, 200), second = sampleHandSurface(mesh, 200);
  assert.deepEqual(first.bind, second.bind); assert.deepEqual(first.weights, second.weights);
  const box = new THREE.Box3().setFromBufferAttribute(mesh.geometry.attributes.position);
  const point = new THREE.Vector3();
  for (let i = 0; i < 200; i++) {
    point.fromArray(first.bind, i * 3).applyMatrix4(mesh.bindMatrix.clone().invert());
    assert.ok(box.clone().expandByScalar(1e-7).containsPoint(point));
    assert.ok(Math.abs(first.weights.slice(i * 4, i * 4 + 4).reduce((a, b) => a + b, 0) - 1) < 1e-6);
    assert.ok(first.joints.slice(i * 4, i * 4 + 4).every(index => index < mesh.skeleton.bones.length));
  }
});

test('dots follow the skinned hand and only moving surfaces emit, including stationary fingers and reacquisition', async () => {
  const f = await fixture(); f.update(1);
  assert.equal(f.hand.surfaceCount, HAND_DEFAULTS.density);
  assert.equal(f.field.pool.births, 0);
  const first = f.hand.points.geometry.attributes.position.array.slice(0, 3);
  f.update(1.02); assert.equal(f.field.pool.births, 0);
  f.scene.position.x += .02; f.update(1.04);
  const moved = f.hand.points.geometry.attributes.position.array.slice(0, 3);
  assert.ok(Math.abs(moved[0] - first[0] - .02) < 1e-6);
  assert.equal(f.field.pool.births, 84); // 4,200/s at the 20 ms motion sample.
  assert.equal(f.field.trailMaterial.uniforms.uOpacity.value, 1);
  assert.ok(f.field.pool.life.slice(0, 84).every(life => Math.abs(life - 2.4) < 1e-6));
  const births = f.field.pool.births; f.update(1.06); assert.equal(f.field.pool.births, births);
  f.update(1.08, .02, false); assert.equal(f.hand.points.visible, false);
  f.scene.position.x += 2; f.update(1.1); assert.equal(f.field.pool.births, births);
  f.update(4); assert.equal(f.field.pool.alive, 0);
  assert.ok(f.hand.points.geometry.attributes.position.array.every(Number.isFinite));
});

test('only tracked hand surfaces render at full default opacity, even with legacy arm settings', async () => {
  const f = await fixture();
  f.field.setParameters(normalizeHandParameters({ style: 'particles', forearmLength: .8, forearmDensity: 2 })); f.update(1);
  assert.equal(f.hand.points.geometry.drawRange.count, HAND_DEFAULTS.density);
  assert.equal(f.hand.points.geometry.attributes.position.count, MAX_HAND_POINTS);
  assert.equal(f.field.material.uniforms.uOpacity.value, 1);
  assert.equal(f.field.parameters.forearmLength, undefined);
  assert.equal(f.field.parameters.forearmDensity, undefined);
  assert.equal(f.field.getState().hands[0].forearm, undefined);
});

test('trail storage is bounded, drifts independently, and expires after gaps', () => {
  const pool = new HandTrailPool(3), positions = new Float32Array(9), lives = new Float32Array(3);
  for (let i = 0; i < 10; i++) pool.emit([i, 0, 0], [1, 0, 0], 1, 1);
  assert.equal(pool.used, 3); assert.equal(pool.births, 10);
  assert.equal(pool.update(1.1, .05, 0, positions, lives), 3);
  assert.ok(lives.every(value => value > 0 && value < 1));
  assert.ok([...positions].every(Number.isFinite));
  assert.equal(pool.update(3, 1.9, 0, positions, lives), 0);
  pool.clear(); assert.equal(pool.births, 0);
});

test('mode changes clear particle history; parameters are bounded and default to mesh with no generation', async () => {
  assert.equal(normalizeHandParameters().style, 'mesh');
  assert.equal(normalizeHandParameters().meshOpacity, 10);
  assert.equal(normalizeHandParameters().trailRate, 0);
  assert.equal(normalizeHandParameters({ meshOpacity: 200 }).meshOpacity, 100);
  assert.equal(normalizeHandParameters({ density: 999999 }).density, 8000);
  assert.equal(normalizeHandParameters().opacity, 100);
  const f = await fixture(); f.update(1); f.scene.position.x += .02; f.update(1.02);
  assert.ok(f.field.pool.births > 0);
  f.field.setParameters({ ...f.field.parameters, style: 'mesh', trailRate: 0 }); f.update(1.04);
  assert.equal(f.field.root.visible, false); assert.equal(f.field.pool.alive, 0);
  f.field.setParameters({ ...f.field.parameters, style: 'particles' }); f.update(1.06);
  assert.equal(f.field.pool.births, 0);
  f.field.clear(); assert.equal(f.field.root.visible, false);
});

test('mesh hands emit no particles by default, can generate trails without surface dots, and stop at zero', async () => {
  const f = await fixture(HAND_DEFAULTS); f.update(1);
  f.scene.position.x += .02; f.update(1.02);
  assert.equal(f.field.pool.births, 0); assert.equal(f.hand.points.visible, false);
  f.field.setParameters({ ...f.field.parameters, trailRate: 1000 }); f.update(1.04);
  f.scene.position.x += .02; f.update(1.06);
  assert.equal(f.field.pool.births, 20); assert.equal(f.hand.points.visible, false);
  assert.equal(f.field.getState().hands[0].surface, 0);
  f.field.setParameters({ ...f.field.parameters, trailRate: 0 });
  f.scene.position.x += .02; f.update(1.08);
  assert.equal(f.field.pool.births, 20); assert.ok(f.field.pool.alive > 0);
  f.update(4); f.update(4.02);
  assert.equal(f.field.pool.alive, 0); assert.equal(f.field.root.visible, false);
});
