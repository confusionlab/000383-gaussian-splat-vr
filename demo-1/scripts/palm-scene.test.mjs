import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PalmScene, PALM_DEFAULTS, palmNormal, projectPalm, projectPalmMotion, webcamPalmUp } from '../src/palm-scene.js';
import { MocapDance } from '../src/dance.js';
import { XRHandInput } from '../src/xr-hand-input.js';

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const near = (a, b, epsilon = 1e-6) => assert.ok(Math.abs(a - b) < epsilon, `${a} != ${b}`);
function fixture(parameters) {
  const scene = new PalmScene(parameters); let now = 1000;
  return { scene, step({ root = v(0, 1), position = v(), present = true, up = 1, open = true, dt = .02, ...rest } = {}) {
    now += dt * 1000;
    return scene.update({ dt, root, palms: present ? [{ id: 'right', time: now, position, up, open }] : [], ...rest });
  } };
}

test('only an open upturned palm beneath the dancer can acquire support', () => {
  for (const input of [{ up: -.9 }, { open: false }, { position: v(1, 0) }, { position: v(0, 1) }]) {
    const f = fixture(); f.step(input); assert.equal(f.scene.mode, 'floor');
  }
  const f = fixture(); f.step(); assert.equal(f.scene.mode, 'supported');
  assert.equal(f.scene.tosses, 0);
});

test('debug reports orientation, contact geometry, and support from the actual catch gates', () => {
  const f = fixture();
  f.step({ up: -1 });
  assert.equal(f.scene.debug.hands[0].palmUp, false);
  assert.equal(f.scene.debug.hands[0].contact, false);
  assert.equal(f.scene.debug.hands[0].reason, 'Palm is not facing up');
  f.step({ position: v(1, 0) });
  assert.equal(f.scene.debug.hands[0].palmUp, true);
  assert.equal(f.scene.debug.hands[0].contact, false);
  assert.equal(f.scene.debug.hands[0].reason, 'Move palm sideways under the dancer');
  f.step({ position: v(0, 1) });
  assert.equal(f.scene.debug.hands[0].reason, 'Palm is above the catch height');
  f.step({ open: false });
  assert.equal(f.scene.debug.hands[0].reason, 'Hand is not open');
  f.step();
  const hand = f.scene.debug.hands[0];
  assert.equal(hand.contact, true); assert.equal(hand.held, true);
  assert.equal(hand.reason, 'Supporting dancer');
});

test('debug distinguishes missing orientation/joints and input suppression without creating support', () => {
  const f = fixture();
  f.scene.update({ dt: .02, root: v(0, 1), palms: [{ id: 'right', tracked: false, up: null,
    open: false, missingJoints: ['wrist'], position: null }] });
  assert.equal(f.scene.debug.hands[0].reason, 'Missing joints: wrist');
  assert.equal(f.scene.debug.hands[0].upKnown, false);
  f.scene.update({ dt: .02, root: v(0, 1), palms: [{ id: 'right', up: null, open: true, position: v() }] });
  assert.equal(f.scene.debug.hands[0].reason, 'Palm orientation unavailable');
  f.step({ input: { kind: 'XR', blocked: 'Floor controls active' } });
  assert.equal(f.scene.mode, 'floor');
  assert.equal(f.scene.debug.hands[0].contact, true);
  assert.equal(f.scene.debug.hands[0].held, false);
  assert.equal(f.scene.debug.hands[0].reason, 'Floor controls active');
});

test('native palm diagnostics retain missing joints instead of silently dropping the hand', () => {
  const input = new XRHandInput();
  const frame = { session: { inputSources: [{ handedness: 'left', hand: new Map() }] }, getJointPose: () => null };
  const palms = input.readPalms(frame, {}, new THREE.Group(), 1000);
  assert.equal(palms.length, 1); assert.equal(palms[0].tracked, false);
  assert.ok(palms[0].missingJoints.includes('wrist'));
});

