import test from 'node:test';
import { resistRise, riseResistanceBand } from '../src/rise-resistance.js';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PortalScene, portalContact, PORTAL_DEFAULTS, choosePortalExit, portalFitsView } from '../src/portal-scene.js';

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
function fixture() {
  const scene = new PortalScene(), camera = new THREE.PerspectiveCamera(38, 1.6, .05, 50);
  camera.position.set(0, 1.45, 5); camera.lookAt(0, .55, 0); camera.updateMatrixWorld(true);
  let time = 0, last = null;
  const step = ({ y = 1.9, up = -1, present = true, blocked = null, x = scene.origin?.x || 0, dt = .02, root = v(0, 1, 0), looped = false } = {}) => {
    time += dt * 1000;
    const position = v(x, y, scene.origin?.z || 0);
    const palms = present ? [{ id: 'right', open: true, tracked: true, up, position, previousPosition: last, time }] : [];
    scene.update({ dt, root, palms, input: { blocked }, camera, height: 1.9, looped });
    last = position;
    return scene;
  };
  return { scene, camera, step };
}

test('only an open, tracked, face-down palm at the head initiates compression', () => {
  const palm = { open: true, up: -1, position: v(0, 1.9) };
  assert.equal(portalContact(palm, v(), 1.9, PORTAL_DEFAULTS).contact, true);
  for (const change of [{ up: 1 }, { up: null }, { open: false }, { tracked: false }, { position: null }, { position: v(2, 1.9) }, { position: v(0, .3) }])
    assert.equal(portalContact({ ...palm, ...change }, v(), 1.9, PORTAL_DEFAULTS).contact, false);
});

test('press progress drives a linked exit, stays clamped, and holds when the palm rises or tracking drops', () => {
  const f = fixture(); f.step({ up: 1 }); assert.equal(f.scene.destination, null);
  f.step(); assert.equal(f.scene.destination, null); assert.equal(f.scene.locked, false);
  f.step({ y: .95 }); assert.ok(f.scene.destination); assert.ok(f.scene.origin.distanceTo(v()) < 1e-8); assert.equal(f.scene.progress, .5); assert.ok(f.scene.speed > 0);
  f.step({ y: 1.3 }); assert.equal(f.scene.progress, .5);
  for (let i = 0; i < 20; i++) f.step({ present: false });
  assert.equal(f.scene.mode, 'paused'); assert.equal(f.scene.progress, .5); assert.equal(f.scene.speed, 0);
  f.step({ y: .95 }); f.step({ y: .4 }); assert.ok(f.scene.progress > .7);
  f.step({ y: -.2 }); assert.equal(f.scene.progress, 1); assert.equal(f.scene.mode, 'settling');
});

test('input suppression and palm-up gestures cannot advance an acquired press', () => {
  const f = fixture(); f.step(); f.step({ y: 1 });
  const progress = f.scene.progress;
  f.step({ y: .2, blocked: 'Floor controls active' }); assert.equal(f.scene.progress, progress);
  f.step({ y: .2, up: 1 }); assert.equal(f.scene.progress, progress);
});

test('faster downward strokes supply greater splash speed, and same-view reprojection excludes camera motion', () => {
  const slow = fixture(), fast = fixture();
  slow.step(); fast.step(); slow.step({ y: 1.895 }); fast.step({ y: 1.88 });
  assert.ok(fast.scene.speed > slow.scene.speed * 3);
  fast.scene.update({ dt: .02, root: v(), camera: fast.camera, palms: [{ id: 'right', open: true, up: -1,
    position: v(0, 1.7), previousPosition: v(0, 1.7), time: 60 }] });
  assert.equal(fast.scene.speed, 0);
});

