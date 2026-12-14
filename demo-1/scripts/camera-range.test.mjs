import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CAMERA_RANGE_DEFAULTS, cameraRangeCorrection } from '../src/camera-range.js';
import { PalmScene } from '../src/palm-scene.js';
import { PortalScene } from '../src/portal-scene.js';

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const camera = () => {
  const c = new THREE.PerspectiveCamera(38, 1.6, .05, 50);
  c.position.set(0, 1.45, 5); c.lookAt(0, .55, 0); c.updateMatrixWorld(true); return c;
};

test('too-near and too-far positions ease monotonically into the camera ring at bounded speed', () => {
  for (const dt of [1 / 30, 1 / 60, 1 / 90]) for (const initial of [.1, 3, 6]) {
    const c = camera(), point = v(0, 2, 5 - initial);
    let previous = initial;
    for (let i = 0; i < Math.ceil(8 / dt); i++) {
      const result = cameraRangeCorrection(point, c, CAMERA_RANGE_DEFAULTS, dt);
      assert.ok(result.correction.length() <= CAMERA_RANGE_DEFAULTS.cameraRangeSpeed * dt + 1e-8);
      assert.equal(result.correction.y, 0);
      point.add(result.correction);
      const distance = Math.hypot(point.x, point.z - 5);
      if (initial > 4.15) assert.ok(distance <= previous + 1e-8 && distance >= 4.15 - 1e-8);
      else assert.ok(distance >= previous - 1e-8 && distance <= 3.85 + 1e-8);
      previous = distance;
    }
    assert.ok(previous >= 3.8499 && previous <= 4.1501);
  }
});

test('a zero distance disables drift, and directly under the eye remains finite', () => {
  const c = camera();
  assert.equal(cameraRangeCorrection(v(), c, { ...CAMERA_RANGE_DEFAULTS, cameraDistance: 0 }, .02).correction.length(), 0);
  const correction = cameraRangeCorrection(v(0, 0, 5), c, CAMERA_RANGE_DEFAULTS, .02).correction;
  assert.ok(correction.length() > 0); assert.ok([...correction].every(Number.isFinite));
});

test('desktop framing reserves space for the full dancer instead of pulling it through the viewport', () => {
  const c = camera(); c.userData.keepLandingVisible = true;
  const point = v(); let target;
  for (let i = 0; i < 300; i++) {
    const result = cameraRangeCorrection(point, c, { ...CAMERA_RANGE_DEFAULTS, cameraDistance: 1 }, 1 / 60);
    target = result.target; point.add(result.correction);
  }
  assert.ok(target > 2.5); assert.ok(Math.abs(Math.hypot(point.x, point.z - 5) - target) < .16);
  for (const y of [.02, 1.75]) assert.ok(Math.abs(point.clone().setY(y).project(c).y) < .92);
});

test('Feather and Portal converge to the same physical camera range during descent and retain it on the floor', () => {
  for (const Scene of [PalmScene, PortalScene]) {
    const scene = new Scene(), c = camera(), root = v(0, 1, 0);
    if (scene instanceof PalmScene) { scene.mode = 'flight'; scene.height = 3; scene.velocity = -.2; }
    else { scene.flightHeight = 3; scene.flightVelocity = -.2; }
    for (let i = 0; i < 900; i++) scene.update({ dt: 1 / 60, root, palms: [], camera: c });
    const position = root.clone().add(scene.offset);
    assert.ok(Math.abs(Math.hypot(position.x, position.z - 5) - 4) < .151);
    assert.equal(scene.mode, scene instanceof PalmScene ? 'floor' : 'ready');
    assert.equal(scene.landingRange.target, 4);
    // Camera motion is approached at bounded speed without snapping the actor.
    c.position.x += .7; c.updateMatrixWorld(true);
    for (let i = 0; i < 300; i++) scene.update({ dt: 1 / 60, root, palms: [], camera: c });
    const moved = root.clone().add(scene.offset);
    assert.ok(Math.abs(Math.hypot(moved.x - .7, moved.z - 5) - 4) < .151);
  }
});

test('angled throws keep horizontal ascent momentum and gently settle onto the four-metre landing ring', () => {
  for (const dt of [1 / 30, 1 / 60, 1 / 90]) {
    const scene = new PalmScene(), c = camera(), root = v();
    scene.mode = 'flight'; scene.height = 1; scene.velocity = 2.8; scene.horizontalVelocity.set(2, 0, -1);
    for (let i = 0; i < Math.round(.5 / dt); i++) scene.update({ dt, root, camera: c });
    assert.ok(scene.velocity > 0); assert.equal(scene.rangeActive, false);
    assert.ok(scene.horizontalVelocity.distanceTo(v(2, 0, -1)) < 1e-8);
    for (let i = 0; i < Math.ceil(10 / dt); i++) scene.update({ dt, root, camera: c });
    assert.equal(scene.mode, 'floor'); assert.equal(scene.horizontalVelocity.length(), 0);
    assert.ok(Math.abs(scene.landingRange.distance - 4) < .151);
  }
});
