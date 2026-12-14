import { test, expect } from '@playwright/test';
import { installPortalXR } from './fixtures/portal-xr.js';

const state = page => page.evaluate(() => window.__bodyField.getState());
async function marker(page) {
  await expect(page.locator('#mouse-palm-target')).toBeVisible();
  const box = await page.locator('#mouse-palm-target').boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
async function stroke(page, start, end, steps, delay = 16) {
  const samples = [];
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(start.x + (end.x - start.x) * i / steps, start.y + (end.y - start.y) * i / steps);
    await page.waitForTimeout(delay); samples.push(await state(page));
  }
  return samples;
}

test('combined mouse scene pushes, lifts/throws, and squashes with live trails and a solid floor', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?scene=palm-combined');
  await page.waitForFunction(() => window.__bodyField?.getState().demoScene.id === 'palm-combined');
  await page.locator('#play').click();
  await expect(page.locator('#palm-scene-controls')).toBeVisible();
  await expect(page.locator('#portal-scene-controls')).toBeVisible();
  await expect(page.locator('#motion-choice')).toBeDisabled();
  expect((await state(page)).animation.id).toBe('gJB_sBM_cAll_d08_mJB1_ch01');
  expect((await state(page)).demoScene.parameters).toMatchObject({ windBend: 2, airDrag: 0, cameraDistance: 4 });
  const wave = await stroke(page, { x: 500, y: 380 }, { x: 780, y: 380 }, 12);
  expect(wave.some(s => s.fluid.brushes.some(brush => brush.active))).toBe(true);
  expect(wave.every(s => s.demoScene.interaction === 'force')).toBe(true);
  expect((await page.evaluate(() => window.__bodyField.measureFluid(4096))).maxSpeed).toBeGreaterThan(.01);

  await page.locator('#combined-mouse-gesture').selectOption('lift');
  const feet = await marker(page); await page.mouse.move(feet.x, feet.y); await page.mouse.down();
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.mode === 'supported');
  await page.waitForTimeout(180);
  const lifted = await stroke(page, feet, { x: feet.x + 45, y: feet.y - 110 }, 10, 0);
  expect(lifted.every(s => !s.fluid.brushes.some(brush => brush.active))).toBe(true);
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.tosses === 1);
  const thrown = await state(page);
  expect(thrown.demoScene.velocity).toBeGreaterThan(0);
  expect(thrown.demoScene.horizontalVelocity[0]).toBeGreaterThan(.2);
  await page.mouse.up();

  await page.locator('#reset-palm-scene').click();
  await page.locator('#combined-mouse-gesture').selectOption('portal');
  const head = await marker(page); await page.mouse.move(head.x, head.y); await page.mouse.down();
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.portal.support === 'mouse-palm');
  const pressed = await stroke(page, head, { x: head.x, y: head.y + 500 }, 35);
  expect(pressed.some(s => s.demoScene.interaction === 'portal' && s.demoScene.progress > .5)).toBe(true);
  expect(pressed.filter(s => s.demoScene.interaction === 'portal').every(s => !s.fluid.brushes.some(b => b.active))).toBe(true);
  await page.mouse.up();
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.transfers === 1);
  const arrived = await state(page);
  expect(arrived.demoScene.combined).toBe(true); expect(arrived.demoScene.interaction).not.toBe('portal');
  expect(arrived.trailsVisible).toBe(true);
  expect((await page.evaluate(() => window.__bodyField.measureFluid(1024))).finite).toBe(true);
  expect((await page.evaluate(() => window.__bodyField.measureTrails())).finite).toBe(true);
  await page.screenshot({ path: test.info().outputPath('combined-arrived.png') });
  expect(errors).toEqual([]);
});

