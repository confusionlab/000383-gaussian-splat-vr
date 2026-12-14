import { test, expect } from '@playwright/test';
import { installPortalXR } from './fixtures/portal-xr.js';

const state = page => page.evaluate(() => window.__bodyField.getState());
const measure = page => page.evaluate(() => window.__bodyField.measureFluid(8192));

for (const saved of [{ riseHeight: .8 }, { riseHeight: 3.2, heightDefaultsVersion: 2 }]) {
test(`former default ${saved.riseHeight} m upgrades to 4.8 m and explicit lower heights remain saved`, async ({ page }) => {
  await page.addInitScript(saved => {
    if (!localStorage.getItem('rise-height-upgrade-fixture')) {
      localStorage.setItem('body-field-demo-1:portal-parameters:v1', JSON.stringify(saved));
      localStorage.setItem('rise-height-upgrade-fixture', 'true');
    }
  }, saved);
  await page.goto('/?scene=palm-portal');
  await page.waitForFunction(() => window.__bodyField?.getState().demoScene.id === 'palm-portal');
  expect((await state(page)).demoScene.parameters.riseHeight).toBe(4.8);
  await expect(page.locator('#portal-riseHeight')).toHaveAttribute('max', '12');
  await page.locator('#portal-riseHeight').evaluate(input => {
    input.value = .8; input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.reload();
  await page.waitForFunction(() => window.__bodyField?.getState().demoScene.id === 'palm-portal');
  expect((await state(page)).demoScene.parameters.riseHeight).toBe(.8);
});
}

test('fast launch eases near the saved soft height and descends naturally', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await installPortalXR(page);
  await page.addInitScript(() => localStorage.setItem('body-field-demo-1:portal-parameters:v1', JSON.stringify({ maxVelocity: .6, riseHeight: .35 })));
  await page.goto('/?scene=palm-portal');
  await page.waitForFunction(() => window.__bodyField?.getState().demoScene.id === 'palm-portal');
  expect((await state(page)).demoScene.parameters.riseHeight).toBe(.35);
  expect((await state(page)).demoScene.parameters).not.toHaveProperty('maxVelocity');
  await expect(page.locator('#portal-riseHeight')).toHaveValue('0.35');
  await page.locator('#play').click();
  await page.locator('#enter-vr').click();
  await page.waitForFunction(() => window.__bodyField.getState().xrPresenting && window.__bodyField.getState().demoScene.origin);
  const aim = fraction => page.evaluate(fraction => {
    const s = window.__bodyField.getState().demoScene;
    const ratio = .5 / (2.3 - s.origin[2]);
    Object.assign(window.palmTest, { tracked: true, up: false, x: s.origin[0] * ratio,
      y: 1.6 + (s.bodyHeight * fraction - 1.6) * ratio });
  }, fraction);
  await aim(1);
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.support === 'right');
  await aim(0);
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.mode === 'settling');
  expect((await state(page)).demoScene.launchSpeed).toBeGreaterThan(4);
  const heights = await page.evaluate(() => new Promise(resolve => {
    const samples = [];
    const read = () => {
      const s = window.__bodyField.getState().demoScene;
      samples.push(s.anchored ? s.exitLift : s.flightHeight);
      if (s.transfers && s.flightHeight === 0) resolve(samples); else requestAnimationFrame(read);
    };
    read();
  }));
  expect(Math.max(...heights)).toBeGreaterThan(.2);
  expect(Math.max(...heights)).toBeLessThan(.6);
  const gpu = await measure(page), trails = await page.evaluate(() => window.__bodyField.measureTrails());
  expect(gpu.finite && trails.finite).toBe(true);
  expect(gpu.minY).toBeGreaterThanOrEqual(.0119);
  expect(errors).toEqual([]);
});

