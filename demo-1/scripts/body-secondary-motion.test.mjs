import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BodySecondaryMotion, BODY_DEFAULTS } from '../src/body-secondary-motion.js';

function accelerate(direction, { dt = 1 / 90, parameters = {} } = {}) {
  const body = new BodySecondaryMotion({ ...BODY_DEFAULTS, ...parameters });
  const position = new THREE.Vector3(), velocity = new THREE.Vector3(); body.rebase(position);
  for (let i = 0; i < Math.round(.22 / dt); i++) {
    velocity.addScaledVector(direction, 18 * dt); position.addScaledVector(velocity, dt); body.update(dt, position);
  }
  return { body, position, velocity, dt };
}

test('upward acceleration squashes, downward acceleration stretches, and sideways acceleration makes the top lag', () => {
  const up = accelerate(new THREE.Vector3(0, 1, 0)).body.getState();
  const down = accelerate(new THREE.Vector3(0, -1, 0)).body.getState();
  assert.ok(up.squash > .04); assert.ok(down.squash < -.04);
  for (const axis of ['x', 'z']) {
    const direction = new THREE.Vector3(); direction[axis] = 1;
    const right = accelerate(direction).body.getState(), left = accelerate(direction.negate()).body.getState();
    const component = axis === 'x' ? 0 : 1;
    assert.ok(right.sway[component] < -.06); assert.ok(left.sway[component] > .06);
  }
});

test('the spring rebounds and returns to the recorded shape during steady-speed movement', () => {
  const { body, position, velocity, dt } = accelerate(new THREE.Vector3(0, 1, 0), { parameters: { bodyDamping: .48, bodySpring: 3.2 } });
  let minimum = 0;
  for (let i = 0; i < 450; i++) {
    position.addScaledVector(velocity, dt); body.update(dt, position); minimum = Math.min(minimum, body.offset.y);
  }
  assert.ok(minimum < -.001); assert.ok(Math.abs(body.offset.y) < .00001);
});

test('zero strengths, scene exit, recovery rebases and long frames do not invent deformation', () => {
  const f = accelerate(new THREE.Vector3(1, 1, 0).normalize(), { parameters: { bodySquash: 0, bodySway: 0 } });
  assert.equal(f.body.offset.length(), 0);
  f.body.parameters = BODY_DEFAULTS; f.body.rebase(new THREE.Vector3(20, 10, 0));
  f.body.update(1 / 90, new THREE.Vector3(20, 10, 0)); assert.equal(f.body.offset.length(), 0);
  f.body.update(1, new THREE.Vector3(-20, 3, 0)); assert.equal(f.body.offset.length(), 0);
  f.body.update(1 / 90, new THREE.Vector3(-20, 3, 0), false); assert.equal(f.body.enabled, false);
});

test('limits remain finite under extreme motion and spring settings', () => {
  const body = new BodySecondaryMotion({ ...BODY_DEFAULTS, bodySquash: 3, bodySway: 3, bodySpring: 5, bodyDamping: .1 });
  for (let i = 0; i < 1000; i++) {
    body.update(.05, new THREE.Vector3(Math.sin(i) * 8, Math.cos(i) * 8, Math.sin(i * 2) * 8));
    assert.ok(body.offset.toArray().every(Number.isFinite));
    assert.ok(Math.abs(body.offset.y) <= BODY_DEFAULTS.bodySquashLimit / 100 + 1e-9);
    assert.ok(Math.hypot(body.offset.x, body.offset.z) <= BODY_DEFAULTS.bodySwayLimit + 1e-9);
  }
});

test('frame rates produce comparable squash and sway', () => {
  const values = [1 / 30, 1 / 60, 1 / 90].map(dt => accelerate(new THREE.Vector3(1, 1, 0).normalize(), { dt }).body.getState());
  for (const value of values) {
    assert.ok(Math.abs(value.squash - values[2].squash) < .012);
    assert.ok(Math.abs(value.sway[0] - values[2].sway[0]) < .02);
  }
});


test('flexible-body defaults settle monotonically without crossing the resting shape', () => {
  const body = new BodySecondaryMotion(BODY_DEFAULTS); const zero = new THREE.Vector3();
  body.rebase(zero); body.offset.set(.12, .1, -.12);
  let previous = body.offset.clone();
  for (let i = 0; i < 450; i++) {
    body.update(1 / 90, zero);
    assert.ok(body.offset.x >= 0 && body.offset.y >= 0 && body.offset.z <= 0);
    for (const axis of ['x', 'y', 'z']) assert.ok(Math.abs(body.offset[axis]) <= Math.abs(previous[axis]) + 1e-9);
    previous.copy(body.offset);
  }
  assert.ok(body.offset.length() < 1e-5);
});

test('wind flexibility bends behind travel in both axes and settles without ringing when stopped', () => {
  for (const axis of ['x', 'z']) for (const sign of [-1, 1]) {
    const body = new BodySecondaryMotion({ ...BODY_DEFAULTS, windBend: 2, airDrag: 0 });
    const rigid = new BodySecondaryMotion({ ...BODY_DEFAULTS, windBend: 0 });
    const position = new THREE.Vector3(); body.rebase(position); rigid.rebase(position);
    for (let i = 0; i < 240; i++) {
      position[axis] += sign / 90; body.update(1 / 90, position); rigid.update(1 / 90, position);
    }
    assert.ok(body.offset[axis] * sign < -.20);
    assert.ok(Math.abs(rigid.offset[axis]) < .0001);
    for (let i = 0; i < 600; i++) {
      body.update(1 / 90, position);
      assert.ok(body.offset[axis] * sign <= 1e-7);
    }
    assert.ok(body.offset.length() < 1e-5);
  }
});
