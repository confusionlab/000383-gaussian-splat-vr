import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_OPACITY_CURVE, normalizeOpacityCurve, opacitySampler, opacityCurveTexture, sampleOpacityTexture } from '../src/opacity-curve.js';

test('smooth opacity interpolation passes through arbitrary points without spikes and supports rebrightening', () => {
  const points = [[0, 0], [0.15, 1], [0.4, 0.1], [0.7, 0.8], [1, 0]];
  const sample = opacitySampler(points);
  for (const [x, y] of points) assert(Math.abs(sample(x) - y) < 1e-10);
  for (let i = 0; i <= 1000; i++) assert(sample(i / 1000) >= 0 && sample(i / 1000) <= 1);
  assert(sample(0.6) > sample(0.4));
  const texture = opacityCurveTexture(points);
  for (let i = 0; i <= 1000; i++) assert(Math.abs(sampleOpacityTexture(texture, i / 1000) - sample(i / 1000)) < 0.003);
});

test('single/empty curves, endpoints, malformed data and duplicate ages are safe and deterministic', () => {
  assert.deepEqual(normalizeOpacityCurve([[0.6, 2], [-1, -1], [0.6, 0.4]]), [[0, 0], [0.6, 0.4]]);
  assert.deepEqual(normalizeOpacityCurve([[NaN, 0]]), DEFAULT_OPACITY_CURVE);
  assert.deepEqual(normalizeOpacityCurve('bad data'), DEFAULT_OPACITY_CURVE);
  assert.equal(opacitySampler([])(0.5), 1);
  assert.equal(opacitySampler([[0.3, 0.4]])(0.9), 0.4);
  assert.equal(opacitySampler([[0.3, 0.4], [0.8, 0.2]])(0), 0.4);
  assert.equal(opacitySampler([[0.3, 0.4], [0.8, 0.2]])(1), 0.2);
  const sample = opacitySampler([0, 0.25, 0.5, 0.75, 1].map(age => [age, Math.pow(1 - age, 1.5)]));
  for (let i = 0; i <= 100; i++) assert(Math.abs(sample(i / 100) - Math.pow(1 - i / 100, 1.5)) < 0.01);
});
