import * as THREE from 'three';
import { riseResistanceBand } from './rise-resistance.js';
import { GPUComputationRenderer } from 'three/addons/misc/GPUComputationRenderer.js';
import { DEFAULT_OPACITY_CURVE } from './opacity-curve.js';
import { portalUniforms, portalUniformGLSL, portalTargetGLSL, portalDynamicsGLSL } from './portal-particles.js';
import { bodyDeformationGLSL, bodyDeformationUniforms } from './body-secondary-motion.js';

export const TRAIL_MAX_RATE = 100000;
export const TRAIL_MAX_LIFETIME = 4;

// Built-in settings from the user's Main-1 preset.
export const FLUID_DEFAULTS = Object.freeze({
  trailSize: 1,
  trailLifetime: 2.6,
  trailOpacityCurve: DEFAULT_OPACITY_CURVE,
  trailRate: 47000,
  trailMomentum: 0.35,
  trailDrag: 2.4,
  trailBodyDrag: 4,
  bodyDrag: 0,
  inertia: 1.6,
  drag: 9,
  returnStrength: 8,
  flow: 0,
  flowScale: 2.4,
  flowSpeed: 0.55,
  pointerStrength: 80,
  pointerRadius: 0.3,
});

// Both integration passes use the same semi-implicit update, so position uses
// this step's new velocity rather than introducing a frame of numerical lag.
export const dynamics = /* glsl */ `
  uniform sampler2D uTarget;
  uniform sampler2D uPreviousTarget;
  uniform float uTargetMix;
  uniform float uDelta;
  uniform float uTime;
  uniform float uMass;
  uniform float uDrag;
  uniform float uAirDrag;
  uniform float uBodyDamping;
  uniform float uReturn;
  uniform float uBodyDrag;
  uniform float uFlow;
  uniform float uFlowScale;
  uniform float uFlowSpeed;
  uniform vec3 uBrushStart[3];
  uniform vec3 uBrushEnd[3];
  uniform vec3 uBrushVelocity[3];
  uniform vec3 uBrushDirection[3];
  uniform vec4 uBrushProjection[3]; // eye.xyz, reference depth
  uniform vec4 uBrushData[3];
  uniform float uPointerStrength;
  uniform float uPointerRadius;

  float screenDepthScale(vec3 p) {
    for (int i = 0; i < 3; i++) {
      if (uBrushData[i].w > 1.5) {
        return max(0.05, dot(p - uBrushProjection[i].xyz, uBrushDirection[i])) / uBrushProjection[i].w;
      }
    }
    return 1.0;
  }

  vec3 nextVelocity(vec3 p, vec3 v, vec3 target, float seed) {
    vec3 q = p * (6.283185 / uFlowScale);
    float t = uTime * uFlowSpeed + seed * 0.25;
    // Smooth divergence-free current: each component is independent of its own
    // coordinate, producing coherent eddies without random frame-to-frame jitter.
    vec3 current = vec3(
      cos(q.y + t * 0.7) - sin(q.z - t * 0.6),
      cos(q.z + t * 0.8) - sin(q.x + t * 0.5),
      cos(q.x - t * 0.6) - sin(q.y + t * 0.7)
    );
    vec3 force = (target - p) * uReturn * 5.0 + current * uFlow * 3.0;
    for (int i = 0; i < 3; i++) {
      if (uBrushData[i].z < 0.5 || uPointerStrength <= 0.0) continue;
      vec3 relative = p - uBrushStart[i];
      vec3 stroke = uBrushEnd[i] - uBrushStart[i];
      float forceDepthScale = 1.0;
      if (uBrushData[i].w > 1.5) {
        vec3 eye = uBrushProjection[i].xyz;
        float particleDepth = dot(p - eye, uBrushDirection[i]);
        if (particleDepth <= 0.05) continue;
        forceDepthScale = particleDepth / uBrushProjection[i].w;
        // Compare every particle with the hand stroke on the same reference
        // screen plane. Radius and falloff now have no model-depth dependence.
        relative = eye + (p - eye) / forceDepthScale - uBrushStart[i];
      }
      // Mouse, webcam and XR hand brushes sweep through the view plane.
      // A physical brush can instead use a swept 3D sphere.
      if (uBrushData[i].w < 0.5 || uBrushData[i].w > 1.5) {
        relative -= uBrushDirection[i] * dot(relative, uBrushDirection[i]);
        stroke -= uBrushDirection[i] * dot(stroke, uBrushDirection[i]);
      }
      float nearest = clamp(dot(relative, stroke) / max(dot(stroke, stroke), 0.000001), 0.0, 1.0);
      float distanceToStroke = length(relative - stroke * nearest);
      float radius = uPointerRadius * uBrushData[i].x;
      float falloff = pow(max(0.0, 1.0 - distanceToStroke / radius), 2.0);
      // Transfer movement in its actual direction. Zero input velocity produces
      // zero force: holding a cursor, palm or pinch in place cannot keep pushing.
      // Farther particles need more world movement for the same visible push.
      force += uBrushVelocity[i] * forceDepthScale * uPointerStrength * 0.25 * falloff * uBrushData[i].y;
    }
    float mass = uMass * mix(0.8, 1.2, seed);
    // Exponential water resistance is stable even at the highest drag setting.
    v = (v + force / mass * uDelta) * exp(-(uDrag * 2.0 / mass + uAirDrag) * uDelta);
    float speed = length(v);
    return v * min(1.0, 10.0 * screenDepthScale(p) / max(speed, 0.0001));
  }
`;

