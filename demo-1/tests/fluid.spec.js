import { test, expect } from '@playwright/test';
import { DEFAULT_OPACITY_CURVE } from '../src/opacity-curve.js';

async function setParameters(page, values) {
  await page.evaluate(parameters => {
    for (const [key, value] of Object.entries(parameters)) {
      const input = document.getElementById(`fluid-${key}`);
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }, values);
}
const measure = page => page.evaluate(() => window.__bodyField.measureFluid());

async function waitForPhysics(page) {
  const initial = await page.evaluate(() => window.__bodyField.getState().fluid.steps);
  await page.waitForFunction(start => window.__bodyField.getState().fluid.steps >= start + 30, initial);
}

async function load(page) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/');
  await page.waitForFunction(() => window.__bodyField?.getState().fluid?.initialized);
  await page.getByRole('button', { name: 'Pause dance', exact: true }).click();
  return errors;
}

async function reform(page) {
  await page.getByRole('button', { name: 'Re-form body', exact: true }).click();
  await page.locator('#play').hover();
  await waitForPhysics(page);
}

async function push(page) {
  const viewport = page.viewportSize();
  await page.mouse.move(viewport.width / 2 - 140, viewport.height * 0.48);
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(viewport.width / 2 - 140 + i * 28, viewport.height * 0.48);
    await page.waitForTimeout(16);
  }
  await waitForPhysics(page);
  await page.locator('#play').hover();
  return measure(page);
}

test('pointer imparts persistent momentum; drag dissipates it; the spring restores the body', async ({ page }) => {
  const errors = await load(page);
  await setParameters(page, { flow: 0, returnStrength: 0, drag: 0, pointerStrength: 35, pointerRadius: 0.8 });
  await reform(page);
  const resting = await measure(page);
  expect(resting.finite).toBe(true);
  expect(resting.meanSpeed).toBeLessThan(0.0001);
  const pushed = await push(page);
  expect(pushed.meanSpeed).toBeGreaterThan(0.05);
  expect(pushed.meanDisplacement).toBeGreaterThan(resting.meanDisplacement + 0.01);
  await waitForPhysics(page);
  const coasting = await measure(page);
  expect(coasting.meanDisplacement).toBeGreaterThan(pushed.meanDisplacement);
  expect(coasting.meanSpeed).toBeGreaterThan(pushed.meanSpeed * 0.75);
  await setParameters(page, { drag: 10 });
  await waitForPhysics(page);
  const damped = await measure(page);
  expect(damped.meanSpeed).toBeLessThan(coasting.meanSpeed * 0.4);
  await setParameters(page, { returnStrength: 45 });
  for (let i = 0; i < 5; i++) await waitForPhysics(page);
  const restored = await measure(page);
  expect(restored.meanDisplacement).toBeLessThan(damped.meanDisplacement * 0.4);
  expect(restored.finite).toBe(true);
  expect(errors).toEqual([]);
  console.log(JSON.stringify({ resting, pushed, coasting, damped, restored }));
});

test('inertia changes force response, and zero pointer force applies no impulse', async ({ page }) => {
  const errors = await load(page);
  await setParameters(page, { flow: 0, returnStrength: 0, drag: 0, pointerStrength: 20, pointerRadius: 0.8, inertia: 0.5 });
  await reform(page);
  const light = await push(page);
  await setParameters(page, { inertia: 4 });
  await reform(page);
  const heavy = await push(page);
  expect(light.meanSpeed).toBeGreaterThan(heavy.meanSpeed * 2);
  await setParameters(page, { pointerStrength: 0 });
  await reform(page);
  const disabled = await push(page);
  expect(disabled.meanSpeed).toBeLessThan(0.0001);
  expect(errors).toEqual([]);
  console.log(JSON.stringify({ light, heavy, disabled }));
});

