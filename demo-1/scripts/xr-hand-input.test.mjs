import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { XRHandInput } from '../src/xr-hand-input.js';

function fixture() {
  const input = new XRHandInput();
  const dolly = new THREE.Group();
  dolly.position.z = 2.3;
  const brushes = Array.from({ length: 3 }, () => ({
    active: false, start: new THREE.Vector3(), end: new THREE.Vector3(),
    velocity: new THREE.Vector3(), direction: new THREE.Vector3(0, 0, -1),
    projection: new THREE.Vector4(), data: new THREE.Vector4(),
  }));
  const source = { hand: new Map(['wrist', 'middle-finger-metacarpal', 'middle-finger-phalanx-proximal', 'thumb-tip',
    'index-finger-tip', 'middle-finger-tip'].map(name => [name, name])) };
  let x = 0, z = -.5, lift = 0, closed = false, pinching = false, tracked = true, middleHeight = 1.23;
  const frame = {
    session: { inputSources: [source] },
    getViewerPose: () => ({ transform: { matrix: new THREE.Matrix4().makeTranslation(0, 1.6, 0).elements } }),
    getJointPose(name) {
      if (!tracked) return null;
      const positions = {
        wrist: [x, 1, z], 'middle-finger-metacarpal': [x, 1.08, z],
        'middle-finger-phalanx-proximal': [x, 1.12, z],
        'thumb-tip': [x + (pinching ? 0.01 : 0.1), 1.2, z],
        'index-finger-tip': [x, 1.2, z],
        'middle-finger-tip': [x, closed ? 1.04 : middleHeight, z],
      };
      const position = new THREE.Vector3(...positions[name]);
      position.y += lift;
      return { transform: { position } };
    },
  };
  return { input, brushes, frame, source, sample: (now, target) => input.update(frame, {}, dolly, brushes, now, target),
    move: value => { x = value; }, close: value => { closed = value; },
    pinch: value => { pinching = value; }, track: value => { tracked = value; },
    flex: value => { middleHeight = value; }, reach: distance => { z = -distance; },
    lift: value => { lift = value; } };
}

test('open hands act like a mouse at the dancer depth without pinch, first-contact or stationary force', () => {
  const f = fixture();
  f.sample(1000);
  assert.equal(f.brushes[0].active, false);
  f.move(0.02); f.sample(1020);
  assert.equal(f.brushes[0].active, true);
  assert.ok(Math.abs(f.brushes[0].velocity.x - 4.6) < 1e-6);
  assert.ok(Math.abs(f.brushes[0].end.z) < 1e-6);
  assert.equal(f.brushes[0].data.w, 2); // GPU projects every particle into screen space.
  assert.ok(Math.abs(f.brushes[0].data.x ** 2 - 3) < 1e-6); // 3x coverage area
  assert.equal(f.brushes[0].data.y, 1); // Force gain is unchanged.
  f.sample(1040);
  assert.equal(f.brushes[0].active, false);
});

test('pinch focuses the brush; a closed fist releases and reopening seeds a new baseline', () => {
  const f = fixture();
  f.sample(1000); f.pinch(true); f.move(0.02); f.sample(1020);
  assert.equal(f.brushes[0].active, true);
  assert.ok(Math.abs(f.brushes[0].data.x - 0.55 * Math.sqrt(3)) < 1e-6);
  assert.equal(f.brushes[0].data.y, 1.8);
  f.pinch(false); f.close(true); f.move(0.04); f.sample(1040);
  assert.equal(f.brushes[0].active, false);
  f.close(false); f.move(0.06); f.sample(1060);
  assert.equal(f.brushes[0].active, false);
  f.move(0.08); f.sample(1080);
  assert.equal(f.brushes[0].active, true);
});

