import * as THREE from 'three';
import { particleShadingUniforms, particleShadingUniformGLSL, particleShadingFragmentGLSL } from './particle-shading.js';
import { ParticleFluid } from './fluid.js';
import { ParticleTrails } from './trails.js';
import { bodyDeformationUniforms, bodyDeformationGLSL, setBodyDeformation } from './body-secondary-motion.js';

// Stratified-in-area random samples retain UVs and blended skeletal influences.
// The sampled vertices are skinned on the GPU, rather than resampled each frame.
export function createSurfaceParticles(mesh, renderer, count = 80000, volumeAttributes = {}) {
  const source = mesh.geometry;
  const pos = source.attributes.position;
  const norm = source.attributes.normal;
  const uv = source.attributes.uv;
  const color = source.attributes.color;
  const joints = source.attributes.skinIndex;
  const weights = source.attributes.skinWeight;
  const index = source.index;
  const faces = (index ? index.count : pos.count) / 3;
  const areas = new Float32Array(faces);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const ab = new THREE.Vector3(), ac = new THREE.Vector3();
  let area = 0;
  for (let f = 0; f < faces; f++) {
    a.fromBufferAttribute(pos, index ? index.getX(f * 3) : f * 3);
    b.fromBufferAttribute(pos, index ? index.getX(f * 3 + 1) : f * 3 + 1);
    c.fromBufferAttribute(pos, index ? index.getX(f * 3 + 2) : f * 3 + 2);
    area += ab.subVectors(b, a).cross(ac.subVectors(c, a)).length() * 0.5;
    areas[f] = area;
  }
  const positions = new Float32Array(count * 3), normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2), skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4), seeds = new Float32Array(count);
  const surfaceColors = new Float32Array(count * 3);
  const random = THREE.MathUtils.seededRandom;
  random(3831);
  for (let i = 0; i < count; i++) {
    const pick = random() * area;
    let lo = 0, hi = faces - 1;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (pick > areas[mid]) lo = mid + 1; else hi = mid; }
    const triangle = [0, 1, 2].map(v => index ? index.getX(lo * 3 + v) : lo * 3 + v);
    const r = Math.sqrt(random()), s = random();
    const bary = [1 - r, r * (1 - s), r * s];
    const influences = new Map();
    for (let v = 0; v < 3; v++) {
      const id = triangle[v], blend = bary[v];
      for (let axis = 0; axis < 3; axis++) {
        positions[i * 3 + axis] += pos.getComponent(id, axis) * blend;
        normals[i * 3 + axis] += norm.getComponent(id, axis) * blend;
        surfaceColors[i * 3 + axis] += (color ? color.getComponent(id, axis) : 1) * blend;
      }
      for (let axis = 0; axis < 2; axis++) uvs[i * 2 + axis] += uv.getComponent(id, axis) * blend;
      for (let j = 0; j < 4; j++) {
        const bone = joints.getComponent(id, j);
        influences.set(bone, (influences.get(bone) || 0) + weights.getComponent(id, j) * blend);
      }
    }
    const strongest = [...influences].sort((x, y) => y[1] - x[1]).slice(0, 4);
    const total = strongest.reduce((sum, entry) => sum + entry[1], 0);
    strongest.forEach(([bone, weight], j) => { skinIndices[i * 4 + j] = bone; skinWeights[i * 4 + j] = weight / total; });
    seeds[i] = random();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeights, 4));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  geometry.setAttribute('aSurfaceColor', new THREE.BufferAttribute(surfaceColors, 3));
  const volumeCount = volumeAttributes.position?.count || 0;
  if (volumeCount) for (const [name, attribute] of Object.entries(geometry.attributes)) {
    const combined = new attribute.array.constructor((count + volumeCount) * attribute.itemSize);
    combined.set(attribute.array);
    combined.set(volumeAttributes[name].array, attribute.array.length);
    geometry.setAttribute(name, new THREE.BufferAttribute(combined, attribute.itemSize));
  }
  geometry.userData.surfaceCapacity = count;
  geometry.userData.volumeCapacity = volumeCount;
  geometry.setDrawRange(0, 8000);
  mesh.skeleton.computeBoneTexture();
  const whiteMap = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  whiteMap.needsUpdate = true;
  const material = new THREE.ShaderMaterial({
    defines: { USE_SKINNING: '' },
    uniforms: {
      ...particleShadingUniforms(),
      ...bodyDeformationUniforms(),
      boneTexture: { value: mesh.skeleton.boneTexture },
      bindMatrix: { value: mesh.bindMatrix },
      bindMatrixInverse: { value: mesh.bindMatrixInverse },
      uMap: { value: mesh.material.map || whiteMap },
      uSize: { value: 1 },
      uPixelRatio: { value: 1 },
      uViewportHeight: { value: 900 },
      uTint: { value: new THREE.Color('#ffffff') },
      uNatural: { value: 0 },
      uBodyOpacity: { value: 0.34 },
      uUseFluid: { value: false },
      uSimPositions: { value: null },
    },
    vertexShader: `
      ${particleShadingUniformGLSL}
      ${bodyDeformationGLSL}
      #include <common>
      #include <skinning_pars_vertex>
      attribute float aSeed;
      attribute vec3 aSurfaceColor;
      attribute vec2 aSimulationUv;
      uniform bool uUseFluid;
      uniform sampler2D uSimPositions;
      uniform float uSize;
      uniform float uPixelRatio;
      uniform float uViewportHeight;
      varying vec2 vUv;
      varying float vLight;
      varying float vSeed;
      varying vec3 vSurfaceColor;
      void main() {
        vUv = uv;
        vSeed = aSeed;
        vSurfaceColor = aSurfaceColor;
        #include <skinbase_vertex>
        vec3 objectNormal = normal;
        #include <skinnormal_vertex>
        vec3 transformed = position;
        #include <skinning_vertex>
        vec4 mvPosition = uUseFluid
          ? viewMatrix * vec4(texture2D(uSimPositions, aSimulationUv).xyz, 1.0)
          : viewMatrix * vec4(deformBody((modelMatrix * vec4(transformed, 1.0)).xyz), 1.0);
        gl_Position = projectionMatrix * mvPosition;
        vec3 n = normalize(mat3(modelMatrix) * objectNormal);
        vLight = 0.32 + 0.55 * max(dot(n, normalize(vec3(-0.6, 1.0, 1.2))), 0.0)
          + 0.28 * pow(1.0 - abs(dot(normalize(normalMatrix * objectNormal), normalize(-mvPosition.xyz))), 2.0);
        // Perspective sizing also responds to each XR eye's projection matrix.
        gl_PointSize = clamp(uSize * (0.006 + aSeed * 0.002) * uViewportHeight
          * projectionMatrix[1][1] / max(-mvPosition.z, 0.1), 1.0, 36.0 * uPixelRatio) * particleExpansion();
      }
    `,
    fragmentShader: `
      ${particleShadingUniformGLSL}
      ${particleShadingFragmentGLSL}
      uniform sampler2D uMap;
      uniform vec3 uTint;
      uniform float uNatural;
      uniform float uBodyOpacity;
      varying vec2 vUv;
      varying float vLight;
      varying float vSeed;
      varying vec3 vSurfaceColor;
      void main() {
        if (uBodyOpacity <= 0.0) discard;
        vec3 surface = texture2D(uMap, vUv).rgb * vSurfaceColor;
        float surfaceTone = dot(surface, vec3(0.2126, 0.7152, 0.0722));
        vec3 pigment = mix(uTint * (0.72 + 0.28 * surfaceTone), surface, uNatural);
        gl_FragColor = shadeParticle(pigment * vLight * (0.85 + vSeed * 0.3), uBodyOpacity, 0.88);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.name = 'Dancing human surface particles';
  points.userData.setBodyDeformation = state => setBodyDeformation(material.uniforms, state);
  points.onBeforeRender = (renderer, scene, camera) => {
    // Reflections use a smaller render target; XR uses an eye viewport. Match
    // sprite size to the current pass so the floor's dots stay in proportion.
    material.uniforms.uViewportHeight.value = renderer.xr.enabled && renderer.xr.isPresenting
      ? camera.viewport?.w || renderer.domElement.height
      : renderer.getRenderTarget()?.height || renderer.domElement.height;
  };
  // Mesh-local coordinates and bind matrices stay exactly aligned with the rig.
  points.matrixAutoUpdate = false;
  points.matrix.copy(mesh.matrix);
  mesh.parent.add(points);
  mesh.visible = false;
  try {
    points.userData.fluid = new ParticleFluid(renderer, mesh, geometry, material);
  } catch (error) {
    points.userData.fluidError = error.message;
    console.warn('Fluid simulation unavailable:', error);
  }
  if (points.userData.fluid) {
    try {
      const trails = new ParticleTrails(renderer, points.userData.fluid, geometry, material);
      trails.points.onBeforeRender = points.onBeforeRender;
      mesh.parent.add(trails.points);
      points.userData.trails = trails;
    } catch (error) {
      points.userData.trailError = error.message;
      console.warn('Particle trails unavailable:', error);
    }
  }
  const volumeGeometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) volumeGeometry.setAttribute(name, attribute);
  volumeGeometry.setDrawRange(count, 0);
  const volumePoints = new THREE.Points(volumeGeometry, material);
  volumePoints.name = 'Dancing human volume dots';
  volumePoints.frustumCulled = false;
  volumePoints.onBeforeRender = points.onBeforeRender;
  points.add(volumePoints);
  points.userData.volumePoints = volumePoints;
  points.userData.setDistribution = (mode, surfaceDensity, volumeDensity) => {
    const previous = points.userData.distribution;
    if (previous?.mode === mode && previous.surfaceDensity === surfaceDensity && previous.volumeDensity === volumeDensity) return;
    const surface = mode === 'volume' ? 0 : Math.max(0, Math.min(count, surfaceDensity));
    const volume = mode === 'surface' ? 0 : Math.max(0, Math.min(volumeCount, volumeDensity));
    geometry.setDrawRange(0, surface);
    volumeGeometry.setDrawRange(count, volume);
    points.userData.distribution = { mode, surface, volume, surfaceDensity, volumeDensity };
    if (points.userData.fluid) {
      points.userData.fluid.sourceMode = mode === 'volume' ? 1 : mode === 'both' ? 2 : 0;
      if (previous && previous.mode !== mode) points.userData.fluid.reset();
    }
  };
  points.userData.setDistribution('surface', 8000, 8000);
  return points;
}
