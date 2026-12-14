import * as THREE from 'three';

export const HAND_DEFAULTS = Object.freeze({ style: 'mesh', meshOpacity: 10, density: 2200, opacity: 100, dotSize: 1.1,
  scatter: .8,
  trailRate: 0, trailLifetime: 2.4, trailMomentum: .08, trailSize: 1, trailOpacity: 100, trailDrag: 2.4 });
export const HAND_LIMITS = Object.freeze({ meshOpacity: [0, 100], density: [0, 8000], opacity: [0, 100], dotSize: [.3, 4], scatter: [0, 8],
  trailRate: [0, 6000],
  trailLifetime: [.1, 5], trailMomentum: [0, 1], trailSize: [.3, 3], trailOpacity: [0, 100], trailDrag: [0, 8] });
export const MAX_HAND_POINTS = 8000, MAX_HAND_TRAILS = 24000;

export function normalizeHandParameters(input = {}) {
  const parameters = { ...HAND_DEFAULTS, style: input.style === 'particles' ? 'particles' : 'mesh' };
  for (const [key, [min, max]] of Object.entries(HAND_LIMITS)) if (Number.isFinite(input[key]))
    parameters[key] = THREE.MathUtils.clamp(input[key], min, max);
  parameters.density = Math.round(parameters.density);
  return parameters;
}

function randomGenerator(seed) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}

// Stratified random triangle-area sampling with interpolated skeletal weights.
// The same stable samples follow the articulated skin instead of flickering.
export function sampleHandSurface(mesh, count = MAX_HAND_POINTS) {
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes, index = mesh.geometry.index;
  const faces = (index ? index.count : position.count) / 3, areas = new Float64Array(faces);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let total = 0;
  for (let f = 0; f < faces; f++) {
    a.fromBufferAttribute(position, index ? index.getX(f * 3) : f * 3);
    b.fromBufferAttribute(position, index ? index.getX(f * 3 + 1) : f * 3 + 1);
    c.fromBufferAttribute(position, index ? index.getX(f * 3 + 2) : f * 3 + 2);
    total += b.sub(a).cross(c.sub(a)).length() * .5; areas[f] = total;
  }
  if (!(total > 0)) throw new Error('Hand surface has no triangles');
  const random = randomGenerator(383170), bind = new Float32Array(count * 3);
  const joints = new Uint16Array(count * 4), weights = new Float32Array(count * 4), jitter = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    let lo = 0, hi = faces - 1; const pick = random() * total;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (pick > areas[mid]) lo = mid + 1; else hi = mid; }
    const r = Math.sqrt(random()), s = random(), bary = [1 - r, r * (1 - s), r * s], influences = new Map();
    a.set(0, 0, 0);
    for (let corner = 0; corner < 3; corner++) {
      const vertex = index ? index.getX(lo * 3 + corner) : lo * 3 + corner;
      b.fromBufferAttribute(position, vertex); a.addScaledVector(b, bary[corner]);
      for (let j = 0; j < 4; j++) {
        const bone = skinIndex.getComponent(vertex, j);
        influences.set(bone, (influences.get(bone) || 0) + bary[corner] * skinWeight.getComponent(vertex, j));
      }
    }
    a.applyMatrix4(mesh.bindMatrix).toArray(bind, i * 3);
    const strongest = [...influences].filter(([, weight]) => weight > 0).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = strongest.reduce((sum, [, weight]) => sum + weight, 0);
    strongest.forEach(([bone, weight], j) => { joints[i * 4 + j] = bone; weights[i * 4 + j] = weight / sum; });
    for (let axis = 0; axis < 3; axis++) jitter[i * 3 + axis] = random() * 2 - 1;
  }
  return { bind, joints, weights, jitter, count };
}

function particleMaterial(opacity, size) {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, toneMapped: false,
    // Keep dot coverage consistent when dots/hands overlap.
    stencilWrite: true, stencilRef: 1, stencilWriteMask: 1, stencilFuncMask: 1,
    stencilFunc: THREE.NotEqualStencilFunc, stencilFail: THREE.KeepStencilOp,
    stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.ReplaceStencilOp,
    uniforms: { uOpacity: { value: opacity / 100 }, uSize: { value: size / 1000 }, uHeight: { value: 800 } },
    vertexShader: `
      attribute float aSeed;
      attribute float aLife;
      uniform float uSize;
      uniform float uHeight;
      varying float vLife;
      void main() {
        vLife = aLife;
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = clamp(uSize * (0.8 + aSeed * 0.4) * uHeight * projectionMatrix[1][1] / max(-view.z, 0.04), 1.0, 48.0);
      }`,
    fragmentShader: `
      uniform float uOpacity;
      varying float vLife;
      void main() {
        float r = dot((gl_PointCoord - 0.5) * 2.0, (gl_PointCoord - 0.5) * 2.0);
        if (r > 1.0 || vLife <= 0.0 || uOpacity <= 0.0) discard;
        float alpha = uOpacity * vLife * exp(-r * 3.6) * smoothstep(1.0, 0.65, r);
        gl_FragColor = vec4(vec3(1.0), alpha);
        #include <colorspace_fragment>
      }`,
  });
}