test('portal preview conserves samples between two sides, collides with the floor, and hands off without stopping the dance', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/?scene=palm-portal');
  await page.waitForFunction(() => window.__bodyField?.getState().demoScene.id === 'palm-portal');
  expect((await state(page)).animation.id).toBe('gJB_sBM_cAll_d08_mJB1_ch01');
  await expect(page.locator('#motion-choice')).toBeDisabled();
  await expect(page.locator('#portal-scene-controls')).toBeVisible();
  const free = await state(page);
  expect(free.trailsVisible).toBe(true); expect(free.demoScene.anchored).toBe(false);
  expect(free.demoScene.offset).toEqual([0, 0, 0]);
  await page.waitForTimeout(450);
  const dancing = await state(page);
  expect(Math.hypot(dancing.root[0] - free.root[0], dancing.root[2] - free.root[2])).toBeGreaterThan(.002);
  await page.locator('#preview-portal').click();
  await page.waitForFunction(() => {
    const s = window.__bodyField.getState().demoScene;
    return s.progress > .4 && s.progress < .85;
  });
  const halfway = await state(page), gpu = await measure(page);
  expect(halfway.demoScene.anchored).toBe(true);
  await page.waitForTimeout(100);
  const held = await state(page);
  expect(held.root[0]).toBeCloseTo(halfway.root[0], 5); expect(held.root[2]).toBeCloseTo(halfway.root[2], 5);
  expect(gpu.finite).toBe(true); expect(gpu.minY).toBeGreaterThanOrEqual(.0119);
  expect(gpu.sourceSamples).toBeGreaterThan(100); expect(gpu.exitSamples).toBeGreaterThan(100);
  expect(gpu.sourceSamples + gpu.exitSamples).toBe(gpu.samples);
  expect(gpu.sourceBounds.maxY).toBeLessThan(halfway.demoScene.bodyHeight * .65);
  expect(halfway.demoScene.destination).not.toEqual(halfway.demoScene.origin);
  const trails = await page.evaluate(() => window.__bodyField.measureTrails());
  expect(trails.alive).toBeGreaterThan(100);
  expect(trails.finite).toBe(true);
  expect(trails.minY).toBeGreaterThanOrEqual(.0119);
  await page.screenshot({ path: test.info().outputPath('portal-halfway.png') });
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.transfers === 1);
  const arrived = await state(page);
  expect(arrived.demoScene.anchored).toBe(false);
  expect(arrived.demoScene.origin[0]).toBeCloseTo(arrived.root[0], 5);
  expect(arrived.demoScene.origin[2]).toBeCloseTo(arrived.root[2], 5);
  expect(arrived.demoScene.progress).toBe(0); expect(arrived.playing).toBe(true);
  expect((await measure(page)).minY).toBeGreaterThanOrEqual(.0119);
  await page.screenshot({ path: test.info().outputPath('portal-arrived.png') });
  await page.locator('#scene-choice').selectOption('field');
  await expect(page.locator('#motion-choice')).toBeEnabled();
  expect((await state(page)).trailsVisible).toBe(true);
  expect(errors).toEqual([]);
});

test('squash preview emits visible particles with main dots hidden and dance paused', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/?scene=palm-portal');
  await page.waitForFunction(() => window.__bodyField?.getState().demoScene.id === 'palm-portal');
  await page.locator('#play').click();
  await page.locator('#body-visibility').evaluate(input => {
    input.value = 0; input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.locator('#preview-portal').click();
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.progress > .45);
  const current = await state(page), trails = await page.evaluate(() => window.__bodyField.measureTrails());
  expect(current.playing).toBe(false);
  expect(current.mainDotsVisibility).toBe(0);
  expect(current.trailsVisible).toBe(true);
  expect(trails.alive).toBeGreaterThan(500);
  expect(trails.totalOpacity).toBeGreaterThan(0);
  expect(trails.minY).toBeGreaterThanOrEqual(.0119);
  expect(trails.finite).toBe(true);
  await page.screenshot({ path: test.info().outputPath('squash-trails-only.png') });
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.transfers === 1);
  expect((await page.evaluate(() => window.__bodyField.measureTrails())).minY).toBeGreaterThanOrEqual(.0119);
  expect(errors).toEqual([]);
});

