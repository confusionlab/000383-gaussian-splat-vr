import * as THREE from 'three';

const angle = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a.dot(b))));
const median = values => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];

// Offline, centered filters: the recording's timestamps stay unchanged and
// seeking gives exactly the same pose as continuous playback. Never wrap the
// window across the ends of a take: these performances are not seamless loops.
function windowAt(values, index, radius) {
  return values.slice(Math.max(0, index - radius), Math.min(values.length, index + radius + 1));
}

function rotationStats(rotations) {
  const velocities = rotations.slice(1).map((q, i) => {
    const delta = rotations[i].clone().invert().multiply(q);
    if (delta.w < 0) delta.set(-delta.x, -delta.y, -delta.z, -delta.w);
    const halfAngle = Math.acos(THREE.MathUtils.clamp(delta.w, -1, 1));
    const scale = halfAngle < 1e-8 ? 2 : 2 * halfAngle / Math.sin(halfAngle);
    return new THREE.Vector3(delta.x, delta.y, delta.z).multiplyScalar(scale);
  });
  return {
    maxStepDegrees: Math.max(0, ...velocities.map(v => v.length() * 180 / Math.PI)),
    angularAccelerationEnergy: velocities.slice(1).reduce((sum, v, i) => sum + v.distanceToSquared(velocities[i]), 0),
  };
}

export function stabilizeMotion({ poses, translations }, { fps = 60, sigmaSeconds = 0.035 } = {}) {
  const sigma = sigmaSeconds * fps;
  const radius = Math.ceil(3 * sigma);
  const axis = new THREE.Vector3();
  let repairedRotationSamples = 0;
  let beforeEnergy = 0, afterEnergy = 0, beforeMax = 0, afterMax = 0;
  const filteredPoses = poses.map(() => []);
  for (let joint = 0; joint < poses[0].length; joint++) {
    const rotations = poses.map(pose => {
      axis.fromArray(pose[joint]);
      const radians = axis.length();
      return new THREE.Quaternion().setFromAxisAngle(radians ? axis.divideScalar(radians) : axis.set(1, 0, 0), radians);
    });
    // A rotation medoid is insensitive to quaternion signs and angle wrapping.
    // Replace only samples far outside their local neighborhood, retaining
    // ordinary fast movement instead of applying a per-frame speed limit.
    const repaired = rotations.map((q, index) => {
      const neighbors = windowAt(rotations, index, 3);
      const costs = neighbors.map(candidate => neighbors.reduce((sum, other) => sum + angle(candidate, other), 0));
      const center = neighbors[costs.indexOf(Math.min(...costs))];
      const spread = median(neighbors.map(other => angle(center, other)));
      if (angle(q, center) > Math.max(20 * Math.PI / 180, 3 * spread)) {
        repairedRotationSamples++;
        return center;
      }
      return q;
    });
    // Reconstruction can also flip to an incorrect orientation for several
    // frames. Bridge the short region around impossible angular discontinuities
    // using its surrounding recorded orientations, before removing fine noise.
    const suspect = new Set();
    for (let i = 1; i < repaired.length; i++) {
      if (angle(repaired[i - 1], repaired[i]) <= (2100 / fps) * Math.PI / 180) continue;
      for (let frame = Math.max(1, i - 2); frame <= Math.min(repaired.length - 2, i + 2); frame++) suspect.add(frame);
    }
    for (let start = 1; start < repaired.length - 1; start++) {
      if (!suspect.has(start)) continue;
      let end = start;
      while (suspect.has(end + 1)) end++;
      const before = repaired[start - 1], after = repaired[end + 1];
      for (let frame = start; frame <= end; frame++) {
        repaired[frame] = before.clone().slerp(after, (frame - start + 1) / (end - start + 2));
        repairedRotationSamples++;
      }
      start = end;
    }
    // Unwrap once along time, rather than choosing a new hemisphere at each
    // window center (which can itself introduce a jump near a 180-degree error).
    const continuous = repaired.map(q => q.clone());
    for (let i = 1; i < continuous.length; i++) {
      const q = continuous[i];
      if (continuous[i - 1].dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
    }
    const filtered = continuous.map((q, index) => {
      const sum = new THREE.Vector4(0, 0, 0, 0);
      for (let i = Math.max(0, index - radius); i <= Math.min(continuous.length - 1, index + radius); i++) {
        // Hemisphere alignment is essential: q and -q are the same rotation,
        // but would cancel if averaged as ordinary four-component vectors.
        const weight = Math.exp(-0.5 * ((i - index) / sigma) ** 2);
        sum.addScaledVector(new THREE.Vector4(...continuous[i].toArray()), weight);
      }
      return new THREE.Quaternion(...sum.toArray()).normalize();
    });
    const before = rotationStats(rotations), after = rotationStats(filtered);
    beforeEnergy += before.angularAccelerationEnergy;
    afterEnergy += after.angularAccelerationEnergy;
    beforeMax = Math.max(beforeMax, before.maxStepDegrees);
    afterMax = Math.max(afterMax, after.maxStepDegrees);
    filtered.forEach((q, frame) => {
      if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      const halfAngle = Math.acos(THREE.MathUtils.clamp(q.w, -1, 1));
      const scale = halfAngle < 1e-8 ? 2 : 2 * halfAngle / Math.sin(halfAngle);
      filteredPoses[frame][joint] = [q.x * scale, q.y * scale, q.z * scale];
    });
  }
  // Median outlier rejection followed by the same centered low-pass on travel.
  // Values stay in source units; translation scaling is still done by retargeting.
  const repairedTranslations = translations.map((point, frame) => point.map((value, component) => {
    const neighbors = windowAt(translations, frame, 3).map(p => p[component]);
    const center = median(neighbors);
    const spread = median(neighbors.map(x => Math.abs(x - center)));
    return Math.abs(value - center) > Math.max(1e-8, 4 * spread) ? center : value;
  }));
  const filteredTranslations = repairedTranslations.map((_, frame) => {
    const sum = [0, 0, 0];
    let total = 0;
    for (let i = Math.max(0, frame - radius); i <= Math.min(translations.length - 1, frame + radius); i++) {
      const weight = Math.exp(-0.5 * ((i - frame) / sigma) ** 2);
      total += weight;
      sum.forEach((_, component) => { sum[component] += repairedTranslations[i][component] * weight; });
    }
    return sum.map(value => value / total);
  });
  return { poses: filteredPoses, translations: filteredTranslations, validation: {
    method: 'Quaternion medoid and discontinuity repair + centered hemisphere-aligned Gaussian low-pass',
    sigmaSeconds, radiusFrames: radius, playbackDelaySeconds: 0, repairedRotationSamples,
    maxRotationStepDegreesBefore: beforeMax, maxRotationStepDegreesAfter: afterMax,
    angularAccelerationEnergyReduction: beforeEnergy ? 1 - afterEnergy / beforeEnergy : 0,
  } };
}