function pointBuffer(capacity, material) {
  const geometry = new THREE.BufferGeometry(), random = randomGenerator(745);
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(Float32Array.from({ length: capacity }, random), 1));
  geometry.setAttribute('aLife', new THREE.BufferAttribute(new Float32Array(capacity).fill(1), 1).setUsage(THREE.DynamicDrawUsage));
  geometry.setDrawRange(0, 0);
  const points = new THREE.Points(geometry, material); points.frustumCulled = false; points.renderOrder = 1001;
  points.onBeforeRender = (renderer, scene, camera) => {
    material.uniforms.uHeight.value = camera.viewport?.w || renderer.getRenderTarget()?.height || renderer.domElement.height;
  };
  return points;
}

// A bounded pool of world-space afterimages. It never births at rest or across
// a tracking gap. Existing particles expire by real time, including long frames.
export class HandTrailPool {
  constructor(capacity = MAX_HAND_TRAILS) {
    this.capacity = capacity; this.positions = new Float32Array(capacity * 3); this.velocities = new Float32Array(capacity * 3);
    this.birth = new Float64Array(capacity); this.life = new Float32Array(capacity);
    this.clear();
  }
  clear() { this.life.fill(0); this.head = 0; this.used = 0; this.alive = 0; this.births = 0; }
  emit(position, velocity, now, lifetime) {
    const i = this.head; this.head = (this.head + 1) % this.capacity; this.used = Math.min(this.capacity, this.used + 1);
    this.positions.set(position, i * 3); this.velocities.set(velocity, i * 3); this.birth[i] = now; this.life[i] = lifetime; this.births++;
  }
  update(now, dt, drag, output, lives) {
    let count = 0;
    const decay = Math.exp(-drag * Math.min(dt, .05));
    for (let i = 0; i < this.used; i++) {
      if (!this.life[i]) continue;
      const age = now - this.birth[i];
      if (age >= this.life[i]) { this.life[i] = 0; continue; }
      for (let axis = 0; axis < 3; axis++) {
        const k = i * 3 + axis; this.velocities[k] *= decay;
        this.positions[k] += this.velocities[k] * Math.min(dt, .05); output[count * 3 + axis] = this.positions[k];
      }
      lives[count] = Math.pow(Math.max(0, 1 - age / this.life[i]), 1.5); count++;
    }
    this.alive = count; return count;
  }
}

export class HandParticleField {
  constructor(parent, parameters) {
    this.parameters = parameters; this.hands = new Map(); this.pool = new HandTrailPool();
    this.root = new THREE.Group(); this.root.name = 'Particle hands'; this.root.matrixAutoUpdate = false;
    parent.add(this.root); this.parent = parent;
    this.material = particleMaterial(parameters.opacity, parameters.dotSize);
    this.trailMaterial = particleMaterial(parameters.trailOpacity, parameters.dotSize * parameters.trailSize);
    this.trails = pointBuffer(MAX_HAND_TRAILS, this.trailMaterial); this.trails.renderOrder = 1002;
    this.trails.name = 'Hand particle trails'; this.root.add(this.trails);
    this.random = randomGenerator(9383); this.time = 0;
  }

  addHand(side, mesh) {
    const points = pointBuffer(MAX_HAND_POINTS, this.material);
    points.name = `${side} hand surface dots`; points.visible = false; this.root.add(points);
    const matrices = mesh.skeleton.bones.map(() => new THREE.Matrix4());
    this.hands.set(side, { points, mesh, matrices,
      samples: sampleHandSurface(mesh), previous: new Float32Array((MAX_HAND_POINTS) * 3),
      velocities: new Float32Array((MAX_HAND_POINTS) * 3), moving: [], ready: false,
      remainder: 0, surfaceCount: 0 });
  }

  invalidate(clearTrails = false) {
    for (const hand of this.hands.values()) { hand.ready = false; hand.remainder = 0; }
    if (clearTrails) { this.pool.clear(); this.trails.geometry.setDrawRange(0, 0); }
  }

  clear() {
    this.invalidate(true); this.root.visible = false;
    for (const hand of this.hands.values()) { hand.points.visible = false; hand.surfaceCount = 0; }
  }

  setParameters(parameters) {
    const changed = Object.keys(parameters).filter(key => this.parameters[key] !== parameters[key]);
    if (changed.some(key => ['style', 'density', 'scatter'].includes(key)))
      this.invalidate(changed.includes('style'));
    this.parameters = parameters;
    this.material.uniforms.uOpacity.value = parameters.opacity / 100;
    this.material.uniforms.uSize.value = parameters.dotSize / 1000;
    this.trailMaterial.uniforms.uOpacity.value = parameters.trailOpacity / 100;
    this.trailMaterial.uniforms.uSize.value = parameters.dotSize * parameters.trailSize / 1000;
  }

