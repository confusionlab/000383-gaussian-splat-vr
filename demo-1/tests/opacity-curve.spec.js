import { test, expect } from '@playwright/test';

const points = page => page.evaluate(() => document.getElementById('trail-opacity-editor').opacityCurveEditor.getPoints());
const setCurve = (page, curve) => page.evaluate(curve => document.getElementById('trail-opacity-editor').opacityCurveEditor.setPoints(curve), curve);
async function load(page) {
  await page.goto('/');
  await page.waitForFunction(() => window.__bodyField?.getState().trails?.supported);
  await page.locator('#opacity-curve-help').scrollIntoViewIfNeeded();
}
async function position(page, age, opacity) {
  return page.locator('.opacity-graph').evaluate((svg, { age, opacity }) => {
    const p = svg.createSVGPoint(); p.x = 25 + age * 202; p.y = 135 - opacity * 120;
    const screen = p.matrixTransform(svg.getScreenCTM());
    return { x: screen.x, y: screen.y };
  }, { age, opacity });
}
const frame = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

test('curve points can be added, dragged, keyboard-edited and double-clicked away on desktop and mobile', async ({ page }) => {
  await load(page);
  const initial = await points(page);
  const start = await position(page, 0.4, 0.85);
  await page.mouse.click(start.x, start.y);
  expect((await points(page)).length).toBe(initial.length + 1);
  const end = await position(page, 0.6, 0.75);
  await page.mouse.move(start.x, start.y); await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 5 }); await page.mouse.up();
  const dragged = (await points(page)).find(([age, opacity]) => age > 0.49 && age < 0.75 && opacity > 0.7);
  expect(dragged).toBeTruthy();
  // The selected point keeps its place between its neighbors while dragging.
  const handle = page.locator('.opacity-point.selected');
  const oldOpacity = dragged[1];
  await handle.focus(); await page.keyboard.press('ArrowDown');
  expect((await points(page)).some(([, opacity]) => Math.abs(opacity - (oldOpacity - 0.01)) < 0.005)).toBe(true);
  await handle.dblclick();
  expect((await points(page)).length).toBe(initial.length);
  await expect(page.locator('#preset-status')).toContainText('Save as a new preset');
  await page.getByRole('button', { name: 'Reset curve', exact: true }).click();
  expect(await points(page)).toEqual(initial);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#settings-toggle').click();
  await page.locator('.opacity-graph').scrollIntoViewIfNeeded();
  const mobile = await position(page, 0.4, 0.9);
  await page.mouse.click(mobile.x, mobile.y);
  expect((await points(page)).length).toBe(initial.length + 1);
  await page.locator('.opacity-point.selected').dblclick();
  expect((await points(page)).length).toBe(initial.length);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
});

test('opacity changes the rendered particles immediately without killing them or changing lifespan', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await load(page);
  await page.evaluate(() => {
    for (const [id, value] of [['fluid-trailLifetime', 4], ['fluid-trailMomentum', 0], ['fluid-flow', 0], ['fluid-pointerStrength', 0], ['body-visibility', 0]]) {
      const input = document.getElementById(id); input.value = value; input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  await page.locator('#reform').click();
  await page.waitForTimeout(500);
  await page.locator('#play').click();
  const measure = () => page.evaluate(() => window.__bodyField.measureTrails());
  const brightness = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => {
    const source = document.querySelector('#world canvas');
    const canvas = document.createElement('canvas'); canvas.width = source.width; canvas.height = source.height;
    const ctx = canvas.getContext('2d'); ctx.drawImage(source, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let sum = 0;
    for (let i = 0; i < data.length; i += 16) sum += data[i] + data[i + 1] + data[i + 2];
    resolve(sum / (data.length / 16));
  })));
  await setCurve(page, [[0, 1], [1, 1]]); await frame(page);
  const bright = await brightness(), alive = await measure();
  expect(alive.alive).toBeGreaterThan(1000);
  expect(alive.meanOpacity).toBe(1);
  await setCurve(page, [[0, 0], [1, 0]]); await frame(page);
  const dark = await brightness(), hidden = await measure();
  expect(hidden.alive).toBe(alive.alive);
  expect(hidden.emitted).toBe(alive.emitted);
  expect(hidden.meanOpacity).toBe(0);
  expect(bright).toBeGreaterThan(dark + 0.3);
  expect((await page.evaluate(() => window.__bodyField.getState())).trails.lifetime).toBe(4);
  await setCurve(page, [[0, 1], [1, 1]]); await frame(page);
  expect((await measure()).meanOpacity).toBe(1);
  await expect.poll(async () => (await measure()).alive, { timeout: 6000 }).toBe(0);
  expect(errors).toEqual([]);
});

test('custom curves survive preset creation, updating and reload; old presets restore the default curve', async ({ page }) => {
  await load(page);
  const original = await points(page);
  const custom = [[0, 0], [0.2, 0.9], [0.8, 0.9], [1, 0]];
  await setCurve(page, custom);
  await page.locator('#preset-new').click(); await page.locator('#preset-name').fill('Long glow');
  await page.getByRole('button', { name: 'Save new preset', exact: true }).click();
  const id = await page.locator('#preset-choice').inputValue();
  const updated = [[0, 1], [0.8, 1], [1, 0]];
  await setCurve(page, updated); await page.locator('#preset-update').click();
  await page.reload(); await page.waitForFunction(() => window.__bodyField?.getState().ready);
  await page.locator('#preset-choice').selectOption(id);
  await expect(page.locator('#preset-status')).toHaveText('Applied Long glow.');
  expect(await points(page)).toEqual(updated);
  await page.evaluate(id => {
    const key = 'body-field-demo-1:presets:v1';
    const saved = JSON.parse(localStorage.getItem(key));
    delete saved.presets.find(preset => preset.id === id).settings.opacityCurve;
    localStorage.setItem(key, JSON.stringify(saved));
  }, id);
  await page.reload(); await page.waitForFunction(() => window.__bodyField?.getState().ready);
  await setCurve(page, []);
  await page.locator('#preset-choice').selectOption(id);
  await expect(page.locator('#preset-status')).toHaveText('Applied Long glow.');
  expect(await points(page)).toEqual(original);
  await setCurve(page, []);
  await page.locator('#reset-water').click();
  expect(await points(page)).toEqual(original);
});
