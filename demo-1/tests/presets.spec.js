import { test, expect } from '@playwright/test';

const storageKey = 'body-field-demo-1:presets:v1';
async function load(page) {
  await page.goto('/');
  await page.waitForFunction(() => window.__bodyField?.getState().ready);
  await expect(page.locator('#preset-choice')).toBeEnabled();
}
async function setRange(page, id, value) {
  await page.locator(`#${id}`).evaluate((input, value) => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}
async function saveNew(page, name) {
  await page.getByRole('button', { name: 'New preset', exact: true }).click();
  await page.getByLabel('Preset name', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Save new preset', exact: true }).click();
  await expect(page.locator('#preset-status')).toHaveText(`Saved ${name}.`);
  return page.locator('#preset-choice').inputValue();
}
async function apply(page, id) {
  await page.locator('#preset-choice').selectOption(id);
  await expect(page.locator('#preset-status')).toHaveText(/^Applied /);
}

test('named presets restore rendered settings, update only the selected preset, and survive reloads', async ({ page }) => {
  await load(page);
  const initial = await page.evaluate(() => window.__bodyField.getState());
  const baseline = await saveNew(page, 'Crisp');
  await page.locator('summary').filter({ hasText: /^Surface/ }).click();
  await setRange(page, 'fluid-trailSize', 2.4);
  await setRange(page, 'fluid-bodyDrag', 250);
  await setRange(page, 'fluid-trailBodyDrag', 40);
  await setRange(page, 'fluid-flow', 1.5);
  await setRange(page, 'body-visibility', 0);
  await setRange(page, 'size', 1.7);
  await setRange(page, 'density', 32000);
  await setRange(page, 'volume-density', 24000);
  await page.locator('#body-distribution').selectOption('both');
  await setRange(page, 'speed', 0.7);
  await page.getByRole('button', { name: 'Ice', exact: true }).click();
  await page.getByRole('button', { name: 'Orbit view', exact: true }).click();
  await page.getByRole('button', { name: 'Toggle ground grid' }).click();
  const motionId = initial.motionSelection.options[1].id;
  await page.locator('#motion-choice').selectOption(motionId);
  await page.waitForFunction(id => window.__bodyField.getState().animation.id === id, motionId);
  const soft = await saveNew(page, 'Soft trails');
  await setRange(page, 'fluid-trailSize', 2.8);
  await expect(page.locator('#preset-status')).toContainText('Unsaved changes');
  await page.getByRole('button', { name: 'Update preset', exact: true }).click();
  await expect(page.locator('#preset-status')).toHaveText('Updated Soft trails.');
  await apply(page, baseline);
  await expect.poll(() => page.evaluate(() => window.__bodyField.getState().trails.size)).toBe(1);
  const restored = await page.evaluate(() => window.__bodyField.getState());
  expect(restored.fluid.params).toEqual(initial.fluid.params);
  expect(restored.mainDotsVisibility).toBe(34);
  expect(restored.color).toBe('white');
  expect(restored.animation.id).toBe(initial.animation.id);
  expect(restored.ground.gridVisible).toBe(false);

  await page.reload();
  await page.waitForFunction(() => window.__bodyField?.getState().ready);
  const motionPath = initial.motionSelection.options[1].path;
  await page.route(`**/${motionPath}`, route => route.abort());
  await page.locator('#preset-choice').selectOption(soft);
  await expect(page.locator('#preset-status')).toContainText('Could not apply the motion');
  await expect(page.locator('#preset-choice')).toHaveValue('');
  await expect(page.locator('#fluid-trailSize')).toHaveValue('1');
  await page.unroute(`**/${motionPath}`);
  await apply(page, soft);
  await expect.poll(() => page.evaluate(() => window.__bodyField.getState().trails.size)).toBe(2.8);
  const result = await page.evaluate(() => window.__bodyField.getState());
  expect(result.fluid.params.bodyDrag).toBe(250);
  expect(result.fluid.params.trailBodyDrag).toBe(40);
  expect(result.fluid.params.flow).toBe(1.5);
  expect(result.mainDotsVisibility).toBe(0);
  expect(result.pointSize).toBe(1.7);
  expect(result.particleCount).toBe(56000);
  expect(result.distribution).toMatchObject({ mode: 'both', surface: 32000, volume: 24000 });
  expect(result.speed).toBe(0.7);
  expect(result.color).toBe('ice');
  expect(result.animation.id).toBe(motionId);
  expect(result.fluid.interaction).toBe('orbit');
  expect(result.ground.gridVisible).toBe(true);
  expect(result.errors).toEqual([]);
  await apply(page, 'default');
  await expect(page.locator('#preset-update')).toBeDisabled();
  expect((await page.evaluate(() => window.__bodyField.getState())).fluid.params).toEqual(initial.fluid.params);
});

test('mobile preset creation handles duplicate names, cancellation, and custom defaults', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await load(page);
  await page.locator('#settings-toggle').click();
  await saveNew(page, 'Trail study');
  await page.locator('#preset-new').click();
  await page.locator('#preset-name').fill('  TRAIL STUDY  ');
  await page.getByRole('button', { name: 'Save new preset', exact: true }).click();
  await expect(page.locator('#preset-status')).toContainText('That name already exists');
  await expect(page.locator('#preset-choice option')).toHaveCount(3);
  await page.locator('#preset-cancel').click();
  await expect(page.locator('#preset-form')).toBeHidden();
  await apply(page, 'default');
  await setRange(page, 'fluid-trailSize', 3);
  await expect(page.locator('#preset-choice')).toHaveValue('');
  await apply(page, 'default');
  await expect(page.locator('#fluid-trailSize')).toHaveValue('1');
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
});

test('storage failures preserve saved presets and malformed data does not break the scene', async ({ page }) => {
  await load(page);
  const id = await saveNew(page, 'Keep this');
  await setRange(page, 'fluid-trailSize', 3);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('Storage blocked'); }; });
  await page.locator('#preset-update').click();
  await expect(page.locator('#preset-status')).toContainText('Could not save');
  await page.locator('#preset-default').click();
  await expect(page.locator('#preset-status')).toContainText('Could not save');
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).defaultId, storageKey)).toBe('default');
  await page.reload();
  await page.waitForFunction(() => window.__bodyField?.getState().ready);
  await apply(page, id);
  await expect(page.locator('#fluid-trailSize')).toHaveValue('1');
  await page.evaluate(key => localStorage.setItem(key, 'broken json'), storageKey);
  await page.reload();
  await page.waitForFunction(() => window.__bodyField?.getState().ready);
  await expect(page.locator('#preset-status')).toContainText('could not be read');
  await saveNew(page, 'Recovered');
});

