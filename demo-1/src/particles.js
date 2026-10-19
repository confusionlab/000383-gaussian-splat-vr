import * as THREE from 'three';

// Stratified-in-area random samples retain UVs and blended skeletal influences.
// The sampled vertices are skinned on the GPU, rather than resampled each frame.
export function createSurfaceParticles(mesh, count = 80000) {
  const source = mesh.geometry;
  const pos = source.attributes.position;
  const norm = source.attributes.normal;
  const uv = source.attributes.uv;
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
  geometry.setDrawRange(0, 48000);
  mesh.skeleton.computeBoneTexture();
  const material = new THREE.ShaderMaterial({
    defines: { USE_SKINNING: '' },
    uniforms: {
      boneTexture: { value: mesh.skeleton.boneTexture },
      bindMatrix: { value: mesh.bindMatrix },
      bindMatrixInverse: { value: mesh.bindMatrixInverse },
      uMap: { value: mesh.material.map },
      uSize: { value: 1 },
      uPixelRatio: { value: 1 },
      uViewportHeight: { value: 900 },
      uTint: { value: new THREE.Color('#e5eee7') },
      uNatural: { value: 0 },
    },
    vertexShader: `
      #include <common>
      #include <skinning_pars_vertex>
      attribute float aSeed;
      uniform float uSize;
      uniform float uPixelRatio;
      uniform float uViewportHeight;
      varying vec2 vUv;
      varying float vLight;
      varying float vSeed;
      void main() {
        vUv = uv;
        vSeed = aSeed;
        #include <skinbase_vertex>
        vec3 objectNormal = normal;
        #include <skinnormal_vertex>
        vec3 transformed = position;
        #include <skinning_vertex>
        vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        vec3 n = normalize(mat3(modelMatrix) * objectNormal);
        vLight = 0.32 + 0.55 * max(dot(n, normalize(vec3(-0.6, 1.0, 1.2))), 0.0)
          + 0.28 * pow(1.0 - abs(dot(normalize(normalMatrix * objectNormal), normalize(-mvPosition.xyz))), 2.0);
        // Perspective sizing also responds to each XR eye's projection matrix.
        gl_PointSize = clamp(uSize * (0.006 + aSeed * 0.002) * uViewportHeight
          * projectionMatrix[1][1] / max(-mvPosition.z, 0.1), 1.0, 36.0 * uPixelRatio);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform vec3 uTint;
      uniform float uNatural;
      varying vec2 vUv;
      varying float vLight;
      varying float vSeed;
      void main() {
        vec2 d = (gl_PointCoord - 0.5) * 2.0;
        float radius = dot(d, d);
        if (radius > 1.0) discard;
        float gaussian = exp(-radius * 3.6) * smoothstep(1.0, 0.65, radius);
        vec3 surface = texture2D(uMap, vUv).rgb;
        vec3 pigment = mix(uTint * (0.72 + 0.28 * surface), surface, uNatural);
        gl_FragColor = vec4(pigment * vLight * (0.85 + vSeed * 0.3), gaussian * 0.88);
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
  // Mesh-local coordinates and bind matrices stay exactly aligned with the rig.
  points.matrixAutoUpdate = false;
  points.matrix.copy(mesh.matrix);
  mesh.parent.add(points);
  mesh.visible = false;
  return points;
}