test('both horizontal motion axes are locked on a stationary palm across travel and clip loops', () => {
  const f = fixture(); f.step();
  for (let i = 0; i < 500; i++) {
    const root = v(Math.sin(i / 9), 1 + .2 * Math.cos(i / 4), Math.cos(i / 15));
    const offset = f.step({ root, looped: i % 100 === 0 });
    near(root.x + offset.x, 0); near(root.z + offset.z, 0);
    near(root.y + offset.y, root.y); // Source vertical articulation survives.
  }
  assert.equal(f.scene.mode, 'supported');
});

test('off-center contact preserves all three offsets indefinitely instead of converging to the palm center', () => {
  const f = fixture(), palm = v(.2, .12, .1); f.step({ position: palm });
  assert.equal(f.scene.mode, 'supported');
  assert.deepEqual(f.scene.supportOffset.toArray(), [-.2, -.12, -.1]);
  for (let i = 0; i < 60; i++) {
    const root = v(Math.sin(i), 1, Math.cos(i));
    f.step({ root, position: palm });
    near(root.x + f.scene.offset.x, 0); near(root.z + f.scene.offset.z, 0); near(f.scene.height, 0);
  }
  for (let i = 1; i <= 100; i++) f.step({ position: palm.clone().add(v(i * .001, i * .001, -i * .001)) });
  for (let i = 0; i < 60; i++) f.step({ position: palm.clone().add(v(.1, .1, -.1)) });
  near(f.scene.anchor.x, .1); near(f.scene.anchor.z, -.1); near(f.scene.height, .1);
  assert.deepEqual(f.scene.supportOffset.toArray(), [-.2, -.12, -.1]);
});

test('carry tolerates tilt, brief finger-classifier flicker, and small downward tracking wobbles', () => {
  const f = fixture(); f.step();
  for (let i = 1; i <= 200; i++) f.step({ position: v(0, i * .005) });
  for (let i = 0; i < 120; i++) {
    f.step({ position: v(0, i % 2 ? 1 : .994), up: i % 3 ? .3 : .5 });
    assert.equal(f.scene.mode, 'supported'); assert.equal(f.scene.tosses, 0);
    assert.equal(f.scene.debug.hands[0].held, true);
  }
  for (let i = 0; i < 10; i++) f.step({ position: v(0, 1), open: false });
  assert.equal(f.scene.mode, 'supported');
  const before = f.scene.offset.clone(); f.step({ position: v(.1, 1.1) });
  assert.ok(f.scene.offset.distanceTo(before) < 1e-6); assert.equal(f.scene.tosses, 0);
});

test('tracking recovery keeps the waiting dancer in place, then follows hand deltas with the rebased offset', () => {
  const f = fixture(); f.step();
  for (let i = 1; i <= 100; i++) f.step({ position: v(0, i * .005) });
  const held = f.scene.offset.clone();
  for (let i = 0; i < 15; i++) f.step({ present: false });
  assert.equal(f.scene.mode, 'supported');
  f.step({ position: v(.2, .8, .1) });
  assert.ok(f.scene.offset.distanceTo(held) < 1e-6);
  f.step({ position: v(.2, .805, .1) }); near(f.scene.height, held.y + .005);
  assert.equal(f.scene.tosses, 0);
  for (let i = 0; i < 30; i++) f.step({ position: v(.2, .805, .1), up: -1 });
  assert.equal(f.scene.mode, 'flight');
});

test('floor loops stay within the recorded travel; flight loops preserve continuity', () => {
  const f = fixture();
  for (let i = 0; i < 20; i++) {
    f.step({ root: v(1, 1, 2), present: false });
    f.step({ root: v(0, 1, 0), present: false, looped: true });
    near(f.scene.offset.x, 0); near(f.scene.offset.z, 0);
  }
  f.scene.mode = 'flight'; f.scene.height = 2;
  f.step({ root: v(1, 1, 2), present: false });
  f.step({ root: v(0, 1, 0), present: false, looped: true });
  near(f.scene.offset.x, 1); near(f.scene.offset.z, 2);
});

