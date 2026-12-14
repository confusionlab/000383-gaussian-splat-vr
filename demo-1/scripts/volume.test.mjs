import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { sampleVolume, encodeVolume, decodeVolume } from '../src/volume.js';

test('volume dots occupy enclosed interiors, exclude the gap between bodies, and keep skeletal weights', () => {
  const boxes = [-1, 1].map((x, bone) => {
    const geometry = new THREE.BoxGeometry(1, 2, 1).translate(x, 0, 0);
    const count = geometry.attributes.position.count;
    const indices = new Uint16Array(count * 4), weights = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) { indices[i * 4] = bone; weights[i * 4] = 1; }
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(indices, 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
    return geometry;
  });
  const { samples, stats } = sampleVolume(mergeGeometries(boxes), 3000, 32, 32);
  let deeplyInside = 0, left = 0;
  for (let i = 0; i < 3000; i++) {
    const [x, y, z] = samples.position.subarray(i * 3, i * 3 + 3);
    assert(Math.abs(x) > 0.5 && Math.abs(x) < 1.5);
    assert(Math.abs(y) < 1 && Math.abs(z) < 0.5);
    if (Math.min(0.5 - Math.abs(x - Math.sign(x)), 1 - Math.abs(y), 0.5 - Math.abs(z)) > 0.1) deeplyInside++;
    if (x < 0) left++;
    assert.equal(samples.skinIndex[i * 4], x < 0 ? 0 : 1);
    assert.equal(samples.skinWeight.subarray(i * 4, i * 4 + 4).reduce((a, b) => a + b, 0), 1);
  }
  assert(deeplyInside > 1000, 'Samples must fill the interior rather than hug its surface');
  assert(left > 1200 && left < 1800, 'Both equal volumes should receive comparable densities');
  assert(Math.abs(stats.estimatedVolume - 4) < 0.0001);
  const decoded = decodeVolume(encodeVolume(samples));
  for (const [name, array] of Object.entries(samples)) assert.deepEqual(decoded[name].array, array);
  assert.throws(() => decodeVolume(new ArrayBuffer(8)), /Invalid volume data/);
});