const bodyFollowing = /* glsl */ `
  vec3 bodyVelocity(vec3 p, vec3 v, vec3 target, float seed) {
    if (uBodyDrag <= 0.0) return (target - p) / max(uDelta, 0.0001);
    // Each main dot has mass and a damped spring to its moving body anchor.
    // Velocity survives changes in direction and pauses, producing drag and
    // controlled overshoot rather than averaging successive pose positions.
    float mass = uMass * mix(0.7, 1.3, seed);
    // Keep the original 0–100% response, then soften the spring further above
    // 100% while keeping its frequency and damping strictly positive.
    float response = mix(42.0, 7.0, sqrt(min(uBodyDrag, 1.0))) / sqrt(max(uBodyDrag, 1.0));
    float omega = min(60.0, response * sqrt(1.6 / mass));
    vec3 acceleration = (target - p) * omega * omega - v * (2.0 * uBodyDamping * omega);
    v += acceleration * uDelta;
    return v * min(1.0, 10.0 / max(length(v), 0.0001));
  }

  vec3 followBody(vec3 p, vec3 v, vec3 target, float seed) {
    if (uBodyDrag <= 0.0) return target;
    return p + bodyVelocity(p, v, target, seed) * uDelta;
  }
`;

export class ParticleFluid {
  constructor(renderer, mesh, geometry, visibleMaterial) {
    if (!renderer.extensions.has('EXT_color_buffer_float')) {
      throw new Error('Floating-point render targets are not supported by this GPU.');
    }
    this.renderer = renderer;
    this.mesh = mesh;
    this.visibleMaterial = visibleMaterial;
    this.params = { ...FLUID_DEFAULTS };
    this.count = geometry.attributes.position.count;
    this.surfaceCount = geometry.userData.surfaceCapacity || this.count;
    this.sourceMode = 0;
    this.size = Math.ceil(Math.sqrt(this.count));
    this.time = 0;
    this.accumulator = 0;
    this.steps = 0;
    this.initialized = false;
    this.needsReset = true;
    this.resetVersion = 0;
    this.brushes = Array.from({ length: 3 }, () => ({ active: false,
      start: new THREE.Vector3(), end: new THREE.Vector3(), velocity: new THREE.Vector3(),
      direction: new THREE.Vector3(0, 0, -1), projection: new THREE.Vector4(),
      data: new THREE.Vector4(1, 1, 0, 0) }));
    this.pointer = this.brushes[0];

    const reference = new Float32Array(geometry.attributes.position.count * 2);
    for (let i = 0; i < geometry.attributes.position.count; i++) {
      reference[i * 2] = ((i % this.size) + 0.5) / this.size;
      reference[i * 2 + 1] = (Math.floor(i / this.size) + 0.5) / this.size;
    }
    geometry.setAttribute('aSimulationUv', new THREE.BufferAttribute(reference, 2));
    this.gpu = new GPUComputationRenderer(this.size, this.size, renderer);
    const position0 = this.gpu.createTexture();
    const velocity0 = this.gpu.createTexture();
    const follow0 = this.gpu.createTexture();
    const followVelocity0 = this.gpu.createTexture();
    this.zeroVelocity = velocity0;
    this.portalUniforms = portalUniforms();
    this.position = this.gpu.addVariable('texturePosition', `${dynamics}${portalDynamicsGLSL}${bodyFollowing}
      void main() {
        vec2 uv = gl_FragCoord.xy / resolution.xy;
        vec4 anchor = texture2D(uTarget, uv);
        if (anchor.w < 0.25) { gl_FragColor = vec4(0.0); return; }
        if (uPortalEnabled) {
          vec4 old = texture2D(texturePosition, uv);
          bool crossed = portalSide(old.w) != portalSide(anchor.w);
          vec3 velocity = crossed ? portalInitialVelocity(anchor.w) : portalVelocity(old.xyz, texture2D(textureVelocity, uv).xyz, anchor.xyz, anchor.w);
          gl_FragColor = vec4(portalPosition(crossed ? anchor.xyz : old.xyz, velocity, anchor.w), anchor.w);
          return;
        }
        vec3 target = mix(texture2D(uPreviousTarget, uv).xyz, anchor.xyz, uTargetMix);
        vec3 oldFollow = texture2D(textureFollow, uv).xyz;
        vec3 follow = followBody(oldFollow, texture2D(textureFollowVelocity, uv).xyz, target, anchor.w - 0.5);
        vec3 p = texture2D(texturePosition, uv).xyz;
        vec3 v = nextVelocity(p, texture2D(textureVelocity, uv).xyz, oldFollow, anchor.w - 0.5);
        vec3 carried = uReturn > 0.0 ? follow - oldFollow : vec3(0.0);
        vec3 offset = p + carried + v * uDelta - target;
        // Bound extreme settings while leaving the normal spring response free.
        offset *= min(1.0, 2.5 * screenDepthScale(p) / max(length(offset), 0.0001));
        gl_FragColor = vec4(target + offset, 1.0);
      }
    `, position0);
    this.velocity = this.gpu.addVariable('textureVelocity', `${dynamics}${portalDynamicsGLSL}
      void main() {
        vec2 uv = gl_FragCoord.xy / resolution.xy;
        vec4 anchor = texture2D(uTarget, uv);
        if (anchor.w < 0.25) { gl_FragColor = vec4(0.0); return; }
        if (uPortalEnabled) {
          vec4 old = texture2D(texturePosition, uv);
          vec3 velocity = portalSide(old.w) != portalSide(anchor.w) ? portalInitialVelocity(anchor.w)
            : portalVelocity(old.xyz, texture2D(textureVelocity, uv).xyz, anchor.xyz, anchor.w);
          gl_FragColor = vec4(velocity, 1.0); return;
        }
        vec3 target = mix(texture2D(uPreviousTarget, uv).xyz, anchor.xyz, uTargetMix);
        vec3 p = texture2D(texturePosition, uv).xyz;
        vec3 oldFollow = texture2D(textureFollow, uv).xyz;
        vec3 v = nextVelocity(p, texture2D(textureVelocity, uv).xyz, oldFollow, anchor.w - 0.5);
        vec3 offset = p - target;
        if (length(offset) > 2.49 * screenDepthScale(p) && dot(v, offset) > 0.0) {
          vec3 outward = normalize(offset);
          v -= outward * dot(v, outward);
        }
        gl_FragColor = vec4(v, 1.0);
      }
    `, velocity0);
    this.follow = this.gpu.addVariable('textureFollow', `${dynamics}${bodyFollowing}
      void main() {
        vec2 uv = gl_FragCoord.xy / resolution.xy;
        vec4 anchor = texture2D(uTarget, uv);
        if (anchor.w < 0.25) { gl_FragColor = vec4(0.0); return; }
        vec3 target = mix(texture2D(uPreviousTarget, uv).xyz, anchor.xyz, uTargetMix);
        vec3 oldFollow = texture2D(textureFollow, uv).xyz;
        vec3 v = texture2D(textureFollowVelocity, uv).xyz;
        gl_FragColor = vec4(followBody(oldFollow, v, target, anchor.w - 0.5), 1.0);
      }
    `, follow0);
    this.followVelocity = this.gpu.addVariable('textureFollowVelocity', `${dynamics}${bodyFollowing}
      void main() {
        vec2 uv = gl_FragCoord.xy / resolution.xy;
        vec4 anchor = texture2D(uTarget, uv);
        if (anchor.w < 0.25) { gl_FragColor = vec4(0.0); return; }
        vec3 target = mix(texture2D(uPreviousTarget, uv).xyz, anchor.xyz, uTargetMix);
        vec3 p = texture2D(textureFollow, uv).xyz;
        vec3 v = texture2D(textureFollowVelocity, uv).xyz;
        gl_FragColor = vec4(bodyVelocity(p, v, target, anchor.w - 0.5), 1.0);
      }
    `, followVelocity0);
    this.variables = [this.position, this.velocity, this.follow, this.followVelocity];
    for (const variable of this.variables) {
      this.gpu.setVariableDependencies(variable, this.variables);
      Object.assign(variable.material.uniforms, this.portalUniforms, {
        uTarget: { value: null }, uPreviousTarget: { value: null }, uTargetMix: { value: 1 },
        uDelta: { value: 1 / 120 }, uTime: { value: 0 },
        uMass: { value: this.params.inertia }, uDrag: { value: this.params.drag },
        uAirDrag: { value: 0 }, uBodyDamping: { value: .52 },
        uReturn: { value: this.params.returnStrength }, uFlow: { value: this.params.flow },
        uBodyDrag: { value: this.params.bodyDrag / 100 },
        uFlowScale: { value: this.params.flowScale }, uFlowSpeed: { value: this.params.flowSpeed },
        uBrushStart: { value: this.brushes.map(brush => brush.start) },
        uBrushEnd: { value: this.brushes.map(brush => brush.end) },
        uBrushVelocity: { value: this.brushes.map(brush => brush.velocity) },
        uBrushDirection: { value: this.brushes.map(brush => brush.direction) },
        uBrushProjection: { value: this.brushes.map(brush => brush.projection) },
        uBrushData: { value: this.brushes.map(brush => brush.data) },
        uPointerStrength: { value: this.params.pointerStrength },
        uPointerRadius: { value: this.params.pointerRadius },
      });
    }
    const error = this.gpu.init();
    if (error) throw new Error(error);
    this.targets = [this.gpu.createRenderTarget(), this.gpu.createRenderTarget()];
    this.targetIndex = 0;
    this.targetScene = new THREE.Scene();
    this.targetCamera = new THREE.Camera();
    this.targetGeometry = new THREE.BufferGeometry();
    for (const name of ['position', 'skinIndex', 'skinWeight', 'aSeed', 'aSimulationUv']) {
      this.targetGeometry.setAttribute(name, geometry.attributes[name]);
    }
    this.targetMaterial = new THREE.ShaderMaterial({
      defines: { USE_SKINNING: '' },
      uniforms: {
        boneTexture: visibleMaterial.uniforms.boneTexture,
        bindMatrix: visibleMaterial.uniforms.bindMatrix,
        bindMatrixInverse: visibleMaterial.uniforms.bindMatrixInverse,
        uWorldMatrix: { value: mesh.matrixWorld },
        ...this.portalUniforms,
        ...Object.fromEntries(Object.entries(bodyDeformationUniforms())
          .map(([key, fallback]) => [key, visibleMaterial.uniforms[key] || fallback])),
      },
      vertexShader: `
        #include <common>
        #include <skinning_pars_vertex>
        attribute vec2 aSimulationUv;
        attribute float aSeed;
        uniform mat4 uWorldMatrix;
        ${portalUniformGLSL}
        ${bodyDeformationGLSL}
        varying vec3 vTarget;
        varying float vSeed;
        void main() {
          #include <skinbase_vertex>
          vec3 transformed = position;
          #include <skinning_vertex>
          vTarget = (uWorldMatrix * vec4(transformed, 1.0)).xyz;
          vTarget = deformBody(vTarget);
          vSeed = aSeed;
          ${portalTargetGLSL}
          gl_Position = vec4(aSimulationUv * 2.0 - 1.0, 0.0, 1.0);
          gl_PointSize = 1.0;
        }
      `,
      fragmentShader: `
        varying vec3 vTarget;
        varying float vSeed;
        void main() { gl_FragColor = vec4(vTarget, 0.5 + vSeed); }
      `,
      depthTest: false, depthWrite: false, toneMapped: false,
    });
    this.targetPoints = new THREE.Points(this.targetGeometry, this.targetMaterial);
    this.targetPoints.frustumCulled = false;
    this.targetScene.add(this.targetPoints);
    this.clearColor = new THREE.Color();
  }

