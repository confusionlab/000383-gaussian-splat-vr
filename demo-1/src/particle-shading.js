export const PARTICLE_SHADING_DEFAULTS = Object.freeze({ brightness: 100, glow: 0, spread: 3, softness: 50 });

export function particleShadingUniforms() {
  return {
    uParticleBrightness: { value: PARTICLE_SHADING_DEFAULTS.brightness / 100 },
    uGlow: { value: PARTICLE_SHADING_DEFAULTS.glow / 100 },
    uGlowSpread: { value: PARTICLE_SHADING_DEFAULTS.spread },
    uEdgeSoftness: { value: PARTICLE_SHADING_DEFAULTS.softness / 100 },
  };
}

export const particleShadingUniformGLSL = /* glsl */ `
  uniform float uParticleBrightness;
  uniform float uGlow;
  uniform float uGlowSpread;
  uniform float uEdgeSoftness;
  float particleExpansion() { return mix(1.0, uGlowSpread, min(uGlow, 1.0)); }
`;

// Expand the sprite around the original core, rather than enlarging the dot.
// This works in each reflection/XR eye without another render pass. The shared
// visibility factor keeps halos inside the same opacity and lifespan rules.
export const particleShadingFragmentGLSL = /* glsl */ `
  vec4 shadeParticle(vec3 pigment, float visibility, float coreOpacity) {
    vec2 point = (gl_PointCoord - 0.5) * 2.0;
    float outerRadius = dot(point, point);
    if (outerRadius > 1.0 || visibility <= 0.0 || uParticleBrightness <= 0.0) discard;
    vec2 corePoint = point * particleExpansion();
    float radius = dot(corePoint, corePoint);
    float exponent = uEdgeSoftness <= 0.5
      ? mix(10.0, 3.6, uEdgeSoftness * 2.0) : mix(3.6, 1.2, (uEdgeSoftness - 0.5) * 2.0);
    float edge = uEdgeSoftness <= 0.5
      ? mix(0.98, 0.65, uEdgeSoftness * 2.0) : mix(0.65, 0.3, (uEdgeSoftness - 0.5) * 2.0);
    float core = radius > 1.0 ? 0.0 : exp(-radius * exponent) * smoothstep(1.0, edge, radius) * coreOpacity;
    float halo = uGlow > 0.0 ? exp(-outerRadius * 4.0) * smoothstep(1.0, 0.6, outerRadius) * uGlow * 0.22 : 0.0;
    float alpha = clamp(core + halo * (1.0 - core), 0.0, 1.0) * visibility;
    return vec4(pigment * uParticleBrightness * (1.0 + uGlow * 0.8), alpha);
  }
`;

export function readParticleShading(material) {
  const u = material.uniforms;
  return { brightness: u.uParticleBrightness.value * 100, glow: u.uGlow.value * 100,
    spread: u.uGlowSpread.value, softness: u.uEdgeSoftness.value * 100 };
}
