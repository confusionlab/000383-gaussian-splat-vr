import * as THREE from 'three';

export const BODY_DEFAULTS = Object.freeze({ bodySquash: .5, bodySway: 1.4, bodySpring: 1.4,
  bodyDamping: 1.4, bodySquashLimit: 12, bodySwayLimit: .38 });

// Scene movement drives a coherent spring, independently of the recorded pose.
// Positive squash compresses the body; sway is the top's world-space lag.
export class BodySecondaryMotion {
  constructor(parameters, height = 1.75) {
    this.parameters = parameters; this.height = height; this.pivot = new THREE.Vector3();
    this.position = new THREE.Vector3(); this.velocity = new THREE.Vector3();
    this.acceleration = new THREE.Vector3(); this.offset = new THREE.Vector3(); this.springVelocity = new THREE.Vector3();
    this.reset();
  }
  resetInput() { this.samples = 0; this.velocity.set(0, 0, 0); this.acceleration.set(0, 0, 0); }
  reset() { this.resetInput(); this.enabled = false; this.offset.set(0, 0, 0); this.springVelocity.set(0, 0, 0); }
  rebase(position) { this.reset(); this.position.copy(position); this.pivot.copy(position); this.samples = 2; }
  update(dt, position, enabled = true) {
    this.pivot.copy(position); this.enabled = enabled;
    if (!enabled) { this.reset(); return; }
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (dt > .25) { this.rebase(position); this.enabled = true; return; }
    if (!this.samples) { this.position.copy(position); this.samples = 1; }
    else {
      const measured = position.clone().sub(this.position).divideScalar(dt).clampLength(0, 8);
      if (this.samples === 1) { this.velocity.copy(measured); this.samples = 2; }
      else {
        const velocity = this.velocity.clone().lerp(measured, 1 - Math.exp(-dt / .025));
        const acceleration = velocity.clone().sub(this.velocity).divideScalar(dt).clampLength(0, 32);
        this.acceleration.lerp(acceleration, 1 - Math.exp(-dt / .02)); this.velocity.copy(velocity);
      }
      this.position.copy(position);
    }
    const p = { ...BODY_DEFAULTS, ...this.parameters };
    const omega = 2 * Math.PI * THREE.MathUtils.clamp(p.bodySpring, .5, 5);
    const damping = 2 * omega * THREE.MathUtils.clamp(p.bodyDamping, .1, 1.5);
    const squashLimit = THREE.MathUtils.clamp(p.bodySquashLimit / 100, 0, .35);
    const swayLimit = THREE.MathUtils.clamp(p.bodySwayLimit, 0, .5);
    // Compliance changes shape under relative airflow, never root velocity.
    const flexibility = THREE.MathUtils.clamp(p.windBend ?? 0, 0, 5);
    const target = new THREE.Vector3(
      -(this.acceleration.x * .024 / (1 + flexibility) + this.velocity.x * flexibility * .09) * p.bodySway,
      (this.acceleration.y * .014 / (1 + flexibility) + this.velocity.y * flexibility * .008) * p.bodySquash,
      -(this.acceleration.z * .024 / (1 + flexibility) + this.velocity.z * flexibility * .09) * p.bodySway);
    target.y = THREE.MathUtils.clamp(target.y, -squashLimit, squashLimit);
    const horizontal = Math.hypot(target.x, target.z);
    if (horizontal > swayLimit) { target.x *= swayLimit / horizontal; target.z *= swayLimit / horizontal; }
    let remaining = Math.min(dt, .05);
    while (remaining > 1e-7) {
      const step = Math.min(remaining, 1 / 240);
      const force = target.clone().sub(this.offset).multiplyScalar(omega * omega).addScaledVector(this.springVelocity, -damping);
      this.springVelocity.addScaledVector(force, step).clampLength(0, 6);
      this.offset.addScaledVector(this.springVelocity, step);
      this.offset.y = THREE.MathUtils.clamp(this.offset.y, -squashLimit, squashLimit);
      const length = Math.hypot(this.offset.x, this.offset.z);
      if (length > swayLimit) { this.offset.x *= swayLimit / length; this.offset.z *= swayLimit / length; }
      remaining -= step;
    }
    if (!p.bodySquash || !squashLimit) { this.offset.y = this.springVelocity.y = 0; }
    if (!p.bodySway || !swayLimit) { this.offset.x = this.offset.z = this.springVelocity.x = this.springVelocity.z = 0; }
  }
  getState() {
    return { enabled: this.enabled, pivot: this.pivot.toArray(), height: this.height,
      squash: this.offset.y, sway: [this.offset.x, this.offset.z], acceleration: this.acceleration.toArray() };
  }
}

export function bodyDeformationUniforms() {
  return { uBodyDeformEnabled: { value: false }, uBodyDeformPivot: { value: new THREE.Vector3() },
    uBodyDeformHeight: { value: 1.75 }, uBodyDeformSquash: { value: 0 }, uBodyDeformSway: { value: new THREE.Vector2() } };
}
export function setBodyDeformation(uniforms, state) {
  uniforms.uBodyDeformEnabled.value = !!state?.enabled;
  if (!state) return;
  uniforms.uBodyDeformPivot.value.fromArray(state.pivot);
  uniforms.uBodyDeformHeight.value = state.height;
  uniforms.uBodyDeformSquash.value = state.squash;
  uniforms.uBodyDeformSway.value.fromArray(state.sway);
}

export const bodyDeformationGLSL = /* glsl */ `
  uniform bool uBodyDeformEnabled;
  uniform vec3 uBodyDeformPivot;
  uniform vec2 uBodyDeformSway;
  uniform float uBodyDeformHeight, uBodyDeformSquash;
  vec3 deformBody(vec3 world) {
    if (!uBodyDeformEnabled) return world;
    vec3 relative = world - uBodyDeformPivot;
    float level = clamp(relative.y / max(uBodyDeformHeight, 0.1), 0.0, 1.3);
    float scaleY = 1.0 - clamp(uBodyDeformSquash, -0.35, 0.35);
    // Approximate volume preservation, fading out at the planted feet.
    relative.xz *= mix(1.0, inversesqrt(scaleY), smoothstep(0.0, 0.3, level));
    relative.y *= scaleY;
    relative.xz += uBodyDeformSway * level * level;
    return relative + uBodyDeformPivot;
  }
`;