test('fast lifts remain in contact until braking, then launch with amplified recent momentum at multiple sample rates', () => {
  for (const dt of [1 / 30, 1 / 60, 1 / 90]) {
    const f = fixture(); f.step({ dt });
    for (let i = 0; i < 10; i++) f.step({ dt });
    let y = 0;
    for (let i = 0; i < Math.ceil(.35 / dt); i++) {
      y += 2.6 * dt; f.step({ position: v(.05, y), dt });
      assert.equal(f.scene.mode, 'supported'); near(f.scene.height, y);
      assert.equal(f.scene.tosses, 0);
    }
    assert.equal(f.scene.debug.tossArmed, true);
    const releaseHeight = f.scene.height, releaseOffset = f.scene.offset.clone();
    f.step({ position: v(.05, y), dt });
    assert.equal(f.scene.mode, 'flight'); assert.equal(f.scene.tosses, 1);
    assert.ok(f.scene.velocity > 2.8 && f.scene.velocity < 3.1);
    assert.equal(f.scene.debug.releaseReason, 'Lift braked · toss');
    f.step({ root: v(.3, 1, .2), present: false, dt });
    near(f.scene.offset.x, releaseOffset.x); near(f.scene.offset.z, releaseOffset.z);
    let apex = f.scene.height;
    for (let i = 0; i < 400; i++) {
      f.step({ present: false, dt }); apex = Math.max(apex, f.scene.height);
    }
    assert.ok(apex > releaseHeight + 1.5 && apex < releaseHeight + 1.8, `Launch apex ${apex} from ${releaseHeight}`);
  }
});

test('gentle lifts and ordinary stops do not arm a toss', () => {
  const f = fixture(); f.step();
  for (let i = 1; i <= 100; i++) f.step({ position: v(0, i * .005) });
  for (let i = 0; i < 20; i++) f.step({ position: v(0, .5) });
  assert.equal(f.scene.mode, 'supported'); assert.equal(f.scene.tosses, 0);
  near(f.scene.height, .5);
});

test('angled tosses retain half horizontal momentum through braking without weakening upward momentum', () => {
  for (const dt of [1 / 30, 1 / 60, 1 / 90]) for (const [x, z] of [[1.3, -.8], [-1.3, .8]]) {
    const f = fixture(); f.step({ dt });
    for (let i = 0; i < 10; i++) f.step({ dt });
    const position = v();
    for (let i = 0; i < Math.ceil(.35 / dt); i++) {
      position.addScaledVector(v(x, 2.6, z), dt); f.step({ position: position.clone(), dt });
    }
    f.step({ position: position.clone(), dt });
    assert.equal(f.scene.tosses, 1);
    near(f.scene.horizontalVelocity.x, x * PALM_DEFAULTS.tossGain * .5, .003);
    near(f.scene.horizontalVelocity.z, z * PALM_DEFAULTS.tossGain * .5, .003);
    assert.ok(f.scene.velocity > 2.8);
    const offset = f.scene.offset.clone(), velocity = f.scene.horizontalVelocity.clone(), height = f.scene.height;
    const frames = Math.round(.3 / dt);
    for (let i = 0; i < frames; i++) f.step({ dt, present: false });
    near(f.scene.offset.x - offset.x, velocity.x * frames * dt);
    near(f.scene.offset.z - offset.z, velocity.z * frames * dt);
    assert.ok(f.scene.height > height);
    for (let i = 0; i < 1500 && f.scene.mode !== 'floor'; i++) f.step({ dt, present: false });
    assert.equal(f.scene.mode, 'floor'); assert.equal(f.scene.horizontalVelocity.length(), 0);
    f.scene.reset(); assert.equal(f.scene.horizontalVelocity.length(), 0);
  }
});

test('the launch-speed cap bounds the combined three-dimensional velocity', () => {
  const f = fixture(); f.step(); for (let i = 0; i < 10; i++) f.step();
  const position = v();
  for (let i = 0; i < 20; i++) { position.add(v(.1, .06, -.08)); f.step({ position: position.clone() }); }
  f.step({ position: position.clone() });
  assert.equal(f.scene.tosses, 1);
  const speed = Math.hypot(f.scene.velocity, f.scene.horizontalVelocity.length());
  assert.ok(speed <= PALM_DEFAULTS.maxLaunch);
  // Horizontal damping follows the cap, leaving the capped upward speed intact.
  const unscaledSpeed = Math.hypot(f.scene.velocity, f.scene.horizontalVelocity.length() * 2);
  assert.ok(unscaledSpeed <= PALM_DEFAULTS.maxLaunch && unscaledSpeed > PALM_DEFAULTS.maxLaunch - .1);
});