test('native palm-down presses squash, palm-up is rejected, tracking loss holds, and the gesture repeats at the exit', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await installPortalXR(page);
  await page.goto('/?scene=palm-portal');
  await page.waitForFunction(() => window.__bodyField?.getState().demoScene.id === 'palm-portal');
  await page.locator('#play').click();
  await page.locator('#enter-vr').click();
  await page.waitForFunction(() => window.__bodyField.getState().xrPresenting && window.__bodyField.getState().demoScene.origin);
  const aim = async (fraction, up = false) => page.evaluate(({ fraction, up }) => {
    const s = window.__bodyField.getState().demoScene;
    // Wrist-to-knuckle interpolation puts the palm midpoint at local Z = 0.
    const ratio = .5 / (2.3 - s.origin[2]);
    Object.assign(window.palmTest, { tracked: true, motion: null, up,
      x: s.origin[0] * ratio, y: 1.6 + ((s.anchored ? s.bodyHeight : s.height) * fraction - 1.6) * ratio });
  }, { fraction, up });
  await aim(1, true);
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.debug.hands[0]?.up === 1);
  expect((await state(page)).demoScene.progress).toBe(0);
  await aim(1);
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.support === 'right');
  await aim(.5);
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.progress > .45);
  const partial = (await state(page)).demoScene;
  const gpu = await measure(page);
  expect(gpu.finite).toBe(true); expect(gpu.minY).toBeGreaterThanOrEqual(.0119);
  expect(gpu.exitSamples).toBeGreaterThan(0);
  await page.evaluate(() => { window.palmTest.tracked = false; });
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.mode === 'paused');
  expect((await state(page)).demoScene.progress).toBe(partial.progress);
  await aim(.5);
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.support === 'right');
  await aim(0);
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.transfers === 1);
  expect((await state(page)).demoScene.origin).toEqual(partial.destination);
  await aim(1);
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.support === 'right');
  await aim(.3);
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.progress > .65);
  expect((await measure(page)).minY).toBeGreaterThanOrEqual(.0119);
  await page.evaluate(() => window.palmTest.session.end());
  await page.waitForFunction(() => !window.__bodyField.getState().xrPresenting);
  expect((await state(page)).demoScene.progress).toBe(0);
  expect(errors).toEqual([]);
});

test('portal parameters and named presets remain independent of the feather scene', async ({ page }) => {
  await page.goto('/?scene=palm-portal');
  await page.waitForFunction(() => window.__bodyField?.getState().demoScene.id === 'palm-portal');
  await page.locator('#portal-splash').evaluate(input => { input.value = 2.1; input.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.locator('#preset-new').click(); await page.locator('#preset-name').fill('Portal splash');
  await page.getByRole('button', { name: 'Save new preset', exact: true }).click();
  const preset = await page.locator('#preset-choice').inputValue();
  await page.locator('#scene-choice').selectOption('palm-feather');
  expect((await state(page)).demoScene.parameters).not.toHaveProperty('splash');
  await page.reload(); await page.waitForFunction(() => window.__bodyField?.getState().ready);
  await page.locator('#preset-choice').selectOption(preset);
  await expect(page.locator('#preset-status')).toHaveText('Applied Portal splash.');
  expect((await state(page)).demoScene.parameters.splash).toBe(2.1);
  expect((await state(page)).demoScene.id).toBe('palm-portal');
});


test('a completed squash gives the rendered exit upward momentum and keeps it through handoff', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/?scene=palm-portal');
  await page.waitForFunction(() => window.__bodyField?.getState().demoScene.id === 'palm-portal');
  await page.locator('#play').click();
  await page.locator('#portal-gravity').evaluate(input => {
    input.value = .5; input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.locator('#portal-riseHeight').evaluate(input => {
    input.value = 3; input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.locator('#preview-portal').click();
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.mode === 'settling');
  const launched = await state(page), gpu = await measure(page);
  expect(launched.demoScene.launchSpeed).toBeGreaterThan(1);
  expect(launched.demoScene.exitVelocity).toBeGreaterThan(1);
  expect(gpu.finite).toBe(true); expect(gpu.meanVelocity[1]).toBeGreaterThan(.4);
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.transfers === 1);
  const flight = await state(page);
  expect(flight.demoScene.anchored).toBe(false); expect(flight.demoScene.velocity).toBeGreaterThan(.5);
  expect(flight.demoScene.flightHeight).toBeGreaterThan(.5);
  const after = await measure(page); expect(after.meanVelocity[1]).toBeGreaterThan(.3); expect(after.finite).toBe(true);
  await page.screenshot({ path: test.info().outputPath('portal-upward-launch.png') });
  expect(errors).toEqual([]);
});
