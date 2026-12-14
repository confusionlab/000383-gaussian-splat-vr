import { test, expect } from '@playwright/test';

test('mesh hands default globally; opacity and generation persist across scenes, presets, and reloads', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/'); await page.waitForFunction(() => window.__bodyField?.getState().ready);
  const overlay = () => page.evaluate(() => window.__bodyField.getState().gestureInput.overlay);
  expect((await overlay()).style).toBe('mesh');
  expect((await overlay()).opacity).toBe(.1);
  expect((await overlay()).parameters).toMatchObject({ meshOpacity: 10, opacity: 100, density: 2200, trailOpacity: 100, trailRate: 0, trailLifetime: 2.4 });
  await expect(page.locator('#hand-forearmLength, #hand-forearmDensity, #hand-forearmFade')).toHaveCount(0);
  await page.locator('#hand-appearance summary').click();
  await page.locator('#hand-render-style').selectOption('mesh');
  await expect(page.locator('#hand-particle-fields')).toBeHidden();
  await expect(page.locator('#hand-meshOpacity')).toBeVisible();
  await expect(page.locator('#hand-trailRate')).toBeVisible();
  await page.locator('#hand-meshOpacity').evaluate(input => { input.value = 25; input.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.locator('#hand-trailRate').evaluate(input => { input.value = 1000; input.dispatchEvent(new Event('input', { bubbles: true })); });
  expect((await overlay()).opacity).toBe(.25);
  await page.locator('#scene-choice').selectOption('palm-feather');
  expect((await overlay()).style).toBe('mesh');
  await page.locator('#scene-choice').selectOption('field');
  expect((await overlay()).style).toBe('mesh');
  await page.locator('#hand-render-style').selectOption('particles');
  await page.locator('#hand-density').evaluate(input => {
    input.value = 3600; input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.locator('#hand-opacity').evaluate(input => {
    input.value = 80; input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.locator('#preset-new').click(); await page.locator('#preset-name').fill('Dancer only');
  await page.getByRole('button', { name: 'Save new preset', exact: true }).click();
  const preset = await page.locator('#preset-choice').inputValue();
  await page.locator('#hand-density').evaluate(input => {
    input.value = 1400; input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.locator('#preset-choice').selectOption(preset);
  await expect(page.locator('#preset-status')).toHaveText('Applied Dancer only.');
  expect((await overlay()).parameters.density).toBe(1400);
  await page.reload(); await page.waitForFunction(() => window.__bodyField?.getState().ready);
  expect((await overlay()).parameters).toMatchObject({ style: 'particles', density: 1400, opacity: 80, meshOpacity: 25, trailRate: 1000 });
  await page.locator('#hand-appearance summary').click();
  await page.locator('#reset-hand-appearance').click();
  expect((await overlay()).parameters).toMatchObject({ style: 'mesh', meshOpacity: 10, density: 2200, opacity: 100, trailOpacity: 100, trailRate: 0, trailLifetime: 2.4 });
  expect((await overlay()).opacity).toBe(.1);
  expect(errors).toEqual([]);
});

test('particle hands render at full default opacity with bounded coverage when surface dots overlap', async ({ page }) => {
  await page.route('**/__hand-particle-qa', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Hand dot QA</title>' }));
  await page.goto('/__hand-particle-qa');
  const result = await page.evaluate(async () => {
    const THREE = await import('/node_modules/.vite/deps/three.js');
    const { HandParticleField, HAND_DEFAULTS } = await import('/src/hand-particles.js');
    const renderer = new THREE.WebGLRenderer({ stencil: true }); renderer.setSize(64, 64);
    const target = new THREE.WebGLRenderTarget(64, 64, { type: THREE.FloatType, stencilBuffer: true });
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(45, 1, .05, 10); camera.position.z = .5;
    const geometry = new THREE.PlaneGeometry(.3, .3);
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(16), 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
    const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
    const bone = new THREE.Bone(); bone.name = 'wrist'; mesh.add(bone); mesh.bind(new THREE.Skeleton([bone]));
    scene.add(mesh); scene.updateMatrixWorld(true); mesh.visible = false;
    const field = new HandParticleField(scene, { ...HAND_DEFAULTS, style: 'particles', scatter: 0, dotSize: 4 });
    field.addHand('right', mesh); field.update(new Set(['right']), 1, .02);
    renderer.setClearColor(0, 0); renderer.setRenderTarget(target); renderer.render(scene, camera);
    const pixels = new Float32Array(64 * 64 * 4); renderer.readRenderTargetPixels(target, 0, 0, 64, 64, pixels);
    let maximum = 0, covered = 0;
    for (let i = 3; i < pixels.length; i += 4) { maximum = Math.max(maximum, pixels[i]); if (pixels[i] > .001) covered++; }
    renderer.dispose(); target.dispose();
    return { maximum, covered };
  });
  expect(result.covered).toBeGreaterThan(500);
  expect(result.maximum).toBeGreaterThan(.8);
  expect(result.maximum).toBeLessThanOrEqual(1.000001);
});


for (const fixture of [{ version: 1, visibility: 0 }, { version: 2, visibility: 0 }, { version: 2, visibility: 1 }]) test(`v${fixture.version} visibility ${fixture.visibility} upgrades to mesh with no generation and preserves later edits`, async ({ page }) => {
  await page.addInitScript(({ version, visibility }) => {
    if (!localStorage.getItem('hand-upgrade-fixture')) {
      localStorage.setItem(`body-field-demo-1:hand-appearance:v${version}`, JSON.stringify({
        style: 'particles', opacity: visibility === 1 ? 80 : 5, density: 3100, trailRate: 4200,
        trailOpacity: 4, trailLifetime: 1.35, forearmLength: .4, visibilityDefaultsVersion: visibility,
      }));
      localStorage.setItem('hand-upgrade-fixture', '1');
    }
  }, fixture);
  await page.goto('/'); await page.waitForFunction(() => window.__bodyField?.getState().ready);
  const parameters = () => page.evaluate(() => window.__bodyField.getState().gestureInput.overlay.parameters);
  expect(await parameters()).toMatchObject({ style: 'mesh', meshOpacity: 10, opacity: fixture.visibility === 1 ? 80 : 100, density: 3100, trailRate: 0 });
  expect(await parameters()).not.toHaveProperty('forearmLength');
  await page.locator('#hand-appearance summary').click();
  await page.locator('#hand-meshOpacity').evaluate(input => { input.value = 35; input.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.locator('#hand-trailRate').evaluate(input => { input.value = 800; input.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.locator('#hand-render-style').selectOption('particles');
  await page.locator('#hand-opacity').evaluate(input => {
    input.value = 5; input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.locator('#hand-trailOpacity').evaluate(input => {
    input.value = 25; input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.reload(); await page.waitForFunction(() => window.__bodyField?.getState().ready);
  expect(await parameters()).toMatchObject({ style: 'particles', meshOpacity: 35, opacity: 5, density: 3100, trailRate: 800, trailOpacity: 25 });
});