test('handoff promotes the exit to the new source and requires another head-height gesture', () => {
  const f = fixture(); f.step(); f.step({ y: 0 });
  const exit = f.scene.destination.clone();
  for (let i = 0; i < 40; i++) f.step({ y: 0 });
  assert.equal(f.scene.transfers, 1); assert.equal(f.scene.progress, 0);
  assert.ok(f.scene.origin.distanceTo(exit) < 1e-8); assert.equal(f.scene.destination, null);
  f.step({ y: f.scene.height + f.scene.flightHeight });
  f.step({ y: .7 }); assert.ok(f.scene.destination); assert.ok(f.scene.progress > .5);
});

test('exits are separated to a side with the entire dancer inside landscape and portrait views', () => {
  for (const aspect of [1.6, 1, .6]) {
    const f = fixture(); f.camera.aspect = aspect; f.camera.updateProjectionMatrix();
    for (const random of [() => 0, () => .5, () => .99999]) {
      const exit = choosePortalExit(v(), f.camera, 1.9, random);
      if (exit) { assert.ok(Math.abs(exit.x) >= .95); assert.ok(portalFitsView(exit, f.camera, 1.9)); }
    }
  }
  const f = fixture(); f.camera.lookAt(0, 10, 6); f.camera.updateMatrixWorld(true);
  assert.equal(choosePortalExit(v(), f.camera), null);
});

test('a preview does not depend on playback and can complete a full transfer', () => {
  const f = fixture(); f.scene.preview();
  let maxSpeed = 0;
  for (let i = 0; i < 200; i++) { f.step({ present: false }); maxSpeed = Math.max(maxSpeed, f.scene.speed); }
  assert.equal(f.scene.transfers, 1); assert.ok(maxSpeed > .5);
});


test('recorded floor travel stays free until compression begins and resumes after transfer', () => {
  const f = fixture();
  for (let i = 0; i < 30; i++) {
    const root = v(Math.sin(i) * .2, 1, Math.cos(i) * .15);
    f.step({ root, present: false });
    assert.ok(f.scene.worldOffset(root).length() < 1e-9);
    assert.ok(f.scene.origin.distanceTo(root.clone().setY(0)) < 1e-9);
  }
  const root = v(.1, 1, .1);
  f.step({ root, x: .1 }); assert.equal(f.scene.locked, false);
  f.step({ root, x: .1, y: 1.8 }); assert.equal(f.scene.locked, true);
  const anchor = f.scene.origin.clone();
  for (let i = 0; i < 20; i++) {
    const moved = v(Math.sin(i), 1, Math.cos(i)); f.step({ root: moved, present: false });
    const position = moved.clone().add(f.scene.worldOffset(moved)).setY(0);
    assert.ok(position.distanceTo(anchor) < 1e-9);
  }
  f.step({ root, x: .1, y: 1.8 }); f.step({ root, x: .1, y: 0 });
  for (let i = 0; i < 40; i++) f.step({ root, present: false });
  assert.equal(f.scene.transfers, 1); assert.equal(f.scene.locked, false);
  const first = root.clone().add(f.scene.worldOffset(root));
  const moved = root.clone().add(v(.2, 0, -.1)); f.step({ root: moved, present: false });
  const next = moved.clone().add(f.scene.worldOffset(moved));
  assert.ok(Math.abs(next.x - first.x - .2) < 1e-9); assert.ok(Math.abs(next.z - first.z + .1) < 1e-9);
});

test('the exit retains measured launch speed and gravity governs motion below the upper resistance band', () => {
  const heights = [];
  for (const speed of [.5, 2, 4]) {
    const f = fixture(); f.step();
    let y = 1.9;
    while (f.scene.mode !== 'settling') { y -= speed * .02; f.step({ y }); }
    const launch = speed;
    assert.ok(Math.abs(f.scene.launchSpeed - launch) < 1e-8);
    assert.ok(Math.abs(f.scene.exitVelocity - launch) < 1e-8);
    for (let i = 0; i < 2; i++) f.step({ present: false });
    assert.ok(Math.abs(f.scene.exitVelocity - (launch - PORTAL_DEFAULTS.gravity * .04)) < 1e-8);
    heights.push(f.scene.exitLift);
    for (let i = 0; i < 3000 && (!f.scene.transfers || f.scene.flightHeight > 0); i++) f.step({ present: false });
    assert.equal(f.scene.transfers, 1); assert.equal(f.scene.flightHeight, 0); assert.equal(f.scene.flightVelocity, 0);
  }
  assert.ok(heights[2] > heights[1] && heights[1] > heights[0]);
});

