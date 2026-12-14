import { test, expect } from '@playwright/test';

test('scene debug toggle shows camera-off guidance, persists, and hides outside the scene', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?scene=palm-feather');
  await page.waitForFunction(() => window.__bodyField?.getState().demoScene.id === 'palm-feather');
  await expect(page.locator('#palm-debug-panel')).toBeHidden();
  await page.locator('#palm-debug-toggle').click();
  await expect(page.locator('#palm-debug-panel')).toBeVisible();
  await expect(page.locator('#palm-debug-text')).toContainText('Camera is off');
  await expect(page.locator('#palm-debug-text')).toContainText('Press Enable webcam hands');
  await page.screenshot({ path: test.info().outputPath('desktop-palm-debug.png') });
  expect(await page.evaluate(() => window.__bodyField.getState().gestureInput.cameraActive)).toBe(false);
  await page.reload();
  await page.waitForFunction(() => window.__bodyField?.getState().palmDebug.visible);
  await expect(page.locator('#palm-debug-toggle')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#scene-choice').selectOption('field');
  await expect(page.locator('#palm-debug-panel')).toBeHidden();
  await expect(page.locator('#palm-debug-toggle')).toBeHidden();
  await page.locator('#scene-choice').selectOption('palm-feather');
  await expect(page.locator('#palm-debug-panel')).toBeVisible();
  await page.locator('#palm-debug-toggle').click();
  await expect(page.locator('#palm-debug-panel')).toBeHidden();
  expect(await page.evaluate(() => window.__bodyField.getState().palmDebug.markersVisible)).toBe(false);
  expect(errors).toEqual([]);
});
