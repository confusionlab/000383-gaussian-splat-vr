import { test, expect } from '@playwright/test';

const state = page => page.evaluate(() => window.__bodyField.getState());
async function load(page) {
  await page.goto('/');
  await page.waitForFunction(() => window.__bodyField?.getState().ready);
}
async function seek(page, value) {
  await page.locator('#motion-seek').evaluate((input, value) => {
    input.value = value; input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

test('G and the viewport button toggle the world grid without intercepting form input', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await load(page);
  expect((await state(page)).color).toBe('white');
  const button = page.getByRole('button', { name: 'Toggle ground grid' });
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  expect((await state(page)).ground.gridVisible).toBe(false);
  await page.keyboard.press('g');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  expect((await state(page)).ground.gridVisible).toBe(true);
  await page.keyboard.press('Shift+G');
  expect((await state(page)).ground.gridVisible).toBe(false);
  await page.locator('#motion-choice').focus();
  await page.keyboard.press('g');
  expect((await state(page)).ground.gridVisible).toBe(false);
  await button.click();
  expect((await state(page)).ground.gridVisible).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(button).toBeVisible();
  await button.click();
  expect((await state(page)).ground.gridVisible).toBe(false);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  expect(errors).toEqual([]);
});

test('camera and ground stay fixed through travel and motion changes; only orbit mode allows camera input', async ({ page }) => {
  await load(page);
  const initial = await state(page);
  // Real playback must advance while the camera remains at its original pose.
  await page.waitForFunction(time => window.__bodyField.getState().animation.time > time + 0.5, initial.animation.time);
  expect((await state(page)).camera).toEqual(initial.camera);
  await page.locator('#play').click();
  await page.locator('summary').filter({ hasText: /^Playback/ }).click();
  for (const time of [4, 12, 24]) {
    await seek(page, time);
    const current = await state(page);
    expect(current.camera).toEqual(initial.camera);
    expect(current.cameraTarget).toEqual(initial.cameraTarget);
    expect(current.ground.origin).toEqual(initial.ground.origin);
    expect(current.ground.gridSpacing).toBe(1);
  }
  const options = initial.motionSelection.options;
  await page.locator('#motion-choice').selectOption(options[1].id);
  await page.waitForFunction(id => window.__bodyField.getState().animation.id === id, options[1].id);
  expect((await state(page)).camera).toEqual(initial.camera);
  await page.mouse.move(500, 350);
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(150);
  expect((await state(page)).camera).toEqual(initial.camera);
  await page.getByRole('button', { name: 'Orbit view', exact: true }).click();
  await page.mouse.move(460, 330);
  await page.mouse.down();
  await page.mouse.move(590, 360, { steps: 8 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'Push particles', exact: true }).click();
  const chosen = await state(page);
  expect(chosen.camera).not.toEqual(initial.camera);
  expect(chosen.ground.origin).toEqual(initial.ground.origin);
  await page.waitForTimeout(300);
  expect((await state(page)).camera).toEqual(chosen.camera);
  await seek(page, 8);
  expect((await state(page)).camera).toEqual(chosen.camera);
  await page.getByRole('button', { name: 'Reset view', exact: true }).click();
  expect((await state(page)).camera).toEqual(initial.camera);
});
