import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { MocapDance } from '../src/dance.js';
import { ArmSecondaryMotion, ARM_DEFAULTS } from '../src/arm-secondary-motion.js';

function fixture(parameters = {}, turn = 0) {
  const model = new THREE.Group(), hips = new THREE.Bone(); hips.name = 'Hips';
  model.add(hips); model.rotation.y = turn;
  const bones = [hips], elbows = [];
  for (const [side, sign] of [['Left', 1], ['Right', -1]]) {
    const shoulder = new THREE.Bone(), arm = new THREE.Bone(), elbow = new THREE.Bone();
    shoulder.name = `${side}Shoulder`; arm.name = `${side}Arm`; elbow.name = `${side}ForeArm`;
    shoulder.position.set(.15 * sign, .5, 0); elbow.position.x = .4 * sign;
    hips.add(shoulder); shoulder.add(arm); arm.add(elbow);
    bones.push(shoulder, arm, elbow); elbows.push(elbow);
  }
  const tracks = [new THREE.VectorKeyframeTrack('Hips.position', [0, 20], [0, 1, 0, 0, 1, 0]),
    ...['Left', 'Right'].map(side => new THREE.QuaternionKeyframeTrack(`${side}Arm.quaternion`, [0, 20], [0, 0, 0, 1, 0, 0, 0, 1]))];
  const clip = new THREE.AnimationClip('Arms extended', 20, tracks);
  const dance = new MocapDance(model, { bones }, { source: {}, clip: THREE.AnimationClip.toJSON(clip) });
  const params = { ...ARM_DEFAULTS, ...parameters }, motion = new ArmSecondaryMotion(dance, params);
  let time = 0;
  const step = (y = 0, dt = 1 / 90, x = 0, z = 0) => {
    time += dt; dance.update(time); dance.applyWorldOffset(new THREE.Vector3(x, y, z));
    const before = elbows.map(elbow => elbow.getWorldPosition(new THREE.Vector3()));
    motion.update(dt);
    return elbows.map((elbow, i) => elbow.getWorldPosition(new THREE.Vector3()).y - before[i].y);
  };
  for (let i = 0; i < 30; i++) step();
  return { model, dance, motion, params, step };
}

test('upward shoulder acceleration makes both arms lag down; downward acceleration tilts them up', () => {
  for (const turn of [0, Math.PI / 2, Math.PI, 4.1]) {
    for (const sign of [1, -1]) {
      const f = fixture({}, turn); let tilt;
      for (let i = 1; i <= 25; i++) tilt = f.step(sign * 2 * (i / 90) ** 2);
      tilt.forEach(y => assert.ok(y * sign < -.025, `turn ${turn}, acceleration ${sign}, tilt ${y}`));
      assert.ok(Math.abs(tilt[0] - tilt[1]) < 1e-6);
    }
  }
});

test('a release rings past the recorded pose and damps back to rest', () => {
  const f = fixture({ armDamping: .32, armSpring: 1.7 });
  for (let i = 1; i <= 25; i++) f.step(2 * (i / 90) ** 2);
  const height = 2 * (25 / 90) ** 2;
  let up = 0, down = 0;
  for (let i = 0; i < 360; i++) {
    const y = f.step(height)[0]; up = Math.max(up, y); down = Math.min(down, y);
  }
  assert.ok(up > .01 && down < -.01, `Expected bounce on both sides: ${up}, ${down}`);
  f.motion.arms.forEach(arm => assert.ok(arm.offset.length() < .0001 && arm.velocity.length() < .001));
});

test('higher damping reduces secondary oscillation', () => {
  const peaks = [.2, 1.2].map(armDamping => {
    const f = fixture({ armDamping });
    for (const arm of f.motion.arms) arm.offset.z = .25;
    let rebound = 0;
    for (let i = 0; i < 180; i++) { f.step(); rebound = Math.min(rebound, f.motion.arms[0].offset.z); }
    return -rebound;
  });
  assert.ok(peaks[0] > .1); assert.ok(peaks[1] < .001);
});