test('current animates paused particles, controls work on mobile, and orbit mode disables pushes', async ({ page }) => {
  const errors = await load(page);
  await setParameters(page, { flow: 0, returnStrength: 30, drag: 6, pointerStrength: 0 });
  await reform(page);
  const still = await measure(page);
  await setParameters(page, { flow: 2 });
  await waitForPhysics(page);
  const flowing = await measure(page);
  expect(flowing.meanSpeed).toBeGreaterThan(still.meanSpeed + 0.005);
  const poseBefore = await page.evaluate(() => window.__bodyField.getState().hand);
  await waitForPhysics(page);
  expect(await page.evaluate(() => window.__bodyField.getState().hand)).toEqual(poseBefore);
  await page.getByRole('button', { name: 'Orbit view', exact: true }).click();
  await page.mouse.move(640, 400);
  await waitForPhysics(page);
  expect((await page.evaluate(() => window.__bodyField.getState())).fluid.pointerActive).toBe(false);
  await page.setViewportSize({ width: 390, height: 844 });
  const settings = page.getByRole('button', { name: 'Adjust field' });
  await expect(settings).toBeVisible();
  await settings.click();
  await expect(page.getByRole('slider', { name: 'Inertia', exact: true })).toBeVisible();
  await setParameters(page, { inertia: 3, pointerRadius: 0.5 });
  const state = await page.evaluate(() => window.__bodyField.getState());
  expect(state.fluid.params.inertia).toBe(3);
  expect(state.fluid.params.pointerRadius).toBe(0.5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  await page.getByRole('button', { name: 'Close settings' }).click();
  await expect(page.getByRole('region', { name: 'Scene controls' })).toBeHidden();
  expect(errors).toEqual([]);
});

test('all 80,000 particles remain finite at parameter limits and resetting restores the defaults', async ({ page }) => {
  const errors = await load(page);
  await expect(page.locator('#fluid-pointerStrength')).toHaveValue('80');
  await expect(page.locator('#fluid-pointerStrength')).toHaveAttribute('max', '200');
  await setParameters(page, { inertia: 0.25, bodyDrag: 300, drag: 0, returnStrength: 60, flow: 3, flowScale: 0.3,
    flowSpeed: 2, pointerStrength: 200, pointerRadius: 1 });
  await page.evaluate(() => {
    const density = document.getElementById('density');
    density.value = 80000;
    density.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await push(page);
  for (let i = 0; i < 4; i++) await waitForPhysics(page);
  const extreme = await page.evaluate(() => window.__bodyField.measureFluid(80000));
  expect(extreme.samples).toBe(80000);
  expect(extreme.finite).toBe(true);
  expect(extreme.maxDisplacement).toBeLessThan(2.501);
  await page.getByRole('button', { name: 'Reset water', exact: true }).click();
  const state = await page.evaluate(() => window.__bodyField.getState());
  const { trailOpacityCurve, ...parameters } = state.fluid.params;
  expect(trailOpacityCurve).toHaveLength(DEFAULT_OPACITY_CURVE.length);
  trailOpacityCurve.forEach(([age, opacity], index) => {
    expect(age).toBe(DEFAULT_OPACITY_CURVE[index][0]);
    expect(opacity).toBeCloseTo(DEFAULT_OPACITY_CURVE[index][1], 12);
  });
  expect(parameters).toEqual({ trailSize: 1, trailLifetime: 2.6, trailRate: 47000, trailMomentum: 0.35, trailDrag: 2.4, trailBodyDrag: 4, bodyDrag: 0, inertia: 1.6, drag: 9, returnStrength: 8, flow: 0,
    flowScale: 2.4, flowSpeed: 0.55, pointerStrength: 80, pointerRadius: 0.3 });
  expect(state.particleCount).toBe(80000);
  expect(errors).toEqual([]);
});

test('Body drag gives the main dots momentum and overshoot with trail particles turned off', async ({ page }) => {
  const errors = await load(page);
  await page.locator('summary').filter({ hasText: /^Surface/ }).click();
  const slider = page.getByRole('slider', { name: 'Body drag', exact: true });
  await expect(slider).toBeVisible();
  await expect(slider).toHaveAttribute('min', '0');
  await expect(slider).toHaveAttribute('max', '300');
  await setParameters(page, { flow: 0, pointerStrength: 0, bodyDrag: 0, trailRate: 0 });
  const sample = async bodyDrag => {
    await page.locator('#motion-seek').evaluate(input => {
      input.value = 3; input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await setParameters(page, { bodyDrag });
    await page.getByRole('button', { name: 'Play dance', exact: true }).click();
    await page.waitForFunction(() => window.__bodyField.getState().animation.time > 3.45);
    await page.getByRole('button', { name: 'Pause dance', exact: true }).click();
    return measure(page);
  };
  const immediate = await sample(0);
  const delayed = await sample(80);
  expect(immediate.meanDisplacement).toBeLessThan(0.002);
  expect(delayed.meanDisplacement).toBeGreaterThan(0.02);
  expect(delayed.meanBodySpeed).toBeGreaterThan(0.05);
  expect(delayed.finite).toBe(true);
  expect((await page.evaluate(() => window.__bodyField.measureTrails())).alive).toBe(0);
  await expect(page.locator('#fluid-bodyDrag-value')).toHaveText('80%');
  expect((await page.evaluate(() => window.__bodyField.getState())).fluid.params.trailDrag).toBe(2.4);
  const pausedTime = (await page.evaluate(() => window.__bodyField.getState())).animation.time;
  const offsetSquared = delayed.meanOffset.reduce((sum, value) => sum + value * value, 0);
  const settling = [];
  for (let i = 0; i < 6; i++) {
    const step = (await measure(page)).steps;
    await page.waitForFunction(step => window.__bodyField.getState().fluid.steps >= step + 10, step);
    const current = await measure(page);
    // Crossing the frozen target proves momentum/overshoot. A positional
    // average can approach that target, but cannot travel through it.
    settling.push(current.meanOffset.reduce((sum, value, axis) => sum + value * delayed.meanOffset[axis], 0) / offsetSquared);
  }
  expect(Math.min(...settling)).toBeLessThan(-0.01);
  expect((await page.evaluate(() => window.__bodyField.getState())).animation.time).toBe(pausedTime);
  await expect.poll(async () => (await measure(page)).meanDisplacement, { timeout: 4000 }).toBeLessThan(0.005);
  await page.getByRole('button', { name: 'Re-form body', exact: true }).click();
  await waitForPhysics(page);
  expect((await measure(page)).meanDisplacement).toBeLessThan(0.001);
  const maximum = await sample(300);
  await expect(page.locator('#fluid-bodyDrag-value')).toHaveText('300%');
  expect(maximum.finite).toBe(true);
  expect(maximum.meanDisplacement).toBeGreaterThan(delayed.meanDisplacement * 1.3);
  await expect.poll(async () => (await measure(page)).meanDisplacement, { timeout: 6000 }).toBeLessThan(0.005);
  expect(errors).toEqual([]);
  console.log(JSON.stringify({ immediate, delayed, settling, maximum }));
});

