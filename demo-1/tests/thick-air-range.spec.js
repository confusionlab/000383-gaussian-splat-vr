import { test, expect } from '@playwright/test';
import { installPortalXR } from './fixtures/portal-xr.js';

test('cached Feather defaults adopt flexible bending in normal air while custom values and other scenes stay independent', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(() => {
    if (!localStorage.getItem('wind-flex-fixture')) {
      localStorage.setItem('body-field-demo-1:scene-parameters:v1', JSON.stringify({ defaultsVersion: 10, airDrag: 15, windBend: 4,
        armSpring: 1.1, armDamping: 1.4, bodySpring: 1.8, bodyDamping: 1.4, bodySquash: .5, bodySquashLimit: 12, armLimit: 28, bodySway: 1, bodySwayLimit: .22, captureRadius: .51, cameraDistance: 4 }));
      localStorage.setItem('body-field-demo-1:portal-parameters:v1', JSON.stringify({ cameraDistance: 1 }));
      localStorage.setItem('wind-flex-fixture', 'true');
    }
  });
  await page.goto('/?scene=palm-feather');
  await page.waitForFunction(() => {
    const s = window.__bodyField?.getState();
    return s?.demoScene.id === 'palm-feather' && s.demoScene.parameters.windBend === 2 && s.fluid.sceneResponse?.bodyDamping === 1.4;
  });
  const state = await page.evaluate(() => window.__bodyField.getState());
  expect(state.demoScene.parameters).toMatchObject({ airDrag: 0, windBend: 2, armDamping: 1.4, bodyDamping: 1.4,
    armSpring: .9, bodySpring: 1.4, bodySquash: .5, bodySquashLimit: 12, cameraDistance: 4, captureRadius: .51 });
  expect(state.fluid.sceneResponse).toMatchObject({ airDrag: 0, bodyDamping: 1.4 });
  await expect(page.locator('#scene-airDrag')).toHaveCount(0);
  await page.locator('#scene-windBend').evaluate(input => { input.value = 3.5; input.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.locator('#scene-cameraDistance').evaluate(input => { input.value = 1.25; input.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.reload();
  await page.waitForFunction(() => window.__bodyField?.getState().demoScene.parameters.windBend === 3.5);
  expect((await page.evaluate(() => window.__bodyField.getState())).demoScene.parameters.cameraDistance).toBe(1.25);
  await page.locator('#scene-choice').selectOption('field');
  await page.waitForFunction(() => {
    const s = window.__bodyField.getState();
    return s.demoScene.id === 'field' && s.fluid.sceneResponse.bodyDamping === .52;
  });
  expect((await page.evaluate(() => window.__bodyField.getState())).fluid.sceneResponse.bodyDamping).toBe(.52);
  await page.locator('#scene-choice').selectOption('palm-portal');
  expect((await page.evaluate(() => window.__bodyField.getState())).demoScene.parameters.cameraDistance).toBe(4);
  // A deliberate one-metre choice after migration remains a custom setting.
  for (const selector of ['#scene-cameraDistance', '#portal-cameraDistance'])
    await page.locator(selector).evaluate(input => { input.value = 1; input.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.locator('#scene-windBend').evaluate(input => { input.value = 2; input.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.reload();
  await page.waitForFunction(() => window.__bodyField?.getState().demoScene.id === 'palm-feather');
  expect((await page.evaluate(() => window.__bodyField.getState())).demoScene.parameters.cameraDistance).toBe(1);
  expect((await page.evaluate(() => window.__bodyField.getState())).demoScene.parameters.windBend).toBe(2);
  await page.locator('#scene-choice').selectOption('palm-portal');
  expect((await page.evaluate(() => window.__bodyField.getState())).demoScene.parameters.cameraDistance).toBe(1);
  expect(errors).toEqual([]);
});

test('Feather toss keeps its upward momentum with wind flexibility enabled', async ({ page }) => {
  await page.goto('/?scene=palm-feather');
  await page.waitForFunction(() => window.__bodyField?.getState().demoScene.parameters.windBend === 2);
  await page.locator('#play').click();
  const parameters = await page.evaluate(() => window.__bodyField.getState().demoScene.parameters);
  const launch = Math.min(parameters.tossThreshold * parameters.tossGain, parameters.maxLaunch);
  const minimumPeak = 1.1 + launch * launch / (2 * parameters.gravity) - .05;
  await page.evaluate(() => document.getElementById('preview-palm-toss').click());
  await page.waitForFunction(minimumPeak => window.__bodyField.getState().demoScene.height > minimumPeak,
    minimumPeak, { timeout: 5000 });
  expect((await page.evaluate(() => window.__bodyField.measureFluid(256))).finite).toBe(true);
  expect((await page.evaluate(() => window.__bodyField.getState())).fluid.sceneResponse).toMatchObject({ airDrag: 0, bodyDamping: 1.4 });
});

for (const id of ['palm-feather', 'palm-portal']) test(`${id} lands near the viewer's four metre ring in native XR`, async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await installPortalXR(page);
  await page.goto(`/?scene=${id}`);
  await page.waitForFunction(id => window.__bodyField?.getState().demoScene.id === id, id);
  await page.locator('#play').click(); await page.locator('#enter-vr').click();
  await page.waitForFunction(() => window.__bodyField.getState().xrPresenting);
  await page.evaluate(id => {
    window.palmTest.tracked = false;
    document.getElementById(id === 'palm-feather' ? 'preview-palm-toss' : 'preview-portal').click();
  }, id);
  await page.waitForFunction(() => {
    const s = window.__bodyField.getState(), range = s.demoScene.landingRange;
    return range.active && ['floor', 'ready'].includes(s.demoScene.mode) && Math.abs(range.distance - 4) < .18;
  }, null, { timeout: 20000 });
  const s = await page.evaluate(() => window.__bodyField.getState());
  const eye = s.palmInput.eye;
  expect(Math.abs(Math.hypot(s.root[0] - eye[0], s.root[2] - eye[2]) - 4)).toBeLessThan(.18);
  expect(s.demoScene.landingRange.target).toBe(4);
  expect((await page.evaluate(() => window.__bodyField.measureFluid(256))).finite).toBe(true);
  await page.screenshot({ path: test.info().outputPath(`${id}-landing-range.png`) });
  expect(errors).toEqual([]);
});

test('Feather main-particle body drag approaches a frozen target without overshoot on the GPU', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.route('**/__thick-air-qa', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Thick air QA</title>' }));
  await page.goto('/__thick-air-qa');
  const result = await page.evaluate(async () => {
    const THREE = await import('/node_modules/.vite/deps/three.js');
    const { ParticleFluid } = await import('/src/fluid.js');
    const { PALM_DEFAULTS } = await import('/src/palm-scene.js');
    const geometry = new THREE.BufferGeometry(); geometry.userData.surfaceCapacity = 1;
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 0], 3));
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0, 0, 0, 0], 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0], 4));
    geometry.setAttribute('aSeed', new THREE.Float32BufferAttribute([.5], 1));
    const bone = new THREE.DataTexture(new Float32Array(new THREE.Matrix4().elements), 4, 1, THREE.RGBAFormat, THREE.FloatType); bone.needsUpdate = true;
    const uniforms = { boneTexture: { value: bone }, bindMatrix: { value: new THREE.Matrix4() },
      bindMatrixInverse: { value: new THREE.Matrix4() }, uSimPositions: { value: null }, uUseFluid: { value: false } };
    const renderer = new THREE.WebGLRenderer(); renderer.setSize(16, 16);
    const world = new THREE.Matrix4(), fluid = new ParticleFluid(renderer, { matrixWorld: world }, geometry, { uniforms });
    fluid.setParameters({ bodyDrag: 200, flow: 0, pointerStrength: 0 }); fluid.setFeather(PALM_DEFAULTS);
    fluid.update(0); world.makeTranslation(1, 0, 0);
    const samples = [], pixel = new Float32Array(4);
    for (let i = 0; i < 600; i++) {
      fluid.update(1 / 120);
      renderer.readRenderTargetPixels(fluid.gpu.getCurrentRenderTarget(fluid.position), 0, 0, 1, 1, pixel);
      samples.push(pixel[0]);
    }
    fluid.dispose(); renderer.dispose(); bone.dispose(); geometry.dispose(); return samples;
  });
  expect(Math.max(...result)).toBeLessThanOrEqual(1.0001);
  expect(result.at(-1)).toBeGreaterThan(.99);
  for (let i = 1; i < result.length; i++) expect(result[i]).toBeGreaterThanOrEqual(result[i - 1] - .00001);
  expect(errors).toEqual([]);
});
