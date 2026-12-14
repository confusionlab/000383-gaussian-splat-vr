import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { MousePalmInput } from '../src/mouse-palm-input.js';

function fixture() {
  const canvas = new EventTarget(), captures = new Set();
  canvas.getBoundingClientRect = () => ({ left: 10, top: 20, width: 800, height: 600 });
  canvas.setPointerCapture = id => captures.add(id); canvas.hasPointerCapture = id => captures.has(id);
  const element = () => ({ hidden: true, style: {}, classList: { toggle() {} } });
  const cursor = element(), target = element(), input = new MousePalmInput(canvas, cursor, target);
  const camera = new THREE.PerspectiveCamera(45, 4 / 3, .1, 100); camera.position.z = 5; camera.updateMatrixWorld(true);
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), aim = new THREE.Vector3();
  return { input, camera, cursor, target, event(type, values = {}) {
    const event = Object.assign(new Event(type, { cancelable: true }), { clientX: 410, clientY: 320, button: 0, pointerId: 1 }, values);
    canvas.dispatchEvent(event);
  }, read(time = 1000, up = 1) { return input.read(camera, plane, time, up, aim); } };
}

test('only enabled primary-button holds supply a palm; release and cancel clear it', () => {
  const f = fixture(); f.event('pointerdown'); assert.equal(f.input.down, false);
  f.input.setEnabled(true); f.event('pointerdown', { button: 2 }); assert.equal(f.input.down, false);
  f.event('pointerdown'); const [palm] = f.read();
  assert.equal(palm.id, 'mouse-palm'); assert.equal(palm.up, 1); assert.equal(palm.previousPosition, null);
  assert.equal(f.read(1016, -1)[0].up, -1);
  f.event('pointerup'); assert.deepEqual(f.read(1032), []);
  f.event('pointerdown'); f.event('pointercancel'); assert.deepEqual(f.read(1048), []);
});

test('mouse motion maps into the dancer plane and camera changes do not manufacture palm velocity', () => {
  const f = fixture(); f.input.setEnabled(true); f.event('pointerdown'); f.read();
  f.event('pointermove', { clientX: 450, clientY: 280 }); const moving = f.read(1016)[0];
  assert.ok(moving.position.x > moving.previousPosition.x); assert.ok(moving.position.y > moving.previousPosition.y);
  f.camera.position.x += 1; f.camera.updateMatrixWorld(true);
  const stationary = f.read(1032)[0]; assert.ok(stationary.position.distanceTo(stationary.previousPosition) < 1e-9);
});

test('pointer capture preserves dragging over canvas edges and scene/mode changes hide the simulator', () => {
  const f = fixture(); f.input.setEnabled(true); f.event('pointerdown'); f.event('pointerleave');
  assert.equal(f.read().length, 1); assert.equal(f.cursor.hidden, false);
  f.input.setEnabled(false); assert.equal(f.cursor.hidden, true); assert.equal(f.target.hidden, true);
  assert.deepEqual(f.read(1016), []); assert.equal(f.input.down, false);
});

test('gaps between pointer events keep the old sample time, and stationary heartbeats preserve continuity', () => {
  const f = fixture(); f.input.setEnabled(true); f.event('pointerdown'); f.read(1000);
  f.event('pointermove', { clientY: 280 }); const moving = f.read(1020)[0];
  assert.equal(f.read(1040)[0].time, moving.time); assert.equal(f.read(1080)[0].time, moving.time);
  const stopped = f.read(1110)[0]; assert.equal(stopped.time, 1110);
  assert.ok(stopped.position.distanceTo(stopped.previousPosition) < 1e-9);
  assert.equal(f.read(1200)[0].time, 1200); assert.equal(f.read(1290)[0].time, 1290);
  f.event('pointermove', { clientY: 260 }); const resumed = f.read(1300)[0];
  assert.equal(resumed.time, 1300); assert.ok(resumed.position.y > resumed.previousPosition.y);
});
