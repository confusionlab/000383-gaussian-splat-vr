import test from 'node:test';
import assert from 'node:assert/strict';
import { TrailWindow, rowRanges } from '../src/trail-workload.js';

test('live windows wrap, expire and retain older particles across lifespan/rate changes', () => {
  const pool = new TrailWindow(100);
  assert.equal(pool.add(70, 4), 0);
  pool.expire(1);
  pool.add(20, 1.5);
  pool.expire(2);
  assert.equal(pool.count, 90); // The long-lived batch still needs its slots.
  pool.expire(4);
  assert.equal(pool.count, 0);
  pool.add(30, 8);
  assert.deepEqual(pool.ranges(), [[90, 10], [0, 20]]);
  assert.deepEqual(rowRanges(pool.ranges(), 10), [[0, 2], [9, 10]]);
  pool.add(80, 9); // Overwrite the oldest slots, never exceed capacity.
  assert.equal(pool.count, 100);
  pool.expire(8);
  assert.equal(pool.count, 80);
  pool.expire(9);
  assert.equal(pool.count, 0);
  assert.deepEqual(pool.ranges(), []);
  pool.reset();
  assert.equal(pool.head, 0);
});

test('conservative windows never omit an unexpired allocation during repeated wraps', () => {
  const pool = new TrailWindow(400000), expiry = new Float64Array(400000);
  for (let frame = 0; frame < 1500; frame++) {
    const time = frame / 60, lifespan = frame % 300 < 150 ? 4 : 0.1;
    const count = frame % 200 < 100 ? 1666 : 333;
    pool.expire(time);
    const head = pool.add(count, time + lifespan);
    for (let j = 0; j < count; j++) expiry[(head + j) % expiry.length] = time + lifespan;
    if (frame % 29) continue;
    const ranges = pool.ranges(), rows = rowRanges(ranges, 633);
    for (let slot = 0; slot < expiry.length; slot++) if (expiry[slot] > time) {
      assert(ranges.some(([start, length]) => slot >= start && slot < start + length));
      assert(rows.some(([start, end]) => Math.floor(slot / 633) >= start && Math.floor(slot / 633) < end));
    }
  }
  assert.deepEqual(rowRanges([[100, 400], [510, 30]], 633), [[0, 1]]);
});