test('lost tracking, missing frames and long gaps cannot leave a force or sweep across a jump', () => {
  const f = fixture();
  f.sample(1000); f.move(0.02); f.sample(1020);
  f.track(false); f.sample(1040);
  assert.equal(f.brushes[0].active, false);
  f.track(true); f.move(1); f.sample(1060);
  assert.equal(f.brushes[0].active, false);
  assert.deepEqual(f.brushes[0].start.toArray(), f.brushes[0].end.toArray());
  f.move(2); f.sample(2000);
  assert.deepEqual(f.brushes[0].start.toArray(), f.brushes[0].end.toArray());
  f.input.update(null, {}, new THREE.Group(), f.brushes, 2020);
  assert.equal(f.input.count, 0);
  assert.equal(f.brushes[0].active, false);
});

test('native hands still work when a transient pointer has no pose', () => {
  const f = fixture();
  f.frame.session.inputSources = [{ targetRayMode: 'transient-pointer' }, f.source,
    { hand: f.source.hand, handedness: 'right' }];
  f.sample(1000); f.move(0.02); f.sample(1020);
  assert.equal(f.input.count, 2);
  assert.equal(f.brushes[0].active, true);
  assert.equal(f.brushes[1].active, true);
  assert.equal(f.brushes[2].active, false);
});

test('current head pose and dancer depth update alignment without creating stationary-hand forces', () => {
  const f = fixture();
  f.sample(1000);
  f.frame.getViewerPose = () => ({ transform: { matrix: new THREE.Matrix4().compose(
    new THREE.Vector3(.1, 1.6, 0), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), .12),
    new THREE.Vector3(1, 1, 1),
  ).elements } });
  const dolly = new THREE.Group(); dolly.position.z = 2.3;
  f.input.update(f.frame, {}, dolly, f.brushes, 1020, new THREE.Vector3(.2, 1, .2));
  assert.equal(f.brushes[0].active, false);
  assert.deepEqual(f.brushes[0].start.toArray(), f.brushes[0].end.toArray());
  f.move(0.02); f.sample(1040);
  assert.equal(f.brushes[0].active, true);
  assert.ok(f.brushes[0].velocity.x > 1);
});

test('projection follows the initial viewer/dolly orientation and preserves vertical gestures', () => {
  const f = fixture();
  const dolly = new THREE.Group();
  dolly.position.x = 2.3; dolly.rotation.y = Math.PI / 2;
  f.input.update(f.frame, {}, dolly, f.brushes, 1000);
  assert.ok(Math.abs(f.brushes[0].end.x) < 1e-6);
  assert.ok(Math.abs(f.brushes[0].end.y - (1.6 + (1.216 - 1.6) * 4.6)) < 1e-6);
  f.move(0.02);
  f.input.update(f.frame, {}, dolly, f.brushes, 1020);
  assert.ok(Math.abs(f.brushes[0].velocity.z + 4.6) < 1e-6);
  dolly.position.y = 0.02;
  f.input.update(f.frame, {}, dolly, f.brushes, 1040);
  assert.ok(Math.abs(f.brushes[0].velocity.y - 4.6) < 1e-6);
});

test('extended hand point keeps its screen coordinates under perspective, head motion and dolly transforms', () => {
  const f = fixture();
  const dolly = new THREE.Group();
  dolly.position.set(2, .1, 1); dolly.rotation.y = .4;
  const viewerMatrix = new THREE.Matrix4().compose(new THREE.Vector3(.12, 1.55, .1),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(.08, -.12, .04)), new THREE.Vector3(1, 1, 1));
  f.frame.getViewerPose = () => ({ transform: { matrix: viewerMatrix.elements } });
  dolly.updateMatrixWorld(true);
  const camera = new THREE.PerspectiveCamera(78, 1.1, .05, 50);
  camera.matrixAutoUpdate = false;
  camera.matrix.multiplyMatrices(dolly.matrixWorld, viewerMatrix);
  camera.updateMatrixWorld(true);
  const target = new THREE.Vector3(0, 0, -2).applyMatrix4(camera.matrixWorld);
  f.input.update(f.frame, {}, dolly, f.brushes, 1000, target);
  assert.equal(f.input.count, 1);
  const tip = new THREE.Vector3(0, 1.216, -.5).applyMatrix4(dolly.matrixWorld).project(camera);
  const cursor = f.brushes[0].end.clone().project(camera);
  assert.ok(Math.abs(cursor.x - tip.x) < 1e-6);
  assert.ok(Math.abs(cursor.y - tip.y) < 1e-6);
});

