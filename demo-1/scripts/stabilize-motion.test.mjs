import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as THREE from 'three';
import { stabilizeMotion } from './stabilize-motion.mjs';

const fixture = angles => ({ poses: angles.map(y => [[0, y, 0]]), translations: angles.map((_, i) => [i * 0.01, 0, 0]) });
const rotation = axisAngle => {
  const axis = new THREE.Vector3(...axisAngle), radians = axis.length();
  return new THREE.Quaternion().setFromAxisAngle(radians ? axis.divideScalar(radians) : axis.set(1, 0, 0), radians);
};

test('centered cleanup removes alternating noise without delaying a traveling turn', () => {
  const clean = Array.from({ length: 120 }, (_, i) => i * 0.04);
  const input = fixture(clean.map((x, i) => x + (i % 2 ? 0.06 : -0.06)));
  const output = stabilizeMotion(input);
  for (let i = 12; i < 108; i++) {
    assert.ok(rotation(output.poses[i][0]).angleTo(rotation([0, clean[i], 0])) < 0.001);
    assert.ok(Math.abs(output.translations[i][0] - input.translations[i][0]) < 1e-8);
  }
  assert.equal(output.poses.length, input.poses.length);
  assert.equal(output.validation.playbackDelaySeconds, 0);
  assert.ok(output.validation.angularAccelerationEnergyReduction > 0.99);
});

test('repairs a short near-180-degree reconstruction flip and preserves the raw input', () => {
  const input = fixture(Array.from({ length: 80 }, (_, i) => i >= 38 && i <= 40 ? Math.PI - 0.01 : 0));
  const snapshot = JSON.stringify(input);
  const output = stabilizeMotion(input);
  assert.ok(output.validation.repairedRotationSamples >= 3);
  for (const pose of output.poses) assert.ok(rotation(pose[0]).angleTo(new THREE.Quaternion()) < 1e-5);
  assert.equal(JSON.stringify(input), snapshot);
});

test('rotation wrapping remains smooth, and the ends of a take are never blended together', () => {
  const angles = Array.from({ length: 120 }, (_, i) => ((2.8 + i * 0.02 + Math.PI) % (2 * Math.PI)) - Math.PI);
  const input = fixture(angles);
  const output = stabilizeMotion(input);
  for (let i = 12; i < 108; i++) assert.ok(rotation(output.poses[i][0]).angleTo(rotation(input.poses[i][0])) < 0.001);
  assert.ok(output.translations[0][0] < 0.03);
  assert.ok(output.translations.at(-1)[0] > 1.16);
  for (const pose of output.poses) assert.ok(pose[0].every(Number.isFinite));
});

test('all five delivered clips suppress reconstruction jitter and replay with the original timing', async () => {
  const root = new URL('../', import.meta.url);
  const catalog = JSON.parse(await fs.readFile(new URL('public/animations/catalog.json', root)));
  for (const entry of catalog.clips) {
    const capture = JSON.parse(await fs.readFile(new URL(`public/${entry.path}`, root)));
    const stats = capture.source.validation.stabilization;
    assert.ok(stats.angularAccelerationEnergyReduction > 0.95, entry.id);
    assert.ok(stats.maxRotationStepDegreesAfter < 30, entry.id);
    assert.equal(capture.clip.duration, entry.duration);
    assert.equal(capture.source.frames, Math.round(entry.duration * 60));
    assert.ok(capture.source.validation.maxReplayErrorMeters < 0.00001);
    for (const track of capture.clip.tracks.filter(t => t.type === 'quaternion')) {
      const previous = new THREE.Quaternion(), current = new THREE.Quaternion();
      for (let frame = 1; frame < track.times.length; frame++) {
        previous.fromArray(track.values, (frame - 1) * 4);
        current.fromArray(track.values, frame * 4);
        assert.ok(Math.abs(current.length() - 1) < 1e-6);
        assert.ok(previous.angleTo(current) < 30 * Math.PI / 180, `${entry.id}: ${track.name} frame ${frame}`);
      }
    }
  }
});