test('fast presses retain their speed and ease near the soft rise height at different frame rates', () => {
  for (const dt of [1 / 30, 1 / 60, 1 / 90]) for (const ceiling of [.3, .8, 1.5, 4.8]) {
    const f = fixture(); f.scene.parameters.riseHeight = ceiling;
    f.step({ dt }); f.step({ dt, y: 0 });
    assert.equal(f.scene.speed, 6); assert.equal(f.scene.launchSpeed, 6);
    let peak = 0, previous = 0, maxStep = 0;
    for (let i = 0; i < 1000; i++) {
      f.step({ dt, present: false });
      const y = f.scene.locked ? f.scene.exitLift : f.scene.flightHeight;
      peak = Math.max(peak, y); maxStep = Math.max(maxStep, Math.abs(y - previous)); previous = y;
      // Small targets allow more overshoot so crossing them never cuts speed.
      assert.ok(y < ceiling * 1.7);
      if (f.scene.transfers && y === 0) break;
    }
    assert.ok(peak > ceiling * .65); assert.ok(maxStep <= 6 * dt + 1e-8);
    assert.equal(f.scene.flightHeight, 0);
  }
});

test('resistance preserves upward speed below the top, increases near it, and leaves descent alone', () => {
  assert.equal(resistRise(0, 6, .8, .32, 1 / 120), 6);
  const midway = resistRise(.55, 6, .8, .32, 1 / 120);
  const nearTop = resistRise(.77, 6, .8, .32, 1 / 120);
  assert.ok(midway > nearTop); assert.ok(nearTop > 0);
  assert.equal(resistRise(.79, -.72, .8, .32, 1 / 120), -.72);
  const beyondTop = resistRise(.9, 6, .8, .32, 1 / 120);
  assert.ok(beyondTop > 0 && beyondTop < nearTop);
});


test('default rise distributes braking across the ascent without a last-moment velocity cut', () => {
  const scene = new PortalScene(); scene.flightVelocity = 6;
  assert.equal(scene.parameters.riseHeight, 4.8);
  assert.ok(riseResistanceBand(scene.parameters.riseHeight) > 4.3);
  let maxDeceleration = 0, peak = 0;
  while (scene.flightVelocity > 0) {
    const previous = scene.flightVelocity;
    scene.integrateFlight(1 / 120);
    maxDeceleration = Math.max(maxDeceleration, (previous - scene.flightVelocity) * 120);
    peak = Math.max(peak, scene.flightHeight);
  }
  // Former fast-launch peak was 3.11 m with 9.23 m/s² peak deceleration.
  assert.ok(maxDeceleration < 5, `Peak deceleration ${maxDeceleration}`);
  assert.ok(peak > 4.6 && peak < 4.8, `Fast-launch peak ${peak}`);
});

test('crossing and overshooting the target has continuous, bounded resistance', () => {
  const height = PORTAL_DEFAULTS.riseHeight, band = riseResistanceBand(height), dt = 1 / 120;
  const below = resistRise(height - .001, 6, height, band, dt);
  const above = resistRise(height + .001, 6, height, band, dt);
  assert.ok(Math.abs(above - below) < .0001);
  const farAbove = resistRise(height * 10, 6, height, band, dt);
  assert.ok(farAbove > 6 * Math.exp(-9 / band * dt));
  assert.ok(farAbove > 5.8, 'Overshoot must not erase upward momentum');
});