  update(trackedSides, now, dt) {
    const p = this.parameters;
    this.root.visible = p.style === 'particles' || p.trailRate > 0 || this.pool.alive > 0;
    if (!this.root.visible) { this.invalidate(); return; }
    // Render and retain trails in world space even though the rig lives in the
    // viewer dolly. Head motion alone cannot drag old particles along with it.
    this.parent.updateWorldMatrix(true, false); this.root.matrix.copy(this.parent.matrixWorld).invert();
    this.root.matrixWorldNeedsUpdate = true;
    for (const [side, hand] of this.hands) {
      const tracked = trackedSides.has(side);
      hand.points.visible = tracked && p.style === 'particles';
      if (!tracked || (p.style === 'mesh' && p.trailRate === 0)) {
        hand.ready = false; hand.remainder = 0; hand.surfaceCount = 0; continue;
      }
      this.updateHand(hand, now, dt);
    }
    const count = this.pool.update(now, dt, p.trailDrag, this.trails.geometry.attributes.position.array, this.trails.geometry.attributes.aLife.array);
    this.trails.geometry.setDrawRange(0, count);
    this.trails.geometry.attributes.position.needsUpdate = true; this.trails.geometry.attributes.aLife.needsUpdate = true;
    this.time = now;
  }

  updateHand(hand, now, dt) {
    const p = this.parameters, { mesh, samples, matrices } = hand;
    // SkinnedMesh refreshes bindMatrixInverse in updateMatrixWorld (not in
    // updateWorldMatrix). Do this before CPU skinning to avoid doubling the
    // viewer dolly's translation in attached rigs.
    mesh.updateMatrixWorld(true);
    const output = hand.points.geometry.attributes.position.array;
    const world = new THREE.Matrix4().multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse);
    matrices.forEach((matrix, i) => matrix.copy(world).multiply(mesh.skeleton.bones[i].matrixWorld).multiply(mesh.skeleton.boneInverses[i]));
    let count = 0;
    for (let i = 0; i < p.density; i++) {
      const x = samples.bind[i * 3], y = samples.bind[i * 3 + 1], z = samples.bind[i * 3 + 2];
      let px = 0, py = 0, pz = 0;
      for (let j = 0; j < 4; j++) {
        const k = i * 4 + j, weight = samples.weights[k]; if (!weight) continue;
        const e = matrices[samples.joints[k]].elements;
        px += weight * (e[0] * x + e[4] * y + e[8] * z + e[12]);
        py += weight * (e[1] * x + e[5] * y + e[9] * z + e[13]);
        pz += weight * (e[2] * x + e[6] * y + e[10] * z + e[14]);
      }
      output[i * 3] = px + samples.jitter[i * 3] * p.scatter / 1000;
      output[i * 3 + 1] = py + samples.jitter[i * 3 + 1] * p.scatter / 1000;
      output[i * 3 + 2] = pz + samples.jitter[i * 3 + 2] * p.scatter / 1000; count++;
    }
    hand.surfaceCount = count;
    const continuous = hand.ready && dt > 0 && dt < .15;
    hand.moving.length = 0;
    if (continuous) for (let i = 0; i < count; i++) {
      let speed2 = 0;
      for (let axis = 0; axis < 3; axis++) {
        const k = i * 3 + axis, velocity = (output[k] - hand.previous[k]) / dt;
        hand.velocities[k] = THREE.MathUtils.clamp(velocity, -4, 4); speed2 += velocity * velocity;
      }
      if (speed2 > .025 ** 2) hand.moving.push(i);
    }
    if (hand.moving.length && p.trailRate > 0 && p.trailOpacity > 0) {
      hand.remainder += p.trailRate * dt;
      const births = Math.min(1000, Math.floor(hand.remainder)); hand.remainder -= births;
      for (let i = 0; i < births; i++) {
        const sample = hand.moving[Math.floor(this.random() * hand.moving.length)], k = sample * 3;
        this.pool.emit(output.subarray(k, k + 3), [hand.velocities[k] * p.trailMomentum,
          hand.velocities[k + 1] * p.trailMomentum, hand.velocities[k + 2] * p.trailMomentum], now, p.trailLifetime);
      }
    } else hand.remainder = 0;
    hand.previous.set(output.subarray(0, count * 3)); hand.ready = true;
    hand.points.geometry.setDrawRange(0, count); hand.points.geometry.attributes.position.needsUpdate = true;
  }

  getState() {
    return { trails: this.pool.alive, totalBirths: this.pool.births, trailCapacity: this.pool.capacity,
      hands: [...this.hands].map(([side, hand]) => ({ side, visible: hand.points.visible && this.root.visible,
        surface: hand.points.visible && this.root.visible ? hand.surfaceCount : 0, movingSamples: hand.moving.length })) };
  }
}
