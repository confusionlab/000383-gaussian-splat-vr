import { test, expect } from '@playwright/test';

const state = page => page.evaluate(() => window.__bodyField.getState());
const measure = page => page.evaluate(() => window.__bodyField.measureTrails());
async function setRange(page, id, value) {
  await page.locator(`#${id}`).evaluate((input, value) => {
    input.value = value; input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}
async function load(page) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/'); await page.waitForFunction(() => window.__bodyField?.getState().ready);
  await page.locator('#play').click();
  await setRange(page, 'fluid-trailRate', 0);
  await setRange(page, 'floor-reflection', 0); await setRange(page, 'floor-brightness', 0);
  await page.locator('#reform').click();
  await page.locator('summary').filter({ hasText: /^Particle shading/ }).click();
  return errors;
}
const frames = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
async function imageStats(page, key, compare) {
  return page.evaluate(({ key, compare }) => new Promise(resolve => requestAnimationFrame(() => {
    const source = document.querySelector('#world canvas'), canvas = document.createElement('canvas');
    canvas.width = source.width; canvas.height = source.height;
    const ctx = canvas.getContext('2d'); ctx.drawImage(source, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    window.shadingPixels ||= {};
    let sum = 0, difference = 0;
    for (let i = 0; i < data.length; i += 4) for (let channel = 0; channel < 3; channel++) {
      sum += data[i + channel];
      if (compare) difference += Math.abs(data[i + channel] - window.shadingPixels[compare][i + channel]);
    }
    window.shadingPixels[key] = data;
    resolve({ mean: sum / (data.length / 4), difference: difference / (data.length / 4) });
  })), { key, compare });
}

test('main dots show glow and soft edges, stay hidden at zero visibility, and share shading with volume', async ({ page }) => {
  const errors = await load(page);
  await setRange(page, 'body-visibility', 100); await setRange(page, 'size', 2);
  await frames(page); const original = await imageStats(page, 'original');
  await setRange(page, 'shading-main-glow', 100); await setRange(page, 'shading-main-spread', 4);
  await frames(page); const glowing = await imageStats(page, 'glowing');
  expect(glowing.mean).toBeGreaterThan(original.mean * 1.2);
  expect((await state(page)).particleShading.trail.glow).toBe(0);
  await setRange(page, 'shading-main-glow', 0); await setRange(page, 'shading-main-softness', 0);
  await frames(page); await imageStats(page, 'crisp');
  await setRange(page, 'shading-main-softness', 100); await frames(page);
  expect((await imageStats(page, 'soft', 'crisp')).difference).toBeGreaterThan(0.01);
  await setRange(page, 'shading-main-brightness', 0); await frames(page);
  expect((await imageStats(page, 'dark')).mean).toBe(0);
  await setRange(page, 'shading-main-brightness', 100); await setRange(page, 'shading-main-glow', 200);
  await setRange(page, 'body-visibility', 0); await frames(page);
  expect((await imageStats(page, 'hidden')).mean).toBe(0);
  await page.locator('summary').filter({ hasText: /^Surface/ }).click();
  await page.locator('#body-distribution').selectOption('volume');
  await setRange(page, 'body-visibility', 100); await frames(page);
  expect((await imageStats(page, 'volumeGlow')).mean).toBeGreaterThan(0.1);
  await setRange(page, 'shading-main-brightness', 0); await frames(page);
  expect((await imageStats(page, 'volumeHidden')).mean).toBe(0);
  expect(errors).toEqual([]);
});

test('trail glow changes live particles without resetting them and respects opacity curves and expiry', async ({ page }) => {
  const errors = await load(page);
  for (const [id, value] of [['body-visibility', 0], ['fluid-trailLifetime', 4], ['fluid-trailMomentum', 0],
    ['fluid-trailBodyDrag', 0], ['fluid-trailRate', 20000]]) await setRange(page, id, value);
  await page.evaluate(() => document.getElementById('trail-opacity-editor').opacityCurveEditor.setPoints([[0, 1], [1, 1]]));
  await page.locator('#play').click(); await page.waitForTimeout(500); await page.locator('#play').click();
  const before = await measure(page); expect(before.alive).toBeGreaterThan(1000);
  const original = await imageStats(page, 'trails');
  await setRange(page, 'shading-trail-glow', 150); await setRange(page, 'shading-trail-spread', 4);
  await frames(page);
  expect((await imageStats(page, 'glowingTrails')).mean).toBeGreaterThan(original.mean * 1.2);
  const after = await measure(page);
  expect(after.alive).toBe(before.alive); expect(after.emitted).toBe(before.emitted);
  expect((await state(page)).particleShading.main.glow).toBe(0);
  await page.evaluate(() => document.getElementById('trail-opacity-editor').opacityCurveEditor.setPoints([[0, 0], [1, 0]]));
  await frames(page); expect((await imageStats(page, 'hiddenTrails')).mean).toBe(0);
  expect((await measure(page)).alive).toBe(before.alive);
  await page.evaluate(() => document.getElementById('trail-opacity-editor').opacityCurveEditor.setPoints([[0, 1], [1, 1]]));
  await expect.poll(async () => (await measure(page)).alive, { timeout: 6000 }).toBe(0);
  await frames(page); expect((await imageStats(page, 'expired')).mean).toBe(0);
  expect(errors).toEqual([]);
});

test('particle shading saves and updates in presets, supports old presets, and resets on mobile', async ({ page }) => {
  await load(page);
  const defaults = (await state(page)).particleShading;
  for (const [id, value] of [['main-glow', 120], ['main-spread', 5], ['main-softness', 15],
    ['trail-glow', 75], ['trail-brightness', 145], ['trail-spread', 2.5]]) await setRange(page, `shading-${id}`, value);
  await page.locator('#preset-new').click(); await page.locator('#preset-name').fill('Light dust');
  await page.getByRole('button', { name: 'Save new preset', exact: true }).click();
  const id = await page.locator('#preset-choice').inputValue();
  await setRange(page, 'shading-trail-glow', 160);
  const custom = (await state(page)).particleShading;
  await expect(page.locator('#preset-status')).toContainText('Unsaved changes');
  await page.locator('#preset-update').click();
  await page.reload(); await page.waitForFunction(() => window.__bodyField?.getState().ready);
  await page.locator('#preset-choice').selectOption(id);
  await expect(page.locator('#preset-status')).toHaveText('Applied Light dust.');
  expect((await state(page)).particleShading).toEqual(custom);
  await page.evaluate(id => {
    const key = 'body-field-demo-1:presets:v1', saved = JSON.parse(localStorage.getItem(key));
    const ranges = saved.presets.find(preset => preset.id === id).settings.ranges;
    for (const key of Object.keys(ranges)) if (key.startsWith('shading-')) delete ranges[key];
    localStorage.setItem(key, JSON.stringify(saved));
  }, id);
  await page.reload(); await page.waitForFunction(() => window.__bodyField?.getState().ready);
  await setRange(page, 'shading-main-glow', 80);
  await page.locator('#preset-choice').selectOption(id);
  await expect(page.locator('#preset-status')).toHaveText('Applied Light dust.');
  expect((await state(page)).particleShading).toEqual(defaults);
  await page.setViewportSize({ width: 390, height: 844 }); await page.locator('#settings-toggle').click();
  await page.locator('summary').filter({ hasText: /^Particle shading/ }).click();
  await page.getByRole('slider', { name: 'Trail glow spread', exact: true }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('slider', { name: 'Trail glow spread', exact: true })).toBeVisible();
  await setRange(page, 'shading-trail-glow', 200);
  await page.getByRole('button', { name: 'Reset particle shading', exact: true }).click();
  expect((await state(page)).particleShading).toEqual(defaults);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
});
