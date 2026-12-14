import { test, expect } from '@playwright/test';

test('shoe soles contact the fixed floor in every take, with recorded jumps still airborne', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await page.waitForFunction(() => window.__bodyField?.getState().ready);
  await page.locator('#play').click();
  const initial = await page.evaluate(() => window.__bodyField.getState());
  const seek = async time => {
    await page.locator('#motion-seek').evaluate((input, time) => {
      input.value = time;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }, time);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
  for (const option of initial.motionSelection.options) {
    await page.locator('#motion-choice').selectOption(option.id);
    await page.waitForFunction(id => window.__bodyField.getState().animation.id === id, option.id);
    await seek(0);
    const contact = await page.evaluate(() => window.__bodyField.measureGround());
    expect(contact.floorY).toBe(0);
    expect(contact.clearance).toBeGreaterThanOrEqual(0);
    expect(contact.clearance).toBeLessThan(0.005);
    const capture = await page.evaluate(async path => (await fetch(path)).json(), option.path);
    const jump = capture.source.validation.grounding.airborneClearance.findIndex(height => height > 0.2);
    if (jump >= 0) {
      await seek(jump / capture.source.fps);
      expect((await page.evaluate(() => window.__bodyField.measureGround())).clearance).toBeGreaterThan(0.15);
    }
    const current = await page.evaluate(() => window.__bodyField.getState());
    expect(current.camera).toEqual(initial.camera);
    expect(current.ground.origin).toEqual(initial.ground.origin);
  }
  await seek(0);
  await page.locator('#mesh-toggle').click();
  expect((await page.evaluate(() => window.__bodyField.measureGround())).clearance).toBeLessThan(0.005);
  await page.locator('#mesh-toggle').click();
  await page.locator('summary').filter({ hasText: /^Surface/ }).click();
  await page.locator('#body-distribution').selectOption('both');
  expect((await page.evaluate(() => window.__bodyField.measureGround())).clearance).toBeLessThan(0.005);
  expect(errors).toEqual([]);
});