  setParameters(parameters) { Object.assign(this.params, parameters); }
  setFeather(parameters) { this.feather = parameters || null; }
  reset() { this.needsReset = true; }
  setPortal(state) {
    const u = this.portalUniforms;
    u.uPortalEnabled.value = !!state;
    u.uPortalLocked.value = !!state?.locked;
    if (!state?.origin) return;
    u.uPortalOrigin.value.copy(state.origin);
    u.uPortalExit.value.copy(state.destination || state.origin);
    u.uPortalProgress.value = state.progress;
    u.uPortalHeight.value = state.height;
    u.uPortalSpeed.value = state.speed;
    u.uPortalCeiling.value = state.height - state.baseHeight + state.parameters.riseHeight;
    u.uPortalResistanceBand.value = riseResistanceBand(state.parameters.riseHeight);
    u.uPortalExitLift.value = state.exitLift;
    u.uPortalExitVelocity.value = state.exitVelocity;
    u.uPortalBodyVelocity.value = state.locked ? 0 : state.flightVelocity;
    u.uPortalBaseHeight.value = state.baseHeight;
    u.uPortalSplash.value = state.parameters.splash;
    u.uPortalSpread.value = state.parameters.spread;
  }

  renderTarget(target) {
    const renderer = this.renderer;
    const previousTarget = renderer.getRenderTarget();
    const xrEnabled = renderer.xr.enabled;
    const clearAlpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clearColor);
    try {
      renderer.xr.enabled = false;
      renderer.setRenderTarget(target);
      renderer.setClearColor(0, 0);
      renderer.clear();
      renderer.render(this.targetScene, this.targetCamera);
    } finally {
      renderer.setRenderTarget(previousTarget);
      renderer.xr.enabled = xrEnabled;
      renderer.setClearColor(this.clearColor, clearAlpha);
    }
  }

  update(delta) {
    const previous = this.targets[this.targetIndex];
    this.targetIndex = 1 - this.targetIndex;
    const current = this.targets[this.targetIndex];
    this.renderTarget(current);
    if (this.needsReset) {
      for (const target of this.position.renderTargets) this.gpu.renderTexture(current.texture, target);
      for (const target of this.velocity.renderTargets) this.gpu.renderTexture(this.zeroVelocity, target);
      for (const target of this.follow.renderTargets) this.gpu.renderTexture(current.texture, target);
      for (const target of this.followVelocity.renderTargets) this.gpu.renderTexture(this.zeroVelocity, target);
      this.gpu.renderTexture(current.texture, previous);
      this.accumulator = 0;
      this.needsReset = false;
      this.initialized = true;
      this.resetVersion++;
    }
    this.accumulator += Math.min(delta, 0.05);
    const dt = 1 / 120;
    const steps = Math.min(6, Math.floor((this.accumulator + 1e-8) / dt));
    for (const variable of this.variables) {
      const u = variable.material.uniforms;
      u.uTarget.value = current.texture;
      u.uPreviousTarget.value = previous.texture;
      u.uMass.value = this.params.inertia;
      u.uDrag.value = this.params.drag;
      u.uAirDrag.value = this.feather?.airDrag ?? 0;
      u.uBodyDamping.value = this.feather?.bodyDamping ?? .52;
      u.uReturn.value = this.params.returnStrength;
      u.uBodyDrag.value = this.params.bodyDrag / 100;
      u.uFlow.value = this.params.flow;
      u.uFlowScale.value = this.params.flowScale;
      u.uFlowSpeed.value = this.params.flowSpeed;
      for (const brush of this.brushes) brush.data.z = brush.active ? 1 : 0;
      u.uPointerStrength.value = this.params.pointerStrength;
      u.uPointerRadius.value = this.params.pointerRadius;
    }
    for (let step = 0; step < steps; step++) {
      this.time += dt;
      for (const variable of this.variables) {
        const u = variable.material.uniforms;
        u.uDelta.value = dt;
        u.uTime.value = this.time;
        u.uTargetMix.value = (step + 1) / steps;
      }
      this.gpu.compute();
      this.steps++;
    }
    this.accumulator -= steps * dt;
    this.visibleMaterial.uniforms.uSimPositions.value = this.gpu.getCurrentRenderTarget(this.position).texture;
    this.visibleMaterial.uniforms.uUseFluid.value = true;
  }

  // Explicit, on-demand GPU readback for QA. Rendering never reads state to CPU.
  measure(sampleCount = 1024) {
    const samples = Math.max(1, Math.min(this.count, Math.floor(sampleCount)));
    const width = Math.min(this.size, samples);
    const height = Math.ceil(samples / width);
    const positions = new Float32Array(width * height * 4);
    const velocities = new Float32Array(width * height * 4);
    const targets = new Float32Array(width * height * 4);
    const bodyVelocities = new Float32Array(width * height * 4);
    this.renderer.readRenderTargetPixels(this.gpu.getCurrentRenderTarget(this.position), 0, 0, width, height, positions);
    this.renderer.readRenderTargetPixels(this.gpu.getCurrentRenderTarget(this.velocity), 0, 0, width, height, velocities);
    this.renderer.readRenderTargetPixels(this.targets[this.targetIndex], 0, 0, width, height, targets);
    this.renderer.readRenderTargetPixels(this.gpu.getCurrentRenderTarget(this.followVelocity), 0, 0, width, height, bodyVelocities);
    let displacement = 0, speed = 0, maxDisplacement = 0, maxSpeed = 0;
    let bodySpeed = 0, minY = Infinity, maxY = -Infinity, sourceSamples = 0, exitSamples = 0;
    const sourceBounds = { minY: Infinity, maxY: -Infinity }, exitBounds = { minY: Infinity, maxY: -Infinity };
    const meanVelocity = [0, 0, 0], meanOffset = [0, 0, 0];
    let finite = true;
    for (let i = 0; i < samples; i++) {
      const j = i * 4;
      minY = Math.min(minY, positions[j + 1]); maxY = Math.max(maxY, positions[j + 1]);
      const exited = positions[j + 3] >= 2;
      if (exited) exitSamples++; else sourceSamples++;
      const bounds = exited ? exitBounds : sourceBounds;
      bounds.minY = Math.min(bounds.minY, positions[j + 1]); bounds.maxY = Math.max(bounds.maxY, positions[j + 1]);
      const distance = Math.hypot(positions[j] - targets[j], positions[j + 1] - targets[j + 1], positions[j + 2] - targets[j + 2]);
      const magnitude = Math.hypot(velocities[j], velocities[j + 1], velocities[j + 2]);
      const bodyMagnitude = Math.hypot(bodyVelocities[j], bodyVelocities[j + 1], bodyVelocities[j + 2]);
      finite &&= Number.isFinite(distance) && Number.isFinite(magnitude) && Number.isFinite(bodyMagnitude);
      displacement += distance;
      speed += magnitude;
      maxSpeed = Math.max(maxSpeed, magnitude);
      bodySpeed += bodyMagnitude;
      maxDisplacement = Math.max(maxDisplacement, distance);
      for (let axis = 0; axis < 3; axis++) {
        meanVelocity[axis] += velocities[j + axis] / samples;
        meanOffset[axis] += (positions[j + axis] - targets[j + axis]) / samples;
      }
    }
    return { samples, finite, minY, maxY, sourceSamples, exitSamples, sourceBounds, exitBounds, meanDisplacement: displacement / samples, maxDisplacement, maxSpeed, meanSpeed: speed / samples,
      meanBodySpeed: bodySpeed / samples, meanOffset, meanVelocity, steps: this.steps };
  }

  dispose() {
    this.gpu.dispose();
    this.targets.forEach(target => target.dispose());
    this.targetGeometry.dispose();
    this.targetMaterial.dispose();
  }
}
