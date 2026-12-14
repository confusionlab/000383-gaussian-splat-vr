const RESISTANCE = 9;

export const riseResistanceBand = height => Math.max(.05, height * .9);

// Match CPU flight and GPU particles. Spread viscous drag across most of the
// rise. Saturate the resistance instead of letting it grow quadratically
// past the target: crossing the selected height must never feel like impact.
// Fast launches can overshoot this soft target before gravity takes over.
export function resistRise(height, velocity, ceiling, band, dt) {
  if (velocity <= 0 || dt <= 0) return velocity;
  const width = Math.max(.0001, band);
  const t = Math.max(0, (height - (ceiling - width)) / width);
  const resistance = t * t / (1 + t * t);
  return velocity * Math.exp(-RESISTANCE / width * resistance * dt);
}

export const riseResistanceGLSL = /* glsl */ `
  float resistRise(float height, float velocity, float ceiling, float band, float dt) {
    if (velocity <= 0.0 || dt <= 0.0) return velocity;
    float width = max(0.0001, band);
    float t = max(0.0, (height - (ceiling - width)) / width);
    float resistance = t * t / (1.0 + t * t);
    return velocity * exp(-${RESISTANCE.toFixed(1)} / width * resistance * dt);
  }
`;
