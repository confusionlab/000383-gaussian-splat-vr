import * as THREE from 'three';
import { riseResistanceGLSL } from './rise-resistance.js';

export function portalUniforms() {
  return {
    uPortalEnabled: { value: false }, uPortalLocked: { value: false }, uPortalProgress: { value: 0 }, uPortalHeight: { value: 1.9 },
    uPortalOrigin: { value: new THREE.Vector3() }, uPortalExit: { value: new THREE.Vector3() },
    uPortalSpeed: { value: 0 }, uPortalSplash: { value: 1.2 }, uPortalSpread: { value: .65 },
    uPortalCeiling: { value: 6.7 }, uPortalResistanceBand: { value: 4.32 },
    uPortalExitLift: { value: 0 }, uPortalExitVelocity: { value: 0 }, uPortalBodyVelocity: { value: 0 }, uPortalBaseHeight: { value: 0 },
  };
}

export const portalUniformGLSL = /* glsl */ `
  uniform bool uPortalEnabled, uPortalLocked;
  uniform float uPortalProgress, uPortalHeight, uPortalSpeed, uPortalSplash, uPortalSpread;
  uniform float uPortalCeiling, uPortalResistanceBand;
  ${riseResistanceGLSL}
  uniform vec3 uPortalOrigin, uPortalExit;
  uniform float uPortalExitLift, uPortalExitVelocity, uPortalBodyVelocity, uPortalBaseHeight;
`;

export const portalTargetGLSL = /* glsl */ `
  if (uPortalEnabled && uPortalLocked) {
    float h = max(0.0, vTarget.y);
    float level = aSeed;
    // Every sample belongs to exactly one side, with a stable transfer rank.
    // The source retains its whole compressed silhouette while the matching
    // pose rises head-first through the exit. No duplicate particle cloud.
    float side = uPortalProgress >= 0.999 ? 1.0
      : (uPortalProgress > 0.0 && level > 1.0 - uPortalProgress ? 1.0 : 0.0);
    vec2 local = vTarget.xz - uPortalOrigin.xz;
    if (side > 0.5) {
      vTarget.xz = uPortalExit.xz + local;
      vTarget.y = max(0.012, h - uPortalBaseHeight - (1.0 - uPortalProgress) * uPortalHeight + uPortalExitLift);
    } else {
      float spread = uPortalSpread * uPortalProgress;
      float angle = aSeed * 627.1;
      vTarget.xz += local * spread + vec2(cos(angle), sin(angle)) * spread * (0.1 + 0.2 * aSeed);
      vTarget.y = max(0.012, h * (1.0 - uPortalProgress));
    }
    vSeed += side * 2.0;
  }
`;

export const portalDynamicsGLSL = /* glsl */ `
  ${portalUniformGLSL}
  float portalSide(float metadata) { return floor(metadata / 2.0); }
  vec3 portalInitialVelocity(float metadata) {
    return vec3(0.0, portalSide(metadata) > 0.5 ? uPortalExitVelocity : uPortalBodyVelocity, 0.0);
  }
  vec3 portalVelocity(vec3 p, vec3 v, vec3 target, float metadata) {
    float side = portalSide(metadata);
    float seed = fract(metadata - 0.5);
    vec2 center = side > 0.5 ? uPortalExit.xz : uPortalOrigin.xz;
    vec2 radial = p.xz - center;
    if (length(radial) < 0.01) radial = vec2(cos(seed * 628.0), sin(seed * 628.0)) * 0.01;
    radial = normalize(radial);
    vec3 force = (target - p) * 110.0 - (v - portalInitialVelocity(metadata)) * 9.5;
    if (side < 0.5) {
      force.y -= uPortalSpeed * uPortalSplash * 14.0;
      float floorProximity = 1.0 - smoothstep(0.012, 0.45, p.y);
      force.xz += radial * uPortalSpeed * uPortalSplash * (8.0 + 18.0 * floorProximity);
    }
    v += force * uDelta;
    v *= min(1.0, 8.0 / max(length(v), 0.0001));
    // Collision happens in the integrator, before rendering. Redirect impact
    // into a low outward splash; neither side can tunnel through the floor.
    if (p.y + v.y * uDelta < 0.012 && v.y < 0.0) {
      v.xz += radial * min(1.5, -v.y * 0.35) * uPortalSplash;
      v.y *= -0.12;
    }
    if (side < 0.5 && uPortalLocked && uPortalProgress > 0.0 && p.y + v.y * uDelta > max(0.014, uPortalHeight * (1.0 - uPortalProgress))) v.y = min(0.0, v.y);
    v.y = resistRise(p.y, v.y, uPortalCeiling, uPortalResistanceBand, uDelta);
    return v;
  }
  vec3 portalPosition(vec3 p, vec3 v, float metadata) {
    p += v * uDelta;
    p.y = max(0.012, p.y);
    if (portalSide(metadata) < 0.5 && uPortalLocked && uPortalProgress > 0.0) p.y = min(p.y, max(0.014, uPortalHeight * (1.0 - uPortalProgress)));
    return p;
  }
`;
