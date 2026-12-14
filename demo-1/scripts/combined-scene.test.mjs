import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CombinedScene } from '../src/combined-scene.js';

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
function fixture() {
  const scene = new CombinedScene(), camera = new THREE.PerspectiveCamera(38, 1.6, .05, 50);
  camera.position.set(0, 1.45, 6); camera.lookAt(0, .75, 0); camera.updateMatrixWorld(true);
  let time = 0; const previous = new Map();
  return { scene, camera, step({ dt = .02, root = v(), hands = [], ...rest } = {}) {
    time += dt * 1000;
    const palms = hands.map(hand => {
      const palm = { id: 'right', open: true, tracked: true, time, up: 1, position: v(), ...hand };
      palm.previousPosition = previous.get(palm.id); return palm;
    });
    previous.clear(); palms.forEach(palm => previous.set(palm.id, palm.position.clone()));
    scene.update({ dt, root, camera, height: 1.9, palms, ...rest });
  } };
}

test('free hands can push; a supporting hand is reserved while another remains free', () => {
  const f = fixture(); f.step();
  assert.equal(f.scene.getState().interaction, 'force'); assert.ok(f.scene.canApplyForce('right'));
  f.step({ hands: [{}] });
  assert.equal(f.scene.getState().interaction, 'lift');
  assert.equal(f.scene.canApplyForce('right'), false); assert.equal(f.scene.canApplyForce('left'), true);
  assert.equal(f.scene.portalActive, false);
});

test('a supported dancer can be lifted, thrown sideways and caught again in the combined scene', () => {
  const f = fixture(); f.step({ hands: [{}] });
  for (let i = 0; i < 10; i++) f.step({ hands: [{}] });
  const position = v();
  for (let i = 0; i < 20; i++) { position.add(v(.02, .052)); f.step({ hands: [{ position: position.clone() }] }); }
  f.step({ hands: [{ position: position.clone() }] });
  assert.equal(f.scene.getState().tosses, 1); assert.equal(f.scene.getState().interaction, 'flight');
  assert.ok(f.scene.palm.velocity > 2.8); assert.ok(f.scene.palm.horizontalVelocity.x > .5);
  assert.equal(f.scene.canApplyForce('right'), false);
  for (let i = 0; i < 150 && f.scene.palm.velocity > 0; i++) f.step();
  const p = f.scene.palm, at = p.offset.clone().setY(p.height);
  f.step({ dt: .001, hands: [{ id: 'left', position: at }] });
  assert.equal(p.support, 'left'); assert.equal(p.mode, 'supported');
  assert.equal(p.horizontalVelocity.length(), 0); assert.equal(f.scene.portalActive, false);
});

test('pressing a lifted dancer transfers it to a visible exit and restores lift/catch physics without a position jump', () => {
  const f = fixture(); f.step({ hands: [{}] });
  for (let i = 0; i < 30; i++) f.step({ hands: [{ position: v(0, .5 * (i + 1) / 30) }] });
  const p = f.scene.palm, originalHeight = p.height;
  assert.ok(originalHeight > .4);
  const xz = p.offset.clone().setY(0), ceiling = 1.9 + originalHeight;
  f.step({ hands: [{ id: 'left', up: -1, position: xz.clone().setY(ceiling) }] });
  f.step({ hands: [{ id: 'left', up: -1, position: xz.clone().setY(ceiling - .4) }] });
  assert.equal(f.scene.portalActive, true); assert.ok(f.scene.portal.progress > 0);
  assert.equal(f.scene.canApplyForce('right'), false); assert.equal(f.scene.canApplyForce('left'), false);
  assert.ok(f.scene.portal.baseHeight > .4);
  const exit = f.scene.portal.destination.clone();
  assert.ok(exit.distanceTo(xz) >= .95);
  f.step({ hands: [{ id: 'left', up: -1, position: xz.clone().setY(0) }] });
  for (let i = 0; i < 50 && f.scene.portalActive; i++) f.step();
  assert.equal(f.scene.portalActive, false); assert.equal(f.scene.getState().transfers, 1);
  assert.ok(Math.hypot(p.offset.x - exit.x, p.offset.z - exit.z) < 1e-8);
  assert.equal(p.height, f.scene.portal.flightHeight); assert.equal(p.velocity, f.scene.portal.flightVelocity);
  assert.equal(f.scene.portalState, null);
  for (let i = 0; i < 300 && p.velocity > 0; i++) f.step();
  f.step({ dt: .001, hands: [{ position: p.offset.clone().setY(p.height) }] });
  assert.equal(p.mode, 'supported');
});

test('portal preview, tracking gaps, floor controls and resets cannot start conflicting interactions', () => {
  const f = fixture();
  f.step({ hands: [{ up: -1, position: v(0, 1.8) }], input: { blocked: 'Floor controls active' } });
  assert.equal(f.scene.portalActive, false); assert.equal(f.scene.palm.mode, 'floor');
  f.scene.preview();
  for (let i = 0; i < 160 && f.scene.portal.transfers === 0; i++) f.step();
  assert.equal(f.scene.getState().transfers, 1); assert.equal(f.scene.portalActive, false);
  f.scene.reset(); f.step();
  assert.equal(f.scene.getState().transfers, 0); assert.equal(f.scene.getState().tosses, 0);
  assert.equal(f.scene.palm.offset.length(), 0); assert.equal(f.scene.portal.previewTime, null);
  assert.equal(f.scene.canApplyForce('right'), true);
});

test('head contact expires across a tracking gap and probing cannot integrate flight twice', () => {
  const f = fixture();
  f.step({ hands: [{ up: -1, position: v(0, 1.9) }] });
  assert.equal(f.scene.portal.support, 'right'); assert.equal(f.scene.portalActive, false);
  for (let i = 0; i < 15; i++) f.step();
  assert.equal(f.scene.portal.support, null);
  f.step({ hands: [{ up: -1, position: v(0, .5) }] });
  assert.equal(f.scene.portalActive, false);
  f.scene.palm.mode = 'flight'; f.scene.palm.height = 1; f.scene.palm.velocity = 2;
  f.step();
  assert.equal(f.scene.portal.flightHeight, f.scene.palm.height);
  assert.equal(f.scene.portal.flightVelocity, f.scene.palm.velocity);
});

test('portal exit flight keeps its soft rise limit and descent speed until the next catch', () => {
  const f = fixture(), p = f.scene.palm;
  p.mode = 'flight'; p.height = 1; p.velocity = 3; f.scene.exitFlight = true;
  Object.assign(f.scene.portal.parameters, { riseHeight: 1.2, fallSpeed: .3 });
  let peak = p.height;
  for (let i = 0; i < 200; i++) {
    f.step(); peak = Math.max(peak, p.height); assert.ok(p.velocity >= -.3);
  }
  assert.ok(peak < 1.65, `Soft portal peak: ${peak}`);
  f.step({ dt: .001, hands: [{ position: p.offset.clone().setY(p.height) }] });
  assert.equal(p.mode, 'supported'); assert.equal(f.scene.exitFlight, false);
});