test('native depth motion survives stage projection without inventing motion from a moving camera', () => {
  const eye = v(0, 1.6, 5), forward = v(0, 0, -1), stage = v();
  const motion = projectPalmMotion(v(0, 1.6, 4.5), v(0, 1.6, 4.6), eye, forward, stage);
  near(motion.x, 0); near(motion.y, 0); near(motion.z, -1);
  near(projectPalmMotion(v(0, 1.3, 4.5), v(0, 1.3, 4.5), v(.3, 1.6, 5), forward, stage).length(), 0);
  assert.equal(projectPalmMotion(v(0, 1, 6), v(0, 1, 6), eye, forward, stage), null);
});

test('a braking sample at a slower input cadence preserves the armed lift until release', () => {
  const f = fixture(); f.step();
  for (let i = 0; i < 10; i++) f.step();
  let y = 0;
  for (let i = 0; i < 20; i++) { y += .052; f.step({ position: v(0, y) }); }
  assert.equal(f.scene.debug.tossArmed, true);
  f.step({ position: v(0, y), dt: .09 });
  assert.equal(f.scene.mode, 'flight'); assert.equal(f.scene.tosses, 1);
});

test('an isolated upward tracking correction is too short to arm a throw', () => {
  const f = fixture(); f.step();
  for (let i = 0; i < 20; i++) f.step();
  f.step({ position: v(0, .1), dt: 1 / 60 });
  for (let i = 0; i < 20; i++) f.step({ position: v(0, .1), dt: 1 / 60 });
  assert.equal(f.scene.mode, 'supported'); assert.equal(f.scene.tosses, 0);
});

test('floor-control hover blocks new catches while preserving an existing carry', () => {
  const input = { blocked: 'Floor controls active', blockCatchOnly: true }, f = fixture();
  f.step({ input }); assert.equal(f.scene.mode, 'floor');
  f.step(); assert.equal(f.scene.mode, 'supported');
  for (let i = 1; i <= 50; i++) f.step({ input, position: v(0, i * .005) });
  assert.equal(f.scene.mode, 'supported'); near(f.scene.height, .25);
  assert.equal(f.scene.debug.hands[0].held, true);
});

test('a rapid downward withdrawal releases without dragging down or boosting the dancer and cannot immediately recatch', () => {
  for (const dt of [1 / 30, 1 / 60, 1 / 90]) {
    const f = fixture({ catchTolerance: .5 }); f.step({ dt });
    for (let i = 1; i <= 120; i++) f.step({ position: v(0, i / 120), dt });
    for (let i = 0; i < 30; i++) f.step({ position: v(0, 1), dt });
    const height = f.scene.height;
    let y = 1 - 2 * dt; f.step({ position: v(0, y), dt });
    assert.equal(f.scene.mode, 'flight'); assert.equal(f.scene.tosses, 0);
    assert.equal(f.scene.debug.releaseReason, 'Palm dropped away');
    assert.ok(f.scene.height > height - .01); assert.ok(f.scene.height > y);
    assert.ok(f.scene.velocity < 0 && f.scene.velocity > -.1);
    for (let i = 0; i < Math.ceil(.55 / dt); i++) {
      y -= 1 * dt; f.step({ position: v(0, y), dt });
      assert.equal(f.scene.mode, 'flight');
      assert.ok(f.scene.velocity >= -PALM_DEFAULTS.fallSpeed);
    }
  }
});

test('a gradual downward pull releases once it outruns natural descent, without requiring a sharp jerk', () => {
  const f = fixture(); f.step();
  for (let i = 1; i <= 200; i++) f.step({ position: v(0, i * .005) });
  for (let i = 0; i < 30; i++) f.step({ position: v(0, 1) });
  let y = 1, speed = 0;
  for (let i = 0; i < 80 && f.scene.mode === 'supported'; i++) {
    speed += .02; y -= speed * .02; f.step({ position: v(0, y) });
  }
  assert.equal(f.scene.mode, 'flight'); assert.equal(f.scene.tosses, 0);
  assert.equal(f.scene.debug.releaseReason, 'Palm dropped away');
  assert.ok(f.scene.velocity >= -PALM_DEFAULTS.fallSpeed);
});