test('moving a finger without moving the wrist/knuckle cannot shift or push the hand brush', () => {
  const f = fixture();
  f.sample(1000);
  const start = f.brushes[0].end.toArray();
  f.flex(1.19); f.sample(1020);
  assert.equal(f.input.count, 1);
  assert.equal(f.brushes[0].active, false);
  assert.deepEqual(f.brushes[0].end.toArray(), start);
  assert.ok(f.input.history.get(f.source).point.y > 1.12); // Beyond the knuckle.
});

test('equal visible swipes have equal strength at different hand reaches and dancer distances', () => {
  for (const reach of [.25, .5, .9]) {
    for (const stageDistance of [1.2, 2.3, 5]) {
      const f = fixture();
      const target = new THREE.Vector3(0, 1, 2.3 - stageDistance);
      // Keep the same initial view angle with different physical reaches.
      f.lift(.384 * (1 - reach / .5));
      f.reach(reach); f.sample(1000, target);
      f.move(.02 * reach / .5); f.sample(1020, target);
      assert.equal(f.brushes[0].active, true);
      assert.ok(Math.abs(f.brushes[0].velocity.x - 4.6) < 1e-6);
      assert.ok(Math.abs(f.brushes[0].end.x - .04 * 2.3) < 1e-6);
      assert.equal(f.brushes[0].data.y, 1);
      assert.ok(Math.abs(f.brushes[0].data.x ** 2 - 3) < 1e-6);
    }
  }
});

test('matching visible strokes supply identical GPU brush inputs at near and far hand reaches', () => {
  const strokes = [.25, .5, .9].map(reach => {
    const f = fixture();
    f.reach(reach); f.lift(.384 * (1 - reach / .5));
    f.sample(1000);
    return [.005, .01, .015].map((x, index) => {
      f.move(x * reach / .5); f.sample(1020 + index * 20);
      const brush = f.brushes[0];
      return [...brush.start, ...brush.end, ...brush.velocity, ...brush.direction, ...brush.data];
    });
  });
  for (const stroke of strokes.slice(1)) {
    stroke.forEach((sample, index) => sample.forEach((value, component) => {
      assert.ok(Math.abs(value - strokes[0][index][component]) < 1e-6);
    }));
  }
});

test('moving an off-center hand toward the headset changes aim without generating lateral force', () => {
  const f = fixture();
  f.move(.1); f.sample(1000);
  const previousX = f.brushes[0].end.x;
  f.reach(.25); f.sample(1020);
  assert.ok(f.brushes[0].end.x > previousX);
  assert.equal(f.brushes[0].active, false);
  assert.equal(f.brushes[0].velocity.length(), 0);
});

test('hands behind the viewer and targets behind the view cannot create unbounded strokes', () => {
  const f = fixture();
  f.frame.getViewerPose = () => ({ transform: { matrix: new THREE.Matrix4().makeTranslation(0, 1.6, -1).elements } });
  f.sample(1000);
  assert.equal(f.input.count, 0);
  assert.equal(f.brushes[0].active, false);
});

test('missing viewer pose waits for tracking and reacquisition seeds a new baseline', () => {
  const f = fixture();
  const viewerPose = f.frame.getViewerPose;
  f.frame.getViewerPose = () => null;
  f.sample(1000);
  assert.equal(f.input.count, 0);
  f.frame.getViewerPose = viewerPose;
  f.move(1); f.sample(1020);
  assert.equal(f.input.count, 1);
  assert.equal(f.brushes[0].active, false);
});