test('bounded spring stays finite under extreme inputs, vertical arms and frame gaps', () => {
  const f = fixture({ armInertia: 3, armSpring: .5, armDamping: .1, armLimit: 12 });
  for (let i = 0; i < 500; i++) {
    f.step(i % 2 ? 5 : -5, 1 / 30);
    for (const arm of f.motion.arms) {
      assert.ok(arm.offset.length() <= THREE.MathUtils.degToRad(12) + 1e-8);
      assert.ok([...arm.offset, ...arm.velocity, ...arm.bone.quaternion].every(Number.isFinite));
    }
  }
  f.step(20, 2); f.step(20); f.step(20);
  assert.ok(f.motion.arms.every(arm => arm.acceleration === 0));
  f.dance.update(0);
  for (const arm of f.motion.arms) arm.elbow.position.set(0, .4, 0);
  f.motion.reset();
  for (let i = 1; i <= 20; i++) f.step(i * i * .001);
  assert.ok(f.motion.arms.every(arm => arm.offset.length() < 1e-6));
});

test('secondary rotation restores exactly before paused mixer updates and capture changes', () => {
  const f = fixture({}, 1.3);
  for (let i = 1; i <= 25; i++) f.step(2 * (i / 90) ** 2);
  assert.ok(f.motion.arms.some(arm => arm.bone.quaternion.angleTo(new THREE.Quaternion()) > .02));
  for (let i = 0; i < 100; i++) {
    f.dance.update(1);
    for (const arm of f.motion.arms) assert.ok(arm.bone.quaternion.angleTo(new THREE.Quaternion()) < 1e-7);
    f.dance.applyWorldRotation(f.motion.arms[0].bone, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), .2));
  }
  f.dance.setCapture({ source: {}, clip: THREE.AnimationClip.toJSON(f.dance.clip) });
  for (const arm of f.motion.arms) assert.ok(arm.bone.quaternion.angleTo(new THREE.Quaternion()) < 1e-7);
});

test('zero inertia or angle limit exactly preserves the animated pose; constant velocity creates no sustained tilt', () => {
  for (const params of [{ armInertia: 0 }, { armLimit: 0 }]) {
    const f = fixture(params);
    for (let i = 1; i <= 30; i++) f.step(i * i * .005);
    for (const arm of f.motion.arms) assert.deepEqual(arm.bone.quaternion.toArray(), [0, 0, 0, 1]);
  }
  const f = fixture();
  for (let i = 1; i < 900; i++) f.step(i / 90);
  assert.ok(f.motion.arms.every(arm => arm.offset.length() < .0001));
});

test('recovered tracking and a seek rebase do not manufacture an acceleration impulse', () => {
  const f = fixture(); f.motion.resetInput();
  f.step(20); f.step(20); f.step(20);
  assert.ok(f.motion.arms.every(arm => arm.offset.length() === 0));
  f.motion.rebase(); f.step(20);
  assert.ok(f.motion.arms.every(arm => arm.offset.length() === 0));
});

test('render rates produce comparable inertial motion', () => {
  const angles = [30, 60, 90, 120].map(fps => {
    const f = fixture();
    for (let i = 1; i <= fps; i++) f.step(.3 * Math.sin(2 * Math.PI * i / fps), 1 / fps);
    return f.motion.arms[0].offset.z;
  });
  assert.ok(Math.max(...angles) - Math.min(...angles) < .035, `Frame-rate spread: ${angles}`);
});


test('flexible-arm defaults return to the recorded pose without ringing', () => {
  const f = fixture();
  for (const arm of f.motion.arms) arm.offset.z = .2;
  let previous = .2;
  for (let i = 0; i < 450; i++) {
    f.step();
    const current = f.motion.arms[0].offset.z;
    assert.ok(current >= 0 && current <= previous + 1e-9); previous = current;
  }
  assert.ok(previous < .0001);
});

test('flexible arms bend opposite sideways travel through normal air and settle after stopping', () => {
  for (const sign of [-1, 1]) {
    const f = fixture({ windBend: 2, airDrag: 0 });
    const rest = fixture({ windBend: 0 });
    for (let i = 1; i <= 450; i++) { f.step(0, 1 / 90, 0, sign * i / 90); rest.step(0, 1 / 90, 0, sign * i / 90); }
    for (const arm of f.motion.arms) {
      assert.ok(arm.offset.length() > .2);
      const offset = arm.elbow.getWorldPosition(new THREE.Vector3()).sub(arm.bone.getWorldPosition(new THREE.Vector3()));
      assert.ok(offset.z * sign < -.08);
    }
    assert.ok(rest.motion.arms.every(arm => arm.offset.length() < .0001));
    for (let i = 0; i < 700; i++) f.step(0, 1 / 90, 0, sign * 450 / 90);
    assert.ok(f.motion.arms.every(arm => arm.offset.length() < .0001));
  }
});