test('tracking loss holds briefly, then descends gracefully; reacquisition does not create a toss', () => {
  const f = fixture(); f.step();
  for (let i = 0; i < 40; i++) f.step({ position: v(0, i * .005) });
  for (let i = 0; i < 4; i++) f.step({ present: false });
  assert.equal(f.scene.mode, 'supported');
  f.step({ position: v(0, .5) }); assert.equal(f.scene.mode, 'supported');
  assert.equal(f.scene.tosses, 0);
  for (let i = 0; i < 30; i++) f.step({ present: false });
  assert.equal(f.scene.mode, 'flight'); assert.ok(f.scene.velocity <= 0);
});

test('upward flight has an apex, respects terminal descent, and lands with a soft approach', () => {
  for (const dt of [1 / 30, 1 / 60, 1 / 90]) {
    const f = fixture({ airDrag: 0 }); f.scene.mode = 'flight'; f.scene.height = 1; f.scene.velocity = 2;
    let max = 1, lastVelocity = 0;
    for (let i = 0; i < 3000 && f.scene.mode !== 'floor'; i++) {
      f.step({ present: false, dt }); max = Math.max(max, f.scene.height);
      assert.ok(f.scene.height >= 0); assert.ok(f.scene.velocity >= -PALM_DEFAULTS.fallSpeed);
      if (f.scene.height > 0) lastVelocity = f.scene.velocity;
    }
    near(max, 1 + 2 ** 2 / (2 * PALM_DEFAULTS.gravity), .03); assert.equal(f.scene.mode, 'floor');
    assert.ok(Math.abs(lastVelocity) < .04); near(f.scene.height, 0);
  }
});

test('a descending dancer can be caught by either palm without snapping to it', () => {
  const f = fixture(); f.scene.mode = 'flight'; f.scene.height = .9; f.scene.velocity = -.3;
  f.step({ position: v(0, .8) }); assert.equal(f.scene.mode, 'supported');
  assert.ok(f.scene.height > .88);
  const caughtHeight = f.scene.height;
  for (let i = 0; i < 30; i++) f.step({ position: v(0, .8) });
  near(f.scene.height, caughtHeight);
  f.scene.support = 'left';
  f.scene.update({ dt: .02, root: v(0, 1), palms: [{ id: 'left', position: v(0, .9), time: 1040, open: true, up: 1 }] });
  assert.equal(f.scene.mode, 'supported'); assert.equal(f.scene.support, 'left');
});

test('same-view reprojection prevents camera motion from producing a false launch', () => {
  const f = fixture(); f.step();
  for (let i = 0; i < 10; i++) f.step();
  f.scene.update({ dt: .02, root: v(0, 1), palms: [{ id: 'right', position: v(0, 2), previousPosition: v(0, 2), time: 1240, up: 1, open: true }] });
  assert.equal(f.scene.mode, 'supported'); assert.equal(f.scene.tosses, 0);
});

test('perspective palm projection aligns at stage depth and rejects hands behind the viewer', () => {
  const eye = v(0, 1.6, 2.3), stage = v(), forward = v(0, -.3, -1).normalize();
  const point = v(.02, 1.3, 1.8), projected = projectPalm(point, eye, forward, stage);
  near(projected.z, 0); near(projected.x, .092); near(projected.y, .22);
  assert.equal(projectPalm(v(0, 1, 3), eye, forward, stage), null);
});

