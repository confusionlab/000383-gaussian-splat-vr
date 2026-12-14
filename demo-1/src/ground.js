import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

export const GROUND_DEFAULTS = Object.freeze({ brightness: 100, reflection: 100, softness: 1, fade: 100 });

// A real planar reflection pass reads the current simulated particles. The
// reflector receives each eye's camera in XR, rather than a desktop screenshot.
export function createGround() {
  const ground = new Reflector(new THREE.PlaneGeometry(100, 100), {
    clipBias: 0.002,
    textureWidth: 1024, textureHeight: 640, multisample: 0,
    color: 0x11151b,
    shader: {
      name: 'Dark polished ground',
      uniforms: {
        color: { value: new THREE.Color() }, tDiffuse: { value: null },
        textureMatrix: { value: new THREE.Matrix4() },
        uTexel: { value: new THREE.Vector2(1 / 1024, 1 / 640) },
        uGrid: { value: 0 },
        uGridSpacing: { value: 1 },
        uFloorBrightness: { value: GROUND_DEFAULTS.brightness / 100 },
        uReflectionStrength: { value: GROUND_DEFAULTS.reflection / 100 },
        uReflectionSoftness: { value: GROUND_DEFAULTS.softness },
        uEdgeFade: { value: GROUND_DEFAULTS.fade / 100 },
      },
      vertexShader: `
        uniform mat4 textureMatrix;
        varying vec4 vReflectionUv;
        varying vec3 vWorld;
        void main() {
          vReflectionUv = textureMatrix * vec4(position, 1.0);
          vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform vec3 color;
        uniform vec2 uTexel;
        uniform float uGrid;
        uniform float uGridSpacing;
        uniform float uFloorBrightness;
        uniform float uReflectionStrength;
        uniform float uReflectionSoftness;
        uniform float uEdgeFade;
        varying vec4 vReflectionUv;
        varying vec3 vWorld;
        float gridLine(vec2 position, float spacing) {
          vec2 cell = position / spacing;
          vec2 edge = abs(fract(cell - 0.5) - 0.5) / max(fwidth(cell), vec2(0.00001));
          return 1.0 - min(min(edge.x, edge.y), 1.0);
        }
        void main() {
          vec2 uv = vReflectionUv.xy / vReflectionUv.w;
          // Keep the existing five-tap filter; softness changes its radius
          // without extra reflection passes or a postprocessing pipeline.
          vec3 reflection = vec3(0.0);
          if (uReflectionStrength > 0.0) {
            vec2 blur = uTexel * uReflectionSoftness;
            reflection = texture2D(tDiffuse, uv).rgb * 0.5;
            reflection += texture2D(tDiffuse, uv + vec2(blur.x, 0.0)).rgb * 0.125;
            reflection += texture2D(tDiffuse, uv - vec2(blur.x, 0.0)).rgb * 0.125;
            reflection += texture2D(tDiffuse, uv + vec2(0.0, blur.y)).rgb * 0.125;
            reflection += texture2D(tDiffuse, uv - vec2(0.0, blur.y)).rgb * 0.125;
          }
          float valid = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
          float distanceToOrigin = length(vWorld.xz);
          float stage = exp(-distanceToOrigin * distanceToOrigin / 90.0 * uEdgeFade);
          vec3 view = normalize(cameraPosition - vWorld);
          float fresnel = pow(1.0 - max(view.y, 0.0), 3.0);
          vec3 surface = color * stage * 0.34 * uFloorBrightness;
          surface += reflection * mix(0.45, 0.78, fresnel) * valid * uReflectionStrength;
          if (uGrid > 0.5) {
            // Meter markings are measured in world X/Z, not screen or dancer
            // coordinates. They stay fixed through motion, seeking and orbit.
            float footprint = max(fwidth(vWorld.x), fwidth(vWorld.z));
            float minor = gridLine(vWorld.xz, uGridSpacing * 0.25)
              * (1.0 - smoothstep(0.06, 0.2, footprint));
            float major = gridLine(vWorld.xz, uGridSpacing)
              * (1.0 - smoothstep(0.25, 0.8, footprint));
            surface = mix(surface, vec3(0.045, 0.065, 0.075), minor * 0.65);
            surface = mix(surface, vec3(0.14, 0.19, 0.21), major * 0.65);
            float xAxis = 1.0 - smoothstep(0.0, max(fwidth(vWorld.z) * 1.4, 0.002), abs(vWorld.z));
            float zAxis = 1.0 - smoothstep(0.0, max(fwidth(vWorld.x) * 1.4, 0.002), abs(vWorld.x));
            surface = mix(surface, vec3(0.25, 0.06, 0.045), xAxis * 0.85);
            surface = mix(surface, vec3(0.04, 0.13, 0.26), zAxis * 0.85);
          }
          // Fade into the black world instead of exposing the plane's edges.
          gl_FragColor = vec4(surface * exp(-distanceToOrigin / 45.0 * uEdgeFade), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    },
  });
  ground.name = 'Reflective ground';
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0;
  ground.userData.reflectionPasses = 0;
  ground.userData.shading = { ...GROUND_DEFAULTS };
  const renderReflection = ground.onBeforeRender;
  ground.onBeforeRender = function (...args) {
    if (ground.material.uniforms.uReflectionStrength.value <= 0) return;
    renderReflection.apply(this, args);
    this.userData.reflectionPasses++;
  };
  ground.userData.resize = (width, height) => {
    const scale = Math.min(1, 1024 / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    ground.getRenderTarget().setSize(w, h);
    ground.material.uniforms.uTexel.value.set(1 / w, 1 / h);
  };
  return ground;
}