test('native hands switch automatically from particle force to throw, portal, and a new catch', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await installPortalXR(page);
  await page.addInitScript(() => { window.palmTest.tracked = false; });
  await page.goto('/?scene=palm-combined');
  await page.waitForFunction(() => window.__bodyField?.getState().demoScene.id === 'palm-combined');
  await page.locator('#play').click(); await page.locator('#enter-vr').click();
  await page.waitForFunction(() => {
    const s = window.__bodyField.getState();
    return s.xrPresenting && s.floorControls.buttons.some(button => button.id === 'scene');
  });
  expect((await state(page)).floorControls.buttons.find(button => button.id === 'scene').label).toContain('Palm / Combined');
  const waves = await page.evaluate(async () => {
    Object.assign(window.palmTest, { tracked: true, up: false, y: 1.2, x: -.15 });
    const samples = [];
    for (let i = 0; i < 15; i++) {
      window.palmTest.x += .02; await new Promise(requestAnimationFrame);
      const s = window.__bodyField.getState(); samples.push({ force: s.fluid.brushes.some(b => b.active), interaction: s.demoScene.interaction });
    }
    return samples;
  });
  expect(waves.some(s => s.force)).toBe(true); expect(waves.every(s => s.interaction === 'force')).toBe(true);
  const aim = (up, at) => page.evaluate(({ up, at }) => {
    const s = window.__bodyField.getState(), [x, , z] = s.root, ratio = .5 / (2.3 - z);
    const height = at === 'feet' ? s.demoScene.palm.height : at === 'head'
      ? s.demoScene.portal.bodyHeight + s.demoScene.palm.height : at;
    Object.assign(window.palmTest, { up, tracked: true, motion: null, x: x * ratio, y: 1.6 + (height - 1.6) * ratio });
  }, { up, at });
  await aim(true, 'feet');
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.mode === 'supported');
  await page.waitForTimeout(180);
  await page.evaluate(() => { window.palmTest.motion = { y: window.palmTest.y, start: performance.now(), speed: .65, duration: .4 }; });
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.tosses === 1);
  expect((await state(page)).demoScene.velocity).toBeGreaterThan(0);
  await aim(false, 'head');
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.portal.support === 'right');
  const headHeight = (await state(page)).demoScene.portal.bodyHeight + (await state(page)).demoScene.palm.height;
  await aim(false, headHeight - .3);
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.interaction === 'portal');
  const height = (await state(page)).demoScene.bodyHeight;
  await aim(false, height * .5);
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.progress > .4);
  const gpu = await page.evaluate(() => window.__bodyField.measureFluid(4096));
  expect(gpu.finite).toBe(true); expect(gpu.minY).toBeGreaterThanOrEqual(.0119);
  expect(gpu.sourceSamples).toBeGreaterThan(100); expect(gpu.exitSamples).toBeGreaterThan(100);
  expect((await state(page)).fluid.brushes.every(b => !b.active)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('combined-native-portal.png') });
  await aim(false, 0);
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.transfers === 1);
  await page.evaluate(() => { window.palmTest.tracked = false; });
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.palm.velocity <= 0);
  await aim(true, 'feet');
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.mode === 'supported');
  expect((await state(page)).demoScene).toMatchObject({ interaction: 'lift', tosses: 1, transfers: 1 });
  expect((await page.evaluate(() => window.__bodyField.measureFluid(512))).finite).toBe(true);
  expect(errors).toEqual([]);
});

test('combined scene and mouse gesture persist in presets and can return to the original field', async ({ page }) => {
  await page.goto('/'); await page.waitForFunction(() => window.__bodyField?.getState().ready);
  const original = (await state(page)).animation.id;
  await page.locator('#scene-choice').selectOption('palm-combined');
  await expect(page.locator('#combined-scene-controls')).toBeVisible();
  await page.locator('#combined-mouse-gesture').selectOption('portal');
  await page.locator('#preset-new').click(); await page.locator('#preset-name').fill('All three hands');
  await page.getByRole('button', { name: 'Save new preset', exact: true }).click();
  const preset = await page.locator('#preset-choice').inputValue();
  await page.locator('#scene-choice').selectOption('field');
  await expect.poll(async () => (await state(page)).animation.id).toBe(original);
  await expect(page.locator('#combined-scene-controls')).toBeHidden();
  await page.locator('#preset-choice').selectOption(preset);
  await expect.poll(async () => (await state(page)).demoScene.id).toBe('palm-combined');
  await expect(page.locator('#combined-mouse-gesture')).toHaveValue('portal');
  await page.locator('#preset-default').click(); await page.reload();
  await page.waitForFunction(() => window.__bodyField?.getState().demoScene.id === 'palm-combined');
  await expect(page.locator('#combined-mouse-gesture')).toHaveValue('portal');
});
