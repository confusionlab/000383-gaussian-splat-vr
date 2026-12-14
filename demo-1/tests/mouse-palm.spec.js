import { test, expect } from '@playwright/test';

const state = page => page.evaluate(() => window.__bodyField.getState());
async function target(page) {
  await expect(page.locator('#mouse-palm-target')).toBeVisible();
  const box = await page.locator('#mouse-palm-target').boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
async function stroke(page, start, end, steps = 12, delay = 16) {
  const samples = [];
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(start.x + (end.x - start.x) * i / steps, start.y + (end.y - start.y) * i / steps);
    await page.waitForTimeout(delay); samples.push(await state(page));
  }
  return samples;
}

test('mouse palm carries without a snap, visibly squashes and sways, tosses on braking, and releases on a downward yank', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?scene=palm-feather');
  await page.waitForFunction(() => window.__bodyField?.getState().demoScene.id === 'palm-feather');
  await page.locator('#play').click();
  await expect(page.locator('[data-interaction="push"]')).toHaveText('Mouse palm');
  const start = await target(page), before = await state(page);
  await page.mouse.move(start.x + 15, start.y); await page.mouse.down();
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.support === 'mouse-palm');
  await page.waitForTimeout(150);
  const caught = await state(page);
  expect(caught.mousePalm.active).toBe(true); expect(caught.demoScene.debug.input.kind).toBe('Mouse');
  expect(caught.gestureInput.enabled).toBe(false);
  caught.root.forEach((value, axis) => expect(Math.abs(value - before.root[axis])).toBeLessThan(.002));
  const from = { x: start.x + 15, y: start.y }, raised = { x: from.x, y: from.y - 55 };
  await stroke(page, from, raised, 25, 20); await page.waitForTimeout(150);
  expect((await state(page)).demoScene.mode).toBe('supported');
  const side = { x: raised.x + 95, y: raised.y };
  const sway = await stroke(page, raised, side, 8, 16);
  expect(Math.max(...sway.map(s => Math.hypot(...s.bodySecondaryMotion.sway)))).toBeGreaterThan(.08);
  expect((await state(page)).demoScene.mode).toBe('supported');
  await page.screenshot({ path: test.info().outputPath('mouse-palm-sway.png') });
  await page.waitForTimeout(300);
  const high = { x: side.x + 45, y: side.y - 100 };
  const lift = await stroke(page, side, high, 8, 0);
  // The flimsy material favors bending; axial squash stays subtle and bounded.
  const squash = Math.max(...lift.map(s => s.bodySecondaryMotion.squash));
  expect(squash).toBeGreaterThan(.005);
  expect(squash).toBeLessThanOrEqual(before.demoScene.parameters.bodySquashLimit / 100);
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.tosses === 1);
  const thrown = await state(page);
  expect(thrown.demoScene.velocity).toBeGreaterThan(0);
  expect(thrown.demoScene.horizontalVelocity[0]).toBeGreaterThan(.2);
  await page.waitForFunction(x => window.__bodyField.getState().root[0] > x + .05, thrown.root[0]);
  expect((await state(page)).fluid.brushes.every(brush => !brush.active)).toBe(true);
  await page.mouse.up(); await page.waitForFunction(() => !window.__bodyField.getState().mousePalm.active);
  await page.locator('#reset-palm-scene').click();
  const again = await target(page); await page.mouse.move(again.x, again.y); await page.mouse.down();
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.mode === 'supported');
  const carried = { x: again.x, y: again.y - 80 };
  await stroke(page, again, carried, 30, 20); await page.waitForTimeout(150);
  const height = (await state(page)).demoScene.height;
  await stroke(page, carried, { x: carried.x, y: carried.y + 75 }, 6, 16);
  const dropped = (await state(page)).demoScene;
  expect(dropped.mode).toBe('flight'); expect(dropped.tosses).toBe(0);
  expect(dropped.debug.releaseReason).toBe('Palm dropped away');
  expect(dropped.height).toBeGreaterThan(height - .15);
  await page.mouse.up();
  await page.locator('[data-interaction="orbit"]').click();
  await page.waitForFunction(() => !window.__bodyField.getState().mousePalm.enabled);
  await expect(page.locator('#mouse-palm-target')).toBeHidden();
  expect(errors).toEqual([]);
});

test('mouse palm presses the portal scene from head to floor through the real contact gates', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?scene=palm-portal');
  await page.waitForFunction(() => window.__bodyField?.getState().demoScene.id === 'palm-portal');
  await page.locator('#play').click();
  const head = await target(page); await page.mouse.move(head.x, head.y); await page.mouse.down();
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.support === 'mouse-palm');
  const initial = await state(page);
  expect(initial.demoScene.debug.hands[0].palmDown).toBe(true);
  const floor = { x: head.x, y: head.y + 450 };
  const samples = await stroke(page, head, floor, 35, 16);
  expect(Math.max(...samples.map(s => s.demoScene.progress))).toBeGreaterThan(.8);
  expect(await page.evaluate(() => window.__bodyField.measureFluid(512).finite)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('mouse-palm-portal.png') });
  await page.mouse.up();
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.transfers === 1);
  const destination = samples.find(s => s.demoScene.destination)?.demoScene.destination;
  expect((await state(page)).demoScene.origin).toEqual(destination);
  expect(errors).toEqual([]);
});
