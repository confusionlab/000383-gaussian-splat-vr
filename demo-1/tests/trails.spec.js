import { test, expect } from '@playwright/test';
const state = page => page.evaluate(() => window.__bodyField.getState());
const measure = page => page.evaluate(() => window.__bodyField.measureTrails());
async function parameters(page, values) {
  await page.evaluate(values => {
    for (const [key, value] of Object.entries(values)) {
      const input = document.getElementById(`fluid-${key}`);
      input.value = value; input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }, values);
}
async function load(page) {
  await page.goto('/');
  await page.waitForFunction(() => window.__bodyField?.getState().trails?.supported);
  await page.locator('#play').click();
  await parameters(page, { flow: 0, pointerStrength: 0 });
  await page.locator('#reform').click();
  await page.locator('#play').hover();
}
async function playFor(page, seconds) {
  const start = (await state(page)).animation.time;
  await page.getByRole('button', { name: 'Play dance', exact: true }).click();
  await page.waitForFunction(({ start, seconds }) => window.__bodyField.getState().animation.time > start + seconds, { start, seconds });
  await page.getByRole('button', { name: 'Pause dance', exact: true }).click();
}

test('emitted particles inherit motion, coast after the dancer pauses, fade with age, and expire', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await load(page);
  await parameters(page, { trailLifetime: 1.4, trailDrag: 0, trailMomentum: 1 });
  await playFor(page, 0.65);
  const born = await measure(page);
  expect(born.alive).toBeGreaterThan(1000);
  expect(born.finite).toBe(true);
  expect(born.meanSpeed).toBeGreaterThan(0.1);
  expect(born.meanSpeed).toBeLessThan(3);
  const pose = (await state(page)).hand;
  const body = await page.evaluate(() => window.__bodyField.measureFluid());
  expect(body.meanDisplacement).toBeLessThan(0.002);
  await page.waitForTimeout(200);
  const coasting = await measure(page);
  expect(coasting.emitted).toBe(born.emitted);
  expect(coasting.alive).toBe(born.alive);
  expect(coasting.meanAge).toBeGreaterThan(born.meanAge + 0.1);
  expect(coasting.meanOpacity).toBeLessThan(born.meanOpacity);
  expect(coasting.meanSpeed).toBeCloseTo(born.meanSpeed, 3);
  expect(Math.hypot(...coasting.center.map((value, i) => value - born.center[i]))).toBeGreaterThan(0.01);
  expect((await state(page)).hand).toEqual(pose);
  await expect.poll(async () => (await measure(page)).alive, { timeout: 4000 }).toBe(0);
  expect(errors).toEqual([]);
  console.log(JSON.stringify({ born, coasting }));
});

test('zero inherited motion deposits particles in place; drag slows moving particles and seeking clears old trails', async ({ page }) => {
  await load(page);
  await parameters(page, { trailMomentum: 0, trailDrag: 0, trailLifetime: 4 });
  await playFor(page, 0.35);
  const deposited = await measure(page);
  expect(deposited.alive).toBeGreaterThan(500);
  expect(deposited.meanSpeed).toBeLessThan(0.00001);
  await parameters(page, { trailMomentum: 1, trailDrag: 0 });
  await page.locator('#reform').click(); await page.locator('#play').hover();
  await playFor(page, 0.35);
  const moving = await measure(page);
  expect(moving.meanSpeed).toBeGreaterThan(0.1);
  await parameters(page, { trailDrag: 5 });
  await page.waitForTimeout(400);
  const slowed = await measure(page);
  expect(slowed.meanSpeed).toBeLessThan(moving.meanSpeed * 0.25);
  await page.locator('summary').filter({ hasText: /^Playback/ }).click();
  await page.getByRole('button', { name: 'Restart dance & music' }).click();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect((await measure(page)).alive).toBe(0);
  expect((await state(page)).trails.emitting).toBe(false);
});

test('zero emission lets existing trails expire while the dancer keeps moving', async ({ page }) => {
  await load(page);
  await parameters(page, { trailLifetime: 0.5 });
  await page.getByRole('button', { name: 'Play dance', exact: true }).click();
  await page.waitForTimeout(300);
  expect((await measure(page)).alive).toBeGreaterThan(100);
  await parameters(page, { trailRate: 0 });
  const before = (await state(page)).animation.time;
  await expect.poll(async () => (await measure(page)).alive).toBe(0);
  expect((await state(page)).animation.time).toBeGreaterThan(before);
  expect((await state(page)).trails.emitting).toBe(false);
  expect((await measure(page)).finite).toBe(true);
});

test('100,000/s emission supports more than the old pool without shortening particle lifetimes', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await load(page);
  await expect(page.locator('#fluid-trailRate')).toHaveAttribute('max', '100000');
  await parameters(page, { trailRate: 100000, trailLifetime: 4, trailMomentum: 0 });
  await playFor(page, 4.6);
  const particles = await measure(page);
  expect(particles.capacity).toBe(400000);
  expect(particles.alive).toBeGreaterThan(80000);
  expect(particles.emitted).toBeGreaterThan(430000);
  expect(particles.finite).toBe(true);
  // The old pool would have recycled every 0.8 seconds at this rate.
  expect(particles.maxAge).toBeGreaterThan(3);
  await expect.poll(async () => (await measure(page)).alive, { timeout: 6000 }).toBe(0);
  expect(errors).toEqual([]);
});