test('a chosen default automatically restores settings and motion on reload, and can return to the original startup setup', async ({ page }) => {
  await load(page);
  const initial = await page.evaluate(() => window.__bodyField.getState());
  const motionId = initial.motionSelection.options[1].id;
  await setRange(page, 'fluid-trailSize', 2.3);
  await setRange(page, 'fluid-flow', 1);
  await setRange(page, 'speed', 0.7);
  await page.locator('#motion-choice').selectOption(motionId);
  await page.waitForFunction(id => window.__bodyField.getState().animation.id === id, motionId);
  const id = await saveNew(page, 'My startup');
  await page.locator('#preset-default').click();
  await expect(page.locator('#preset-status')).toHaveText('My startup will load automatically.');
  await expect(page.locator('#preset-default')).toBeDisabled();
  await expect(page.locator(`#preset-choice option[value="${id}"]`)).toContainText('Startup default');

  await page.reload();
  await expect(page.locator('#preset-status')).toHaveText('Applied My startup.');
  await expect(page.locator('#preset-choice')).toHaveValue(id);
  const restored = await page.evaluate(() => window.__bodyField.getState());
  expect(restored.trails.size).toBe(2.3);
  expect(restored.fluid.params.flow).toBe(1);
  expect(restored.speed).toBe(0.7);
  expect(restored.animation.id).toBe(motionId);

  await setRange(page, 'fluid-trailSize', 2.8);
  await page.locator('#preset-update').click();
  await page.reload();
  await expect(page.locator('#preset-status')).toHaveText('Applied My startup.');
  await expect.poll(() => page.evaluate(() => window.__bodyField.getState().trails.size)).toBe(2.8);

  await apply(page, 'default');
  await page.locator('#preset-default').click();
  await page.reload();
  await expect(page.locator('#preset-choice')).toBeEnabled();
  await expect(page.locator('#preset-choice')).toHaveValue('default');
  const reset = await page.evaluate(() => window.__bodyField.getState());
  expect(reset.fluid.params).toEqual(initial.fluid.params);
  expect(reset.animation.id).toBe(initial.animation.id);
  expect(reset.speed).toBe(initial.speed);
});
