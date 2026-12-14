import { test, expect } from '@playwright/test';

const state = page => page.evaluate(() => window.__bodyField.getState());
async function setRange(page, id, value) {
  await page.locator(`#${id}`).evaluate((input, value) => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

test('surface, volume and combined modes retain independent densities and animate with body inertia', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/');
  await page.waitForFunction(() => window.__bodyField?.getState().fluid?.initialized);
  await page.locator('summary').filter({ hasText: /^Surface/ }).click();
  await setRange(page, 'density', 12000);
  await setRange(page, 'volume-density', 24000);
  expect((await state(page)).distribution).toMatchObject({ mode: 'surface', surface: 12000, volume: 0 });
  await page.getByRole('combobox', { name: 'Main dots placement', exact: true }).selectOption('volume');
  expect((await state(page)).distribution).toMatchObject({ mode: 'volume', surface: 0, volume: 24000 });
  expect((await state(page)).particleCount).toBe(24000);
  await setRange(page, 'volume-density', 40000);
  await page.locator('#body-distribution').selectOption('both');
  expect((await state(page)).distribution).toMatchObject({ mode: 'both', surface: 12000, volume: 40000 });
  expect((await state(page)).particleCount).toBe(52000);
  await setRange(page, 'density', 0);
  expect((await state(page)).particleCount).toBe(40000);
  await page.locator('#body-distribution').selectOption('volume');
  await setRange(page, 'fluid-bodyDrag', 200);
  const before = (await state(page)).animation.time;
  await page.waitForFunction(time => window.__bodyField.getState().animation.time > time + 0.5, before);
  const physics = await page.evaluate(() => window.__bodyField.measureFluid(160000));
  expect(physics.samples).toBe(160000);
  expect(physics.finite).toBe(true);
  expect(physics.meanDisplacement).toBeGreaterThan(0.01);
  await page.locator('#body-distribution').selectOption('both');
  await setRange(page, 'density', 80000);
  await setRange(page, 'volume-density', 80000);
  expect((await state(page)).particleCount).toBe(160000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#settings-toggle').click();
  await expect(page.getByRole('slider', { name: 'Volume density', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  expect(errors).toEqual([]);
});

test('presets from before volume support retain their original surface density', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('body-field-demo-1:presets:v1', JSON.stringify({ version: 1, presets: [
    { id: 'legacy', name: 'Original setup', settings: { ranges: { density: 16000, 'fluid-bodyDrag': 180 } } },
  ] })));
  await page.goto('/');
  await page.waitForFunction(() => window.__bodyField?.getState().ready);
  await page.locator('#preset-choice').selectOption('legacy');
  await expect(page.locator('#preset-status')).toHaveText('Applied Original setup.');
  expect((await state(page)).distribution).toMatchObject({ mode: 'surface', surface: 16000, volume: 0, volumeDensity: 8000 });
  expect((await state(page)).fluid.params.bodyDrag).toBe(180);
});