test('main dots and trail particles have independent body drag and can lag together', async ({ page }) => {
  await load(page);
  await parameters(page, { trailLifetime: 2, trailMomentum: 0 });
  const sample = async (bodyDrag, trailBodyDrag) => {
    await parameters(page, { bodyDrag, trailBodyDrag });
    await page.locator('#motion-seek').evaluate(input => {
      input.value = 3;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await playFor(page, 0.5);
    return { body: await page.evaluate(() => window.__bodyField.measureFluid()), trails: await measure(page) };
  };
  const particlesOnly = await sample(0, 80);
  expect(particlesOnly.body.meanDisplacement).toBeLessThan(0.002);
  expect(particlesOnly.trails.meanEmitterLag).toBeGreaterThan(0.02);
  expect(particlesOnly.trails.alive).toBeGreaterThan(100);
  const dotsOnly = await sample(80, 0);
  expect(dotsOnly.body.meanDisplacement).toBeGreaterThan(0.02);
  expect(dotsOnly.trails.meanEmitterLag).toBe(0);
  const both = await sample(80, 80);
  expect(both.body.meanDisplacement).toBeGreaterThan(0.02);
  expect(both.trails.meanEmitterLag).toBeGreaterThan(0.02);
  expect(both.body.finite && both.trails.finite).toBe(true);
  await parameters(page, { trailBodyDrag: 0 });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect((await measure(page)).meanEmitterLag).toBe(0);
  expect((await state(page)).fluid.params.bodyDrag).toBe(80);
  console.log(JSON.stringify({ particlesOnly, dotsOnly, both }));
});

test('stationary long-lived trails sleep without losing particles, opacity changes or expiry', async ({ page }) => {
  await load(page);
  await parameters(page, { trailLifetime: 4, trailMomentum: 0, trailRate: 20000 });
  await playFor(page, 0.5);
  const before = await measure(page), workload = (await state(page)).trails.workload;
  expect(before.alive).toBeGreaterThan(1000);
  expect(workload.sleeping).toBe(true);
  expect(workload.simulatedSlots).toBe(0);
  expect(workload.computePasses).toBe(0);
  expect(workload.activeSlots).toBeLessThan(20000);
  // This includes both the main scene and reflective ground, formerly >800k.
  expect((await state(page)).renderedPoints).toBeLessThan(100000);
  await page.waitForTimeout(300);
  const later = await measure(page);
  expect(later.alive).toBe(before.alive);
  expect(later.center).toEqual(before.center);
  expect(later.meanAge).toBeGreaterThan(before.meanAge + 0.2);
  expect(later.meanOpacity).toBeLessThan(before.meanOpacity);
  await page.evaluate(() => document.getElementById('trail-opacity-editor').opacityCurveEditor.setPoints([[0, 1], [1, 1]]));
  await page.waitForTimeout(50);
  expect((await measure(page)).meanOpacity).toBe(1);
  expect((await state(page)).trails.workload.computePasses).toBe(0);
  await expect.poll(async () => (await state(page)).trails.workload.activeSlots, { timeout: 6000 }).toBe(0);
  expect((await measure(page)).alive).toBe(0);
  expect((await state(page)).trails.workload.computePasses).toBe(0);
});

test('moving trails settle into sleep and wake immediately for current and motion brushes', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await load(page);
  await parameters(page, { trailLifetime: 4, trailMomentum: 1, trailDrag: 5, inertia: 0.25 });
  await playFor(page, 0.4);
  await expect.poll(async () => (await state(page)).trails.workload.sleeping).toBe(true);
  const asleep = await measure(page);
  expect(asleep.alive).toBeGreaterThan(1000);
  expect(asleep.meanSpeed).toBe(0);
  expect((await state(page)).trails.workload.computePasses).toBe(0);
  await parameters(page, { flow: 0.5 });
  await page.waitForTimeout(120);
  expect((await state(page)).trails.workload.sleeping).toBe(false);
  expect((await measure(page)).meanSpeed).toBeGreaterThan(0.001);
  await parameters(page, { flow: 0 });
  await expect.poll(async () => (await state(page)).trails.workload.sleeping).toBe(true);
  await parameters(page, { pointerStrength: 40, pointerRadius: 1 });
  await page.mouse.move(450, 400);
  await page.mouse.move(740, 400, { steps: 12 });
  expect((await measure(page)).meanSpeed).toBeGreaterThan(0.001);
  await page.locator('#play').hover();
  await expect.poll(async () => (await state(page)).trails.workload.sleeping).toBe(true);
  expect((await measure(page)).finite).toBe(true);
  expect(errors).toEqual([]);
});
