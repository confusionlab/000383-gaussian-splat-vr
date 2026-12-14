import { test, expect } from '@playwright/test';

const shading = page => page.evaluate(() => window.__bodyField.getState().ground.shading);
async function setRange(page, id, value) {
  await page.locator(`#${id}`).evaluate((input, value) => {
    input.value = value; input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}
async function load(page) {
  await page.goto('/');
  await page.waitForFunction(() => window.__bodyField?.getState().ready);
  await page.locator('#play').click();
  await setRange(page, 'fluid-trailRate', 0);
  await page.locator('#reform').click();
  await page.locator('summary').filter({ hasText: /^Floor shading/ }).click();
}
const frames = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
async function pixels(page, key, compare) {
  return page.evaluate(({ key, compare }) => new Promise(resolve => requestAnimationFrame(() => {
    const source = document.querySelector('#world canvas'), canvas = document.createElement('canvas');
    canvas.width = source.width; canvas.height = source.height;
    const ctx = canvas.getContext('2d'); ctx.drawImage(source, 0, 0);
    const data = ctx.getImageData(0, Math.floor(canvas.height * 0.65), canvas.width, Math.floor(canvas.height * 0.3)).data;
    window.floorPixels ||= {};
    let mean = 0, difference = 0;
    for (let i = 0; i < data.length; i += 4) {
      mean += data[i] + data[i + 1] + data[i + 2];
      if (compare) for (let channel = 0; channel < 3; channel++) difference += Math.abs(data[i + channel] - window.floorPixels[compare][i + channel]);
    }
    window.floorPixels[key] = data;
    resolve({ mean: mean / (data.length / 4), difference: difference / (data.length / 4) });
  })), { key, compare });
}

test('floor sliders change rendered shading and zero reflection skips the reflection pass', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await load(page);
  const origin = await page.evaluate(() => window.__bodyField.getState().ground.origin);
  await setRange(page, 'floor-reflection', 0);
  await setRange(page, 'floor-brightness', 0); await frames(page);
  const black = await pixels(page, 'black');
  const passes = await page.evaluate(() => window.__bodyField.getState().ground.reflectionPasses);
  await frames(page);
  expect(await page.evaluate(() => window.__bodyField.getState().ground.reflectionPasses)).toBe(passes);
  await setRange(page, 'floor-brightness', 200); await frames(page);
  const bright = await pixels(page, 'bright');
  expect(bright.mean).toBeGreaterThan(black.mean + 1);
  await setRange(page, 'floor-fade', 0); await frames(page);
  expect((await pixels(page, 'noFade', 'bright')).difference).toBeGreaterThan(0.1);
  await setRange(page, 'floor-brightness', 0);
  await setRange(page, 'floor-reflection', 100);
  await setRange(page, 'floor-softness', 0); await frames(page);
  const sharp = await pixels(page, 'sharp');
  expect(sharp.mean).toBeGreaterThan(black.mean + 0.1);
  await setRange(page, 'floor-softness', 4); await frames(page);
  expect((await pixels(page, 'soft', 'sharp')).difference).toBeGreaterThan(0.01);
  expect(await page.evaluate(() => window.__bodyField.getState().ground.origin)).toEqual(origin);
  expect(errors).toEqual([]);
});

test('floor shading saves and updates in presets, falls back for older presets and resets on mobile', async ({ page }) => {
  await load(page);
  const defaults = await shading(page);
  const custom = { brightness: 160, reflection: 35, softness: 3.2, fade: 65 };
  for (const [key, value] of Object.entries(custom)) await setRange(page, `floor-${key}`, value);
  await page.locator('#preset-new').click(); await page.locator('#preset-name').fill('Matte stage');
  await page.getByRole('button', { name: 'Save new preset', exact: true }).click();
  const id = await page.locator('#preset-choice').inputValue();
  await setRange(page, 'floor-reflection', 0); custom.reflection = 0;
  await expect(page.locator('#preset-status')).toContainText('Unsaved changes');
  await page.locator('#preset-update').click();
  await page.reload(); await page.waitForFunction(() => window.__bodyField?.getState().ready);
  await page.locator('#preset-choice').selectOption(id);
  await expect(page.locator('#preset-status')).toHaveText('Applied Matte stage.');
  expect(await shading(page)).toEqual(custom);
  await page.evaluate(id => {
    const key = 'body-field-demo-1:presets:v1', saved = JSON.parse(localStorage.getItem(key));
    const ranges = saved.presets.find(preset => preset.id === id).settings.ranges;
    for (const key of Object.keys(ranges)) if (key.startsWith('floor-')) delete ranges[key];
    localStorage.setItem(key, JSON.stringify(saved));
  }, id);
  await page.reload(); await page.waitForFunction(() => window.__bodyField?.getState().ready);
  await setRange(page, 'floor-reflection', 12);
  await page.locator('#preset-choice').selectOption(id);
  await expect(page.locator('#preset-status')).toHaveText('Applied Matte stage.');
  expect(await shading(page)).toEqual(defaults);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#settings-toggle').click();
  await page.locator('summary').filter({ hasText: /^Floor shading/ }).click();
  await page.getByRole('slider', { name: 'Reflection softness', exact: true }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('slider', { name: 'Reflection softness', exact: true })).toBeVisible();
  await setRange(page, 'floor-softness', 4);
  await page.getByRole('button', { name: 'Reset floor', exact: true }).click();
  expect(await shading(page)).toEqual(defaults);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
});
