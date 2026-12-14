import { test, expect } from '@playwright/test';

test('GPU particle targets squash and shear above a fixed foot pivot for surface and volume dots', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.route('**/__body-spring-qa', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Body spring QA</title>' }));
  await page.goto('/__body-spring-qa');
  const result = await page.evaluate(async () => {
    const THREE = await import('/node_modules/.vite/deps/three.js');
    const { ParticleFluid } = await import('/src/fluid.js');
    const { bodyDeformationUniforms, setBodyDeformation } = await import('/src/body-secondary-motion.js');
    const geometry = new THREE.BufferGeometry();
    geometry.userData.surfaceCapacity = 3; geometry.userData.volumeCapacity = 1;
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([.1, 0, 0, .1, .9, 0, 0, 1.75, 0, 0, 1.4, 0], 3));
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(16), 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: 4 }, () => [1, 0, 0, 0]).flat(), 4));
    geometry.setAttribute('aSeed', new THREE.Float32BufferAttribute([.1, .3, .5, .7], 1));
    const bones = new THREE.DataTexture(new Float32Array(new THREE.Matrix4().elements), 4, 1, THREE.RGBAFormat, THREE.FloatType);
    bones.needsUpdate = true;
    const uniforms = { ...bodyDeformationUniforms(), boneTexture: { value: bones }, bindMatrix: { value: new THREE.Matrix4() },
      bindMatrixInverse: { value: new THREE.Matrix4() }, uSimPositions: { value: null }, uUseFluid: { value: false } };
    const renderer = new THREE.WebGLRenderer(); renderer.setSize(32, 32);
    const fluid = new ParticleFluid(renderer, { matrixWorld: new THREE.Matrix4() }, geometry, { uniforms });
    fluid.setParameters({ flow: 0, bodyDrag: 0 });
    const read = () => {
      fluid.reset(); fluid.update(0);
      const target = new Float32Array(16), main = new Float32Array(16);
      renderer.readRenderTargetPixels(fluid.targets[fluid.targetIndex], 0, 0, 2, 2, target);
      renderer.readRenderTargetPixels(fluid.gpu.getCurrentRenderTarget(fluid.position), 0, 0, 2, 2, main);
      return { target: [...target], main: [...main] };
    };
    const baseline = read();
    setBodyDeformation(uniforms, { enabled: true, pivot: [0, 0, 0], height: 1.75, squash: .15, sway: [-.16, .08] });
    const deformed = read(); setBodyDeformation(uniforms, null); const restored = read();
    fluid.dispose(); renderer.dispose(); bones.dispose(); geometry.dispose();
    return { baseline, deformed, restored };
  });
  const { baseline, deformed, restored } = result;
  expect(deformed.target.slice(0, 3)).toEqual(baseline.target.slice(0, 3));
  expect(deformed.target[9]).toBeCloseTo(1.75 * .85, 5);
  expect(deformed.target[8]).toBeCloseTo(-.16, 5); expect(deformed.target[10]).toBeCloseTo(.08, 5);
  expect(deformed.target[13]).toBeCloseTo(1.4 * .85, 5); expect(deformed.target[12]).toBeLessThan(-.09);
  expect(deformed.main).toEqual(deformed.target); expect(restored.target).toEqual(baseline.target);
  expect(errors).toEqual([]);
});

test('paused Palm scene previews particle squash, can disable it, and persists its independent controls', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?scene=palm-feather');
  await page.waitForFunction(() => window.__bodyField?.getState().demoScene.id === 'palm-feather');
  await page.locator('#play').click();
  await page.locator('[data-interaction="orbit"]').click();
  await page.mouse.move(600, 400); await page.mouse.wheel(0, 1500); await page.waitForTimeout(200);
  await page.locator('#preview-palm-toss').click();
  await page.waitForFunction(() => window.__bodyField.getState().bodySecondaryMotion.squash > .005);
  const moving = await page.evaluate(() => window.__bodyField.getState());
  expect(moving.playing).toBe(false); expect(moving.bodySecondaryMotion.enabled).toBe(true);
  expect(moving.bodySecondaryMotion.squash).toBeLessThanOrEqual(moving.demoScene.parameters.bodySquashLimit / 100);
  expect(await page.evaluate(() => window.__bodyField.measureFluid(100).finite)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('particle-lift-squash.png') });
  const set = (id, value) => page.locator(`#scene-${id}`).evaluate((input, value) => {
    input.value = value; input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
  await set('bodySquash', 0); await set('bodySway', 0);
  await page.waitForFunction(() => {
    const body = window.__bodyField.getState().bodySecondaryMotion;
    return body.squash === 0 && body.sway.every(value => value === 0);
  });
  await set('bodySquash', 1.35); await set('bodySway', .8); await set('bodyDamping', .62);
  await page.reload(); await page.waitForFunction(() => window.__bodyField?.getState().ready);
  expect((await page.evaluate(() => window.__bodyField.getState())).demoScene.parameters)
    .toMatchObject({ bodySquash: 1.35, bodySway: .8, bodyDamping: .62 });
  await page.locator('#scene-choice').selectOption('field');
  await page.waitForFunction(() => !window.__bodyField.getState().bodySecondaryMotion.enabled);
  expect(errors).toEqual([]);
});
