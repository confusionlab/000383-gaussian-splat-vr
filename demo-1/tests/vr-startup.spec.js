import { test, expect } from '@playwright/test';
import { installPortalXR } from './fixtures/portal-xr.js';

test('Combined is the default, including after restoring default settings', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#scene-choice')).toHaveValue('palm-combined');
  await expect(page.locator('#preset-new')).toBeEnabled();
  await expect(page.locator('#motion-choice')).toBeDisabled();
  await page.locator('#scene-choice').selectOption('field');
  await expect(page.locator('#scene-choice')).toHaveValue('field');
  await page.locator('#preset-choice').selectOption('default');
  await expect(page.locator('#scene-choice')).toHaveValue('palm-combined');
});

test('an explicit scene link and a saved startup preset override Combined', async ({ page }) => {
  await page.goto('/?scene=field');
  await expect(page.locator('#scene-choice')).toHaveValue('field');
  await expect(page.locator('#scene-choice')).toBeEnabled();
  await page.locator('#preset-new').click();
  await page.locator('#preset-name').fill('Original field');
  await page.getByRole('button', { name: 'Save new preset', exact: true }).click();
  await page.locator('#preset-default').click();
  await page.goto('/');
  await expect(page.locator('#preset-choice')).toBeEnabled();
  await expect(page.locator('#scene-choice')).toHaveValue('field');
  await page.goto('/?scene=palm-feather');
  await expect(page.locator('#scene-choice')).toHaveValue('palm-feather');
});

test('entering VR enables audible music from the entry gesture', async ({ page }) => {
  await installPortalXR(page);
  await page.addInitScript(() => {
    window.palmTest.tracked = false;
    const requestSession = navigator.xr.requestSession;
    navigator.xr.requestSession = (...args) => {
      window.soundAtVRRequest = {
        muted: document.getElementById('dance-music').muted,
        userActivation: navigator.userActivation.isActive,
      };
      return requestSession(...args);
    };
  });
  await page.goto('/');
  await expect(page.locator('#preset-new')).toBeEnabled();
  await expect(page.locator('#scene-choice')).toHaveValue('palm-combined');
  expect(await page.locator('#dance-music').evaluate(audio => audio.muted)).toBe(true);
  await page.locator('#enter-vr').click();
  await page.waitForFunction(() => {
    const s = window.__bodyField.getState();
    return s.xrPresenting && s.playback.soundEnabled && !s.playback.muted && !s.playback.audioPaused;
  });
  expect(await page.evaluate(() => window.soundAtVRRequest)).toEqual({ muted: false, userActivation: true });
  await expect(page.locator('#enter-vr')).toBeHidden();
  const time = await page.locator('#dance-music').evaluate(audio => audio.currentTime);
  await page.waitForFunction(time => document.getElementById('dance-music').currentTime > time + .15, time);
  expect(await page.evaluate(() => window.__bodyField.getState().playback.error)).toBe(null);
});
