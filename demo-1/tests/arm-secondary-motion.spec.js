import { test, expect } from '@playwright/test';

test('a paused recorded pose gets additive arm inertia through toss, mesh mode, disable, seek, and scene changes', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?scene=palm-feather');
  await page.waitForFunction(() => window.__bodyField?.getState().demoScene.id === 'palm-feather');
  await page.locator('#play').click();
  await page.locator('#motion-seek').evaluate(input => {
    input.value = 2; input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.locator('#mesh-toggle').click();
  await page.locator('#preview-palm-toss').click();
  await page.waitForFunction(() => window.__bodyField.getState().armSecondaryMotion.arms.every(arm => arm.angle > .1));
  const state = await page.evaluate(() => window.__bodyField.getState());
  expect(state.playing).toBe(false);
  expect(state.renderMode).toBe('mesh');
  expect(state.demoScene.height).toBeGreaterThan(1.1);
  for (const arm of state.armSecondaryMotion.arms) {
    expect(arm.angle).toBeLessThanOrEqual(state.demoScene.parameters.armLimit + .001);
    expect(arm.quaternion).not.toEqual(arm.recordedQuaternion);
    expect(arm.quaternion.every(Number.isFinite)).toBe(true);
  }
  await page.locator('#mesh-toggle').click();
  await page.waitForFunction(() => window.__bodyField.getState().renderMode === 'particles'
    && window.__bodyField.getState().armSecondaryMotion.arms.some(arm => arm.angle > .1));
  expect((await page.evaluate(() => window.__bodyField.measureFluid(100))).finite).toBe(true);
  await page.locator('#scene-armInertia').evaluate(input => {
    input.value = 0; input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForFunction(() => window.__bodyField.getState().armSecondaryMotion.arms.every(arm => arm.angle === 0));
  for (const arm of (await page.evaluate(() => window.__bodyField.getState())).armSecondaryMotion.arms)
    expect(arm.quaternion).toEqual(arm.recordedQuaternion);
  await page.locator('#scene-armInertia').evaluate(input => {
    input.value = 1; input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.locator('#reset-palm-scene').click();
  await page.locator('#motion-seek').evaluate(input => {
    input.value = 8; input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect.poll(() => page.evaluate(() => window.__bodyField.getState().armSecondaryMotion.arms.every(arm => arm.angle < .001))).toBe(true);
  await page.locator('#scene-choice').selectOption('field');
  await page.waitForFunction(() => !window.__bodyField.getState().armSecondaryMotion.enabled);
  for (const arm of (await page.evaluate(() => window.__bodyField.getState())).armSecondaryMotion.arms)
    expect(arm.quaternion).toEqual(arm.recordedQuaternion);
  expect(errors).toEqual([]);
});
