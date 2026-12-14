import * as THREE from 'three';
import { FootSoles } from '../src/foot-contact.js';
export { FootSoles } from '../src/foot-contact.js';

// Detect whole-body airborne intervals from the recorded SMPL feet, rather
// than treating retargeting errors or a raised heel as a jump. Small isolated
// reconstruction-height changes remain planted. Nothing wraps across a loop.
export function airborneClearance(heights, releaseHeight = 0.035, jumpHeight = 0.1) {
  const sorted = heights.toSorted((a, b) => a - b);
  const baseline = sorted[Math.floor(sorted.length / 2)];
  const clearance = heights.map(() => 0);
  for (let start = 0; start < heights.length; start++) {
    if (heights[start] - baseline <= releaseHeight) continue;
    let end = start, peak = heights[start] - baseline;
    while (end + 1 < heights.length && heights[end + 1] - baseline > releaseHeight) peak = Math.max(peak, heights[++end] - baseline);
    if (peak >= jumpHeight) for (let frame = start; frame <= end; frame++) {
      const lift = heights[frame] - baseline - releaseHeight;
      const t = Math.min(1, lift / 0.015);
      clearance[frame] = lift * t * t * (3 - 2 * t);
    }
    start = end;
  }
  return { clearance, baseline, releaseHeight, jumpHeight };
}

export function groundMotion(model, mesh, clip, hips, sourceFootHeights, fps, floor) {
  const flight = airborneClearance(sourceFootHeights);
  const soles = new FootSoles(mesh);
  const mixer = new THREE.AnimationMixer(model);
  mixer.clipAction(clip).play();
  const denseOffsets = [], times = [], positions = [];
  const clearance = 0.002;
  // Bake root height at twice the rotation rate, so toe/heel roll between
  // recorded poses cannot reopen a visible gap at the floor.
  for (let step = 0; step <= (sourceFootHeights.length - 1) * 2; step++) {
    const time = step / (fps * 2), frame = Math.floor(step / 2);
    const air = THREE.MathUtils.lerp(flight.clearance[frame], flight.clearance[Math.min(frame + 1, flight.clearance.length - 1)], step % 2 / 2);
    mixer.setTime(time);
    model.updateMatrixWorld(true);
    denseOffsets.push(floor + clearance + air - soles.minimumY());
    times.push(time);
    positions.push(...hips.position.toArray());
  }
  const parentInverse = hips.parent.matrixWorld.clone().invert();
  // Use the inverse's linear part, retaining any model-scale conversion.
  const up = new THREE.Vector3(parentInverse.elements[4], parentInverse.elements[5], parentInverse.elements[6]);
  mixer.stopAllAction();
  mixer.uncacheRoot(model);
  const track = clip.tracks.find(track => track.name === `${hips.name}.position`);
  for (let frame = 0; frame < denseOffsets.length; frame++) for (let axis = 0; axis < 3; axis++) positions[frame * 3 + axis] += up.getComponent(axis) * denseOffsets[frame];
  track.times = new Float32Array(times);
  track.values = new Float32Array(positions);
  const offsets = sourceFootHeights.map((_, frame) => denseOffsets[frame * 2]);
  return { offsets, validation: {
    method: 'Skinned shoe-sole contact alignment; source-foot airborne intervals preserve jumps',
    floor, soleClearance: clearance, shoeVertices: soles.vertices.length, rootHeightFps: fps * 2,
    sourceContactBaseline: flight.baseline, releaseHeight: flight.releaseHeight, jumpHeight: flight.jumpHeight,
    airborneClearance: flight.clearance.map(value => Number(value.toFixed(7))),
    contactFrames: flight.clearance.filter(value => !value).length,
    airborneFrames: flight.clearance.filter(value => value > 0).length,
    maxAirborneClearance: Math.max(...flight.clearance),
    verticalCorrectionRange: [Math.min(...denseOffsets), Math.max(...denseOffsets)],
  } };
}
