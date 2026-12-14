import { test, expect } from '@playwright/test';

test('GPU screen-space coverage, visible movement and limits are uniform at different model depths', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.route('**/__screen-force-qa', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Screen force QA</title>' }));
  await page.goto('/__screen-force-qa');
  const results = await page.evaluate(async () => {
    const THREE = await import('/node_modules/.vite/deps/three.js');
    const { ParticleFluid } = await import('/src/fluid.js');
    const { ParticleTrails } = await import('/src/trails.js');
    const reference = 2.3;
    const depths = [.75, 2.3, 7];
    const offsets = [0, .2, .6];
    const positions = depths.flatMap(depth => offsets.flatMap(offset => [0, offset * depth / reference, -depth]));
    const count = positions.length / 3;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
    geometry.setAttribute('aSeed', new THREE.Float32BufferAttribute(new Float32Array(count).fill(.5), 1));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
    geometry.setAttribute('aSurfaceColor', new THREE.Float32BufferAttribute(new Float32Array(count * 3).fill(1), 3));
    const bones = new THREE.DataTexture(new Float32Array(new THREE.Matrix4().elements), 4, 1, THREE.RGBAFormat, THREE.FloatType);
    bones.needsUpdate = true;
    const material = { uniforms: { boneTexture: { value: bones }, bindMatrix: { value: new THREE.Matrix4() },
      bindMatrixInverse: { value: new THREE.Matrix4() }, uSimPositions: { value: null }, uUseFluid: { value: false },
      uPixelRatio: { value: 1 }, uViewportHeight: { value: 32 }, uTint: { value: new THREE.Color('white') },
      uNatural: { value: 0 }, uMap: { value: null } } };
    const renderer = new THREE.WebGLRenderer();
    renderer.setSize(32, 32);
    const fluid = new ParticleFluid(renderer, { matrixWorld: new THREE.Matrix4() }, geometry, material);
    fluid.setParameters({ flow: 0, returnStrength: 0, drag: 0, bodyDrag: 0, inertia: 1.6, pointerStrength: 22, pointerRadius: .3 });
    const brush = fluid.brushes[0];
    brush.active = true;
    brush.start.set(-.1, 0, -reference); brush.end.set(.1, 0, -reference);
    brush.velocity.set(1, 0, 0); brush.direction.set(0, 0, -1);
    brush.projection.set(0, 0, 0, reference); brush.data.set(Math.sqrt(3), 1, 1, 2);
    const read = () => {
      const p = new Float32Array(fluid.size * fluid.size * 4), v = new Float32Array(p.length);
      renderer.readRenderTargetPixels(fluid.gpu.getCurrentRenderTarget(fluid.position), 0, 0, fluid.size, fluid.size, p);
      renderer.readRenderTargetPixels(fluid.gpu.getCurrentRenderTarget(fluid.velocity), 0, 0, fluid.size, fluid.size, v);
      return depths.map((depth, group) => offsets.map((offset, sample) => {
        const i = (group * offsets.length + sample) * 4;
        return { depth, offset, movement: p[i] / depth, speed: v[i] / depth };
      }));
    };
    fluid.update(1 / 120);
    const initial = read();
    for (let i = 0; i < 59; i++) fluid.update(1 / 120);
    const sustained = read();
    fluid.setParameters({ pointerStrength: 10000, pointerRadius: 1 });
    fluid.reset(); fluid.update(1 / 120);
    const speedLimit = read();
    for (let i = 0; i < 149; i++) fluid.update(1 / 120);
    const displacementLimit = read();
    fluid.setParameters({ pointerStrength: 22, pointerRadius: .3 }); fluid.update(0);
    const trails = new ParticleTrails(renderer, fluid, geometry, material);
    // Execute the actual trailVelocity helper at a fixed seed, independently
    // of random birth slots, to compare force, coasting caps and sleep by depth.
    const trailShader = trails.velocity.material;
    const uniforms = { ...trailShader.uniforms, uProbePosition: { value: new THREE.Vector3() },
      uProbeVelocity: { value: new THREE.Vector3() } };
    uniforms.uDelta.value = 1 / 120;
    const probeMaterial = new THREE.ShaderMaterial({ uniforms, defines: { ...trailShader.defines },
      vertexShader: 'void main() { gl_Position = vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 uProbePosition; uniform vec3 uProbeVelocity;\n'
        + trailShader.fragmentShader.slice(0, trailShader.fragmentShader.indexOf('void main()'))
        + 'void main() { gl_FragColor = vec4(trailVelocity(vec2(0.5), uProbePosition, uProbeVelocity), 1.0); }',
    });
    const probeGeometry = new THREE.PlaneGeometry(2, 2);
    const probeScene = new THREE.Scene(); probeScene.add(new THREE.Mesh(probeGeometry, probeMaterial));
    const probeTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType });
    const probe = (forces, initialSpeed) => {
      uniforms.uHasForces.value = forces; uniforms.uDrag.value = forces ? 0 : 2;
      return depths.map(depth => offsets.map(offset => {
        uniforms.uProbePosition.value.set(0, offset * depth / reference, -depth);
        uniforms.uProbeVelocity.value.set(initialSpeed * depth / reference, 0, 0);
        renderer.setRenderTarget(probeTarget); renderer.render(probeScene, new THREE.Camera());
        const output = new Float32Array(4);
        renderer.readRenderTargetPixels(probeTarget, 0, 0, 1, 1, output);
        return { depth, offset, speed: output[0] / depth, movement: 0 };
      }));
    };
    const trailPush = probe(1, 0), trailCoast = probe(0, 20), trailSleep = probe(0, .0001);
    renderer.setRenderTarget(null);
    probeMaterial.dispose(); probeGeometry.dispose(); probeTarget.dispose(); trails.dispose();
    fluid.dispose(); geometry.dispose(); bones.dispose(); renderer.dispose();
    return { initial, sustained, speedLimit, displacementLimit, trailPush, trailCoast, trailSleep };
  });
  for (const phase of Object.values(results)) {
    for (const group of phase.slice(1)) {
      group.forEach((sample, index) => {
        expect(sample.movement).toBeCloseTo(phase[0][index].movement, 4);
        expect(sample.speed).toBeCloseTo(phase[0][index].speed, 4);
      });
    }
  }
  for (const group of results.initial) {
    expect(group[0].speed).toBeGreaterThan(group[1].speed);
    expect(group[1].speed).toBeGreaterThan(0);
    expect(group[2].speed).toBe(0); // Same visible coverage boundary at every depth.
  }
  expect(results.speedLimit[0][0].speed).toBeCloseTo(10 / 2.3, 4);
  expect(results.displacementLimit[0][0].movement).toBeCloseTo(2.5 / 2.3, 4);
  expect(results.trailPush[0][0].speed).toBeGreaterThan(0);
  expect(results.trailPush[0][2].speed).toBe(0);
  expect(results.trailCoast[0][0].speed).toBeCloseTo(10 / 2.3, 4);
  expect(results.trailSleep[0][0].speed).toBe(0);
  expect(errors).toEqual([]);
});