test('native palm normals distinguish palm-up from palm-down for both hands', () => {
  for (const handedness of ['left', 'right']) {
    const sign = handedness === 'left' ? -1 : 1;
    // Corrected palm side, verified against the user's device observation.
    const wrist = v(), middle = v(0, 0, -.1), index = v(.04 * sign, 0, -.1), pinky = v(-.04 * sign, 0, -.1);
    near(palmNormal(wrist, middle, index, pinky, handedness).y, 1);
    near(palmNormal(wrist, middle, pinky, index, handedness).y, -1);
    const input = new XRHandInput(), dolly = new THREE.Group();
    const joints = new Map(Object.entries({ wrist, 'middle-finger-phalanx-proximal': middle,
      'index-finger-phalanx-proximal': index, 'pinky-finger-phalanx-proximal': pinky, 'middle-finger-tip': v(0, 0, -.2) }));
    const frame = { session: { inputSources: [{ handedness, hand: joints }] },
      getJointPose: position => ({ transform: { position } }) };
    const palm = input.readPalms(frame, {}, dolly, 1000)[0];
    assert.equal(palm.open, true); near(palm.up, 1); assert.equal(palm.id, handedness);
  }
});

test('webcam palm orientation accounts for unmirrored input and opposite hand labels', () => {
  for (const category of ['Left', 'Right']) {
    const world = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
    const sign = category === 'Left' ? 1 : -1;
    world[9] = { x: 0, y: 0, z: .1 };
    world[5] = { x: .04 * sign, y: 0, z: .1 };
    world[17] = { x: -.04 * sign, y: 0, z: .1 };
    near(webcamPalmUp(world, category), 1);
    [world[5], world[17]] = [world[17], world[5]];
    near(webcamPalmUp(world, category), -1);
  }
});

test('scene offsets do not accumulate on a paused mixer and never change recorded rotations', () => {
  const model = new THREE.Group(), parent = new THREE.Group(), hips = new THREE.Bone();
  hips.name = 'Hips'; model.scale.setScalar(2); model.add(parent); parent.add(hips);
  const clip = new THREE.AnimationClip('test', 1, [new THREE.VectorKeyframeTrack('Hips.position', [0, 1], [0, 1, 0, 1, 1, 2]),
    new THREE.QuaternionKeyframeTrack('Hips.quaternion', [0, 1], [0, 0, 0, 1, 0, 1, 0, 0])]);
  const dance = new MocapDance(model, { bones: [hips] }, { source: {}, clip: THREE.AnimationClip.toJSON(clip) });
  dance.update(.4); const raw = hips.getWorldPosition(v()), rotation = hips.quaternion.clone();
  for (let i = 0; i < 100; i++) {
    dance.update(.4); dance.applyWorldOffset(v(1, 2, 3));
    assert.ok(hips.getWorldPosition(v()).distanceTo(raw.clone().add(v(1, 2, 3))) < 1e-6);
    assert.ok(hips.quaternion.angleTo(rotation) < 1e-6);
  }
  dance.update(.4); assert.ok(hips.getWorldPosition(v()).distanceTo(raw) < 1e-6);
});


test('wind flexibility leaves throw momentum, apex and descent unchanged at every frame rate', () => {
  const g = PALM_DEFAULTS.gravity;
  assert.equal(PALM_DEFAULTS.airDrag, 0);
  for (const dt of [1 / 30, 1 / 60, 1 / 90]) for (const launch of [2, 3.5]) for (const windBend of [0, 2, 5]) {
    const f = fixture({ windBend }); f.scene.mode = 'flight'; f.scene.height = 1; f.scene.velocity = launch;
    const expectedPeak = 1 + launch * launch / (2 * g);
    let peak = 1, previous = launch, apexes = 0, elapsed = 0;
    for (let i = 0; i < 3000 && f.scene.mode !== 'floor'; i++) {
      f.step({ dt, present: false }); elapsed += dt; peak = Math.max(peak, f.scene.height);
      if (elapsed < launch / g) near(f.scene.velocity, launch - g * elapsed);
      if (previous > 0 && f.scene.velocity <= 0) apexes++;
      if (previous <= 0) assert.ok(f.scene.velocity <= 0);
      assert.ok(f.scene.velocity >= -PALM_DEFAULTS.fallSpeed);
      previous = f.scene.velocity;
    }
    near(peak, expectedPeak, .025); assert.equal(apexes, 1); assert.equal(f.scene.height, 0);
  }
});
