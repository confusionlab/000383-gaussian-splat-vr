import * as THREE from 'three';
import { riseResistanceGLSL } from './rise-resistance.js';
import { GPUComputationRenderer } from 'three/addons/misc/GPUComputationRenderer.js';
import { dynamics, TRAIL_MAX_RATE, TRAIL_MAX_LIFETIME } from './fluid.js';
import { OPACITY_CURVE_SAMPLES, normalizeOpacityCurve, opacityCurveTexture, sampleOpacityTexture } from './opacity-curve.js';
import { TrailWindow, slotRanges, rowRanges } from './trail-workload.js';
import { particleShadingUniforms, particleShadingUniformGLSL, particleShadingFragmentGLSL } from './particle-shading.js';

// Fixed-capacity GPU emitter. A slot is free before its next turn even at the
// maximum rate/lifetime: 100,000/s × 4s = 400,000 slots. Simulation and drawing
// use only the potentially live window; settled trails keep fading on the GPU clock.
export class ParticleTrails {
  constructor(renderer, fluid, surfaceGeometry, surfaceMaterial) {
    this.renderer = renderer; this.fluid = fluid;
    this.capacity = TRAIL_MAX_RATE * TRAIL_MAX_LIFETIME;
    this.size = Math.ceil(Math.sqrt(this.capacity));
    this.head = 0; this.remainder = 0; this.time = 0; this.emitting = false;
    this.version = -1; this.emitted = 0;
    this.sourceMode = { value: 0 };
    this.window = new TrailWindow(this.capacity);
    this.stationary = true; this.speedBound = 0;
    this.workload = { activeSlots: 0, simulatedSlots: 0, computePasses: 0, sleeping: true };
    this.opacityTexture = new THREE.DataTexture(new Uint8Array(OPACITY_CURVE_SAMPLES * 4), OPACITY_CURVE_SAMPLES, 1);
    this.opacityTexture.minFilter = this.opacityTexture.magFilter = THREE.LinearFilter;
    this.setOpacityCurve(fluid.params.trailOpacityCurve);
    this.gpu = new GPUComputationRenderer(this.size, this.size, renderer);
    this.emptyPosition = this.gpu.createTexture();
    for (let i = 3; i < this.emptyPosition.image.data.length; i += 4) this.emptyPosition.image.data[i] = -1;
    this.emptyVelocity = this.gpu.createTexture();
    const emitter = /* glsl */ `
      uniform sampler2D uSurface;
      uniform sampler2D uPreviousSurface;
      uniform float uSpawnHead;
      uniform float uSpawnCount;
      uniform float uCapacity;
      uniform float uLifespan;
      uniform float uMomentum;
      uniform float uSourceDelta;
      uniform float uSourceMode;
      uniform float uHasForces;
      uniform bool uPortalEnabled;
      uniform float uPortalCeiling, uPortalResistanceBand;
      ${riseResistanceGLSL}
      vec3 resistTrailRise(vec3 p, vec3 v) {
        if (uPortalEnabled) v.y = resistRise(p.y, v.y, uPortalCeiling, uPortalResistanceBand, uDelta);
        return v;
      }
      // Multiple independent trail slots can be born from the same body sample.
      vec2 sourceUv(vec2 uv) {
        float slot = floor(uv.y * resolution.y) * resolution.x + floor(uv.x * resolution.x);
        float source = mod(slot, ${fluid.surfaceCount.toFixed(1)});
        bool volume = uSourceMode > 0.5 && (uSourceMode < 1.5 || mod(slot, ${(fluid.surfaceCount * 2).toFixed(1)}) >= ${fluid.surfaceCount.toFixed(1)});
        if (volume) source += ${fluid.surfaceCount.toFixed(1)};
        return (vec2(mod(source, ${fluid.size.toFixed(1)}), floor(source / ${fluid.size.toFixed(1)})) + 0.5)
          / ${fluid.size.toFixed(1)};
      }
      float seedAt(vec2 uv) { return fract(sin(dot(uv, vec2(12.9898, 78.233))) * 43758.5453); }
      vec3 surfaceVelocity(vec2 uv) {
        uv = sourceUv(uv);
        vec4 current = texture2D(uSurface, uv), previous = texture2D(uPreviousSurface, uv);
        // A transfer changes location without a visible journey between sides.
        if (uPortalEnabled && floor(current.w / 2.0) != floor(previous.w / 2.0)) return vec3(0.0);
        vec3 velocity = (current.xyz - previous.xyz)
          / max(uSourceDelta, 0.001);
        return velocity * min(1.0, 10.0 * screenDepthScale(texture2D(uSurface, uv).xyz) / max(length(velocity), 0.00001));
      }
      bool scheduled() {
        float slot = floor(gl_FragCoord.y) * resolution.x + floor(gl_FragCoord.x);
        return slot < uCapacity && mod(slot - uSpawnHead + uCapacity, uCapacity) < uSpawnCount;
      }
      float lifespan(vec2 uv) { return uLifespan * mix(0.75, 1.0, seedAt(uv)); }
      float birthAge() {
        float slot = floor(gl_FragCoord.y) * resolution.x + floor(gl_FragCoord.x);
        float order = mod(slot - uSpawnHead + uCapacity, uCapacity);
        return uSourceDelta * (1.0 - (order + 0.5) / max(uSpawnCount, 1.0));
      }
      vec3 birthVelocity(vec2 uv) {
        vec3 velocity = surfaceVelocity(uv) * uMomentum;
        return resistTrailRise(texture2D(uSurface, sourceUv(uv)).xyz, velocity * min(1.0, 12.0 * screenDepthScale(texture2D(uSurface, sourceUv(uv)).xyz) / max(length(velocity), 0.00001)));
      }
      float resistance(vec2 uv) { return uDrag * 2.0 / (uMass * mix(0.8, 1.2, seedAt(uv))) + uAirDrag; }
      vec3 trailVelocity(vec2 uv, vec3 p, vec3 v) {
        if (uPortalEnabled && p.y + v.y * uDelta < 0.012 && v.y < 0.0) {
          vec2 radial = length(v.xz) > 0.001 ? normalize(v.xz)
            : vec2(cos(seedAt(uv) * 628.0), sin(seedAt(uv) * 628.0));
          v.xz += radial * min(1.5, -v.y * 0.35);
          v.y *= -0.12;
        }
        if (uHasForces > 0.5) return resistTrailRise(p, nextVelocity(p, v, p, seedAt(uv)));
        float speed = length(v);
        if (speed == 0.0) return vec3(0.0);
        float drag = resistance(uv);
        // Sleep only below 0.5 mm/s AND 0.1 mm of remaining travel. Zero drag
        // must preserve motion, however slow. Brushes/current wake immediately.
        if (drag > 0.0 && speed <= min(0.0005, drag * 0.0001) * screenDepthScale(p)) return vec3(0.0);
        v *= exp(-drag * uDelta);
        return resistTrailRise(p, v * min(1.0, 10.0 * screenDepthScale(p) / max(length(v), 0.0001)));
      }
      vec3 trailPosition(vec3 p) {
        if (uPortalEnabled) p.y = max(0.012, p.y);
        return p;
      }
    `;
    this.position = this.gpu.addVariable('textureTrailPosition', `${dynamics}${emitter}
      void main() {
        vec2 uv = gl_FragCoord.xy / resolution.xy;
        if (scheduled()) {
          float age = birthAge();
          if (age >= lifespan(uv) || length(surfaceVelocity(uv)) <= 0.08) { gl_FragColor = vec4(0.0, 0.0, 0.0, -1.0); return; }
          vec2 source = sourceUv(uv);
          vec3 born = mix(texture2D(uPreviousSurface, source).xyz, texture2D(uSurface, source).xyz,
            1.0 - age / max(uSourceDelta, 0.001));
          float drag = resistance(uv);
          float travel = drag < 0.00001 ? age : (1.0 - exp(-drag * age)) / drag;
          gl_FragColor = vec4(trailPosition(born + birthVelocity(uv) * travel), uTime - age); return;
        }
        vec4 p = texture2D(textureTrailPosition, uv);
        vec4 v = texture2D(textureTrailVelocity, uv);
        float age = uTime - p.w;
        if (p.w < 0.0 || age >= v.w) { gl_FragColor = vec4(0.0, 0.0, 0.0, -1.0); return; }
        vec3 velocity = trailVelocity(uv, p.xyz, v.xyz);
        gl_FragColor = vec4(trailPosition(p.xyz + velocity * uDelta), p.w);
      }
    `, this.emptyPosition);
    this.velocity = this.gpu.addVariable('textureTrailVelocity', `${dynamics}${emitter}
      void main() {
        vec2 uv = gl_FragCoord.xy / resolution.xy;
        if (scheduled()) {
          float age = birthAge();
          if (age >= lifespan(uv) || length(surfaceVelocity(uv)) <= 0.08) { gl_FragColor = vec4(0.0); return; }
          gl_FragColor = vec4(birthVelocity(uv) * exp(-resistance(uv) * age), lifespan(uv)); return;
        }
        vec4 p = texture2D(textureTrailPosition, uv);
        vec4 v = texture2D(textureTrailVelocity, uv);
        if (p.w < 0.0 || uTime - p.w >= v.w) { gl_FragColor = vec4(0.0); return; }
        gl_FragColor = vec4(trailVelocity(uv, p.xyz, v.xyz), v.w);
      }
    `, this.emptyVelocity);
    this.variables = [this.position, this.velocity];
    this.previousSurface = this.gpu.createRenderTarget(fluid.size, fluid.size);
    this.emitterSurface = this.gpu.createRenderTarget(fluid.size, fluid.size);
    this.bodyDrag = fluid.params.trailBodyDrag;
    // Trail following has its own response; it never changes the main dots.
    this.emitterMaterial = fluid.gpu.createShaderMaterial(`
      uniform sampler2D uSurface;
      uniform sampler2D uPreviousSurface;
      uniform float uDelta;
      uniform float uBodyDrag;
      uniform bool uPortalEnabled;
      void main() {
        vec2 uv = gl_FragCoord.xy / resolution.xy;
        vec4 target = texture2D(uSurface, uv);
        vec4 previous = texture2D(uPreviousSurface, uv);
        float response = 1.0 - exp(-uDelta / max(uBodyDrag * 0.005, 0.001));
        bool crossed = uPortalEnabled && floor(target.w / 2.0) != floor(previous.w / 2.0);
        gl_FragColor = vec4(crossed ? target.xyz : mix(previous.xyz, target.xyz, response), target.w);
      }
    `, {
      uSurface: { value: null }, uPreviousSurface: { value: this.previousSurface.texture },
      uDelta: { value: 1 / 60 }, uBodyDrag: { value: this.bodyDrag },
      uPortalEnabled: fluid.portalUniforms.uPortalEnabled,
    });
    for (const variable of this.variables) {
      this.gpu.setVariableDependencies(variable, this.variables);
      const shared = fluid.position.material.uniforms;
      for (const name of ['uMass', 'uAirDrag', 'uFlow', 'uFlowScale', 'uFlowSpeed', 'uBrushStart', 'uBrushEnd',
        'uBrushVelocity', 'uBrushDirection', 'uBrushProjection', 'uBrushData', 'uPointerStrength', 'uPointerRadius']) {
        variable.material.uniforms[name] = shared[name];
      }
      Object.assign(variable.material.uniforms, {
        uPortalEnabled: fluid.portalUniforms.uPortalEnabled,
        uPortalCeiling: fluid.portalUniforms.uPortalCeiling,
        uPortalResistanceBand: fluid.portalUniforms.uPortalResistanceBand,
        uSourceMode: this.sourceMode,
        uSurface: { value: null }, uPreviousSurface: { value: this.previousSurface.texture },
        uSpawnHead: { value: 0 }, uSpawnCount: { value: 0 }, uCapacity: { value: this.capacity },
        uLifespan: { value: fluid.params.trailLifetime }, uMomentum: { value: fluid.params.trailMomentum }, uSourceDelta: { value: 1 / 60 },
        uReturn: { value: 0 }, uDrag: { value: fluid.params.trailDrag }, uTime: { value: 0 }, uDelta: { value: 1 / 60 },
        uHasForces: { value: 0 },
      });
    }
    const error = this.gpu.init();
    if (error) throw new Error(error);

    const geometry = new THREE.BufferGeometry();
    for (const name of ['position', 'uv', 'aSeed', 'aSurfaceColor']) {
      const source = surfaceGeometry.attributes[name];
      const values = new source.array.constructor(this.capacity * source.itemSize);
      const surface = source.array.subarray(0, fluid.surfaceCount * source.itemSize);
      for (let offset = 0; offset < values.length; offset += surface.length) {
        values.set(surface.subarray(0, Math.min(surface.length, values.length - offset)), offset);
      }
      geometry.setAttribute(name, new THREE.BufferAttribute(values, source.itemSize));
    }
    for (const [name, sourceName] of [['aVolumeUv', 'uv'], ['aVolumeColor', 'aSurfaceColor']]) {
      const source = surfaceGeometry.attributes[sourceName];
      const volume = source.array.subarray(fluid.surfaceCount * source.itemSize);
      const values = new source.array.constructor(this.capacity * source.itemSize);
      const data = volume.length ? volume : source.array;
      for (let offset = 0; offset < values.length; offset += data.length) values.set(data.subarray(0, Math.min(data.length, values.length - offset)), offset);
      geometry.setAttribute(name, new THREE.BufferAttribute(values, source.itemSize));
    }
    const references = new Float32Array(this.capacity * 2);
    for (let i = 0; i < this.capacity; i++) {
      references[i * 2] = ((i % this.size) + 0.5) / this.size;
      references[i * 2 + 1] = (Math.floor(i / this.size) + 0.5) / this.size;
    }
    geometry.setAttribute('aSimulationUv', new THREE.BufferAttribute(references, 2));
    // A doubled ring index draws a wrapped live window with one draw call.
    const indices = new Uint32Array(this.capacity * 2);
    for (let i = 0; i < indices.length; i++) indices[i] = i % this.capacity;
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.setDrawRange(0, 0);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...particleShadingUniforms(),
        uPositions: { value: this.gpu.getCurrentRenderTarget(this.position).texture },
        uVelocities: { value: this.gpu.getCurrentRenderTarget(this.velocity).texture },
        uSize: { value: fluid.params.trailSize },
        uSourceMode: this.sourceMode,
        uOpacityCurve: { value: this.opacityTexture },
        uTrailTime: { value: 0 },
        ...Object.fromEntries(['uPixelRatio', 'uViewportHeight', 'uTint', 'uNatural', 'uMap']
          .map(name => [name, surfaceMaterial.uniforms[name]])),
      },
      vertexShader: `
        ${particleShadingUniformGLSL}
        attribute vec2 aSimulationUv;
        attribute float aSeed;
        attribute vec3 aSurfaceColor;
        attribute vec2 aVolumeUv;
        attribute vec3 aVolumeColor;
        uniform sampler2D uPositions;
        uniform sampler2D uVelocities;
        uniform float uSize;
        uniform float uPixelRatio;
        uniform float uViewportHeight;
        uniform float uSourceMode;
        uniform sampler2D uOpacityCurve;
        uniform float uTrailTime;
        varying float vFade;
        varying vec3 vSurfaceColor;
        varying vec2 vUv;
        void main() {
          vec4 p = texture2D(uPositions, aSimulationUv);
          float life = texture2D(uVelocities, aSimulationUv).w;
          float age = uTrailTime - p.w;
          float remaining = clamp(1.0 - age / max(life, 0.001), 0.0, 1.0);
          float curveU = ((1.0 - remaining) * ${(OPACITY_CURVE_SAMPLES - 1).toFixed(1)} + 0.5) / ${OPACITY_CURVE_SAMPLES.toFixed(1)};
          vFade = p.w < 0.0 || life <= 0.0 || age >= life ? 0.0 : texture2D(uOpacityCurve, vec2(curveU, 0.5)).r;
          float slot = floor(aSimulationUv.y * ${this.size.toFixed(1)}) * ${this.size.toFixed(1)} + floor(aSimulationUv.x * ${this.size.toFixed(1)});
          bool volume = uSourceMode > 0.5 && (uSourceMode < 1.5 || mod(slot, ${(fluid.surfaceCount * 2).toFixed(1)}) >= ${fluid.surfaceCount.toFixed(1)});
          vSurfaceColor = volume ? aVolumeColor : aSurfaceColor;
          vUv = volume ? aVolumeUv : uv;
          vec4 view = viewMatrix * vec4(p.xyz, 1.0);
          gl_Position = vFade > 0.0 ? projectionMatrix * view : vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = clamp(uSize * mix(0.65, 0.95, remaining) * (0.006 + aSeed * 0.002) * uViewportHeight
            * projectionMatrix[1][1] / max(-view.z, 0.1), 1.0, 36.0 * uPixelRatio) * particleExpansion();
        }
      `,
      fragmentShader: `
        ${particleShadingUniformGLSL}
        ${particleShadingFragmentGLSL}
        uniform vec3 uTint;
        uniform float uNatural;
        uniform sampler2D uMap;
        varying float vFade;
        varying vec3 vSurfaceColor;
        varying vec2 vUv;
        void main() {
          if (vFade <= 0.0) discard;
          vec3 surface = texture2D(uMap, vUv).rgb * vSurfaceColor;
          vec3 color = mix(uTint * (0.72 + 0.28 * dot(surface, vec3(0.2126, 0.7152, 0.0722))), surface, uNatural);
          gl_FragColor = shadeParticle(color, vFade, 0.6);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      transparent: true, depthWrite: false, blending: THREE.NormalBlending,
    });
    this.points = new THREE.Points(geometry, material);
    this.points.name = 'Emitted particle trails'; this.points.frustumCulled = false;
    this.points.renderOrder = -1;
  }

  setOpacityCurve(points) {
    this.opacityCurveSource = points;
    this.opacityCurve = normalizeOpacityCurve(points);
    this.opacityTexture.image.data.set(opacityCurveTexture(this.opacityCurve));
    this.opacityTexture.needsUpdate = true;
  }

  computeRows(rows, mirror) {
    if (!rows.length) return;
    const current = this.gpu.currentTextureIndex, next = 1 - current;
    const autoClear = this.renderer.autoClear;
    // Partial writes must retain other rows in BOTH ping-pong buffers. While
    // sleeping, mirror new births so the next sparse update cannot lose them.
    this.renderer.autoClear = false;
    try {
      for (const variable of this.variables) {
        for (const dependency of variable.dependencies) {
          variable.material.uniforms[dependency.name].value = dependency.renderTargets[current].texture;
        }
        const target = variable.renderTargets[next];
        target.scissorTest = true;
        for (const [start, end] of rows) {
          target.scissor.set(0, start, this.size, end - start);
          this.gpu.doRenderTarget(variable.material, target);
        }
      }
      this.gpu.currentTextureIndex = next;
      if (mirror) for (const variable of this.variables) {
        const target = variable.renderTargets[current];
        target.scissorTest = true;
        for (const [start, end] of rows) {
          target.scissor.set(0, start, this.size, end - start);
          this.gpu.renderTexture(variable.renderTargets[next].texture, target);
        }
      }
    } finally {
      this.renderer.autoClear = autoClear;
      for (const variable of this.variables) for (const target of variable.renderTargets) {
        target.scissorTest = false;
        target.scissor.set(0, 0, this.size, this.size);
      }
    }
    this.workload.simulatedSlots = rows.reduce((sum, [start, end]) => sum + (end - start) * this.size, 0);
    this.workload.computePasses = rows.length * this.variables.length * (mirror ? 2 : 1);
  }

  update(delta, emitting) {
    if (this.opacityCurveSource !== this.fluid.params.trailOpacityCurve) this.setOpacityCurve(this.fluid.params.trailOpacityCurve);
    this.sourceMode.value = this.fluid.sourceMode;
    this.points.material.uniforms.uSize.value = this.fluid.params.trailSize;
    let surface = this.fluid.gpu.getCurrentRenderTarget(this.fluid.position).texture;
    if (this.version !== this.fluid.resetVersion) {
      this.variables.forEach(variable => variable.renderTargets.forEach(target => this.gpu.renderTexture(variable.initialValueTexture, target)));
      this.fluid.gpu.renderTexture(surface, this.previousSurface);
      this.fluid.gpu.renderTexture(surface, this.emitterSurface);
      this.bodyDrag = this.fluid.params.trailBodyDrag;
      this.version = this.fluid.resetVersion; this.head = this.remainder = this.emitted = 0;
      this.time = 0; this.window.reset(); this.stationary = true; this.speedBound = 0;
      this.points.geometry.setDrawRange(0, 0);
      this.points.material.uniforms.uTrailTime.value = 0;
      Object.assign(this.workload, { activeSlots: 0, simulatedSlots: 0, computePasses: 0, sleeping: true });
      this.emitting = false;
      this.refreshTextures();
      return;
    }
    if (delta <= 0) return;
    const params = this.fluid.params;
    if (params.trailBodyDrag > 0) {
      const u = this.emitterMaterial.uniforms;
      u.uSurface.value = surface;
      u.uDelta.value = delta;
      u.uBodyDrag.value = params.trailBodyDrag;
      this.fluid.gpu.doRenderTarget(this.emitterMaterial, this.emitterSurface);
      surface = this.emitterSurface.texture;
    } else if (this.bodyDrag > 0) {
      // Turning lag off must not create a false launch velocity.
      this.fluid.gpu.renderTexture(surface, this.previousSurface);
    }
    this.bodyDrag = params.trailBodyDrag;
    this.emitting = emitting && params.trailRate > 0;
    this.remainder += this.emitting ? params.trailRate * delta : 0;
    const count = Math.min(this.capacity, Math.floor(this.remainder));
    this.remainder -= count; this.time += delta;
    this.window.expire(this.time);
    if (!this.window.count) { this.stationary = true; this.speedBound = 0; }
    this.window.add(count, this.time + params.trailLifetime);
    const hasForces = params.flow > 0 || (params.pointerStrength > 0 && this.fluid.brushes.some(brush =>
      brush.active && brush.data.y > 0 && brush.velocity.lengthSq() > 0));
    const movingBirths = count > 0 && params.trailMomentum > 0;
    const resistance = params.trailDrag * 2 / (params.inertia * 1.2) + (this.fluid.feather?.airDrag ?? 0);
    const settleAfterStep = !this.stationary && !hasForces && !movingBirths
      && this.speedBound <= Math.min(0.0005, resistance * 0.0001);
    if (hasForces || movingBirths) this.stationary = false;
    Object.assign(this.workload, { activeSlots: this.window.count, simulatedSlots: 0, computePasses: 0 });
    for (const variable of this.variables) {
      const u = variable.material.uniforms;
      u.uSurface.value = surface; u.uSpawnHead.value = this.head; u.uSpawnCount.value = count;
      u.uLifespan.value = params.trailLifetime; u.uMomentum.value = params.trailMomentum;
      u.uSourceDelta.value = delta; u.uDelta.value = delta; u.uTime.value = this.time;
      u.uDrag.value = params.trailDrag;
      u.uHasForces.value = hasForces ? 1 : 0;
    }
    const ranges = this.stationary ? slotRanges(this.head, count, this.capacity) : this.window.ranges();
    this.computeRows(rowRanges(ranges, this.size), this.stationary || settleAfterStep);
    if (settleAfterStep) this.stationary = true;
    // Screen-mode caps/sleep thresholds use reference-plane units on the GPU,
    // so this bound stays in those units too, independent of particle depth.
    this.speedBound = hasForces ? 12 : Math.max(this.speedBound * Math.exp(-resistance * delta), movingBirths ? 12 : 0);
    this.head = this.window.head; this.emitted += count;
    this.workload.sleeping = this.stationary;
    this.points.geometry.setDrawRange((this.head - this.window.count + this.capacity) % this.capacity, this.window.count);
    this.points.material.uniforms.uTrailTime.value = this.time;
    this.fluid.gpu.renderTexture(surface, this.previousSurface);
    this.refreshTextures();
  }

  refreshTextures() {
    this.points.material.uniforms.uPositions.value = this.gpu.getCurrentRenderTarget(this.position).texture;
    this.points.material.uniforms.uVelocities.value = this.gpu.getCurrentRenderTarget(this.velocity).texture;
  }

  measure() {
    const positions = new Float32Array(this.size * this.size * 4);
    const velocities = new Float32Array(positions.length);
    this.renderer.readRenderTargetPixels(this.gpu.getCurrentRenderTarget(this.position), 0, 0, this.size, this.size, positions);
    this.renderer.readRenderTargetPixels(this.gpu.getCurrentRenderTarget(this.velocity), 0, 0, this.size, this.size, velocities);
    let alive = 0, alpha = 0, age = 0, speed = 0, maxSpeed = 0, maxAge = 0, finite = true, minY = Infinity, maxY = -Infinity;
    const center = [0, 0, 0], meanVelocity = [0, 0, 0];
    for (let i = 0; i < this.capacity; i++) {
      const k = i * 4;
      finite &&= positions.subarray(k, k + 4).every(Number.isFinite) && velocities.subarray(k, k + 4).every(Number.isFinite);
      const particleAge = this.time - positions[k + 3];
      if (positions[k + 3] < 0 || velocities[k + 3] <= 0 || particleAge >= velocities[k + 3]) continue;
      alive++; age += particleAge; maxAge = Math.max(maxAge, particleAge);
      minY = Math.min(minY, positions[k + 1]); maxY = Math.max(maxY, positions[k + 1]);
      alpha += sampleOpacityTexture(this.opacityTexture.image.data, particleAge / velocities[k + 3]);
      speed += Math.hypot(velocities[k], velocities[k + 1], velocities[k + 2]);
      maxSpeed = Math.max(maxSpeed, Math.hypot(velocities[k], velocities[k + 1], velocities[k + 2]));
      for (let axis = 0; axis < 3; axis++) {
        center[axis] += positions[k + axis]; meanVelocity[axis] += velocities[k + axis];
      }
    }
    const samples = Math.min(this.fluid.count, 1024);
    const width = Math.min(this.fluid.size, samples), height = Math.ceil(samples / width);
    const body = new Float32Array(width * height * 4), emitter = new Float32Array(body.length);
    const bodyTarget = this.fluid.gpu.getCurrentRenderTarget(this.fluid.position);
    this.renderer.readRenderTargetPixels(bodyTarget, 0, 0, width, height, body);
    this.renderer.readRenderTargetPixels(this.bodyDrag > 0 ? this.emitterSurface : bodyTarget, 0, 0, width, height, emitter);
    let emitterLag = 0;
    for (let i = 0; i < samples; i++) {
      const k = i * 4;
      const lag = Math.hypot(emitter[k] - body[k], emitter[k + 1] - body[k + 1], emitter[k + 2] - body[k + 2]);
      finite &&= Number.isFinite(lag);
      emitterLag += lag;
    }
    return { capacity: this.capacity, alive, finite, minY: alive ? minY : null, maxY: alive ? maxY : null,
      meanEmitterLag: emitterLag / samples, meanAge: age / Math.max(alive, 1), maxAge,
      meanOpacity: alpha / Math.max(alive, 1), totalOpacity: alpha, maxSpeed, meanSpeed: speed / Math.max(alive, 1),
      center: center.map(value => value / Math.max(alive, 1)), meanVelocity: meanVelocity.map(value => value / Math.max(alive, 1)),
      emitted: this.emitted };
  }

  dispose() {
    this.gpu.dispose(); this.previousSurface.dispose(); this.emitterSurface.dispose(); this.emitterMaterial.dispose();
    this.points.geometry.dispose(); this.points.material.dispose();
    this.opacityTexture.dispose();
  }
}
