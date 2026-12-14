import { test, expect } from '@playwright/test';

const state = page => page.evaluate(() => window.__bodyField.getState());
async function load(page) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await page.waitForFunction(() => window.__bodyField?.getState().ready);
  return errors;
}
async function setRange(page, id, value) {
  await page.locator(`#${id}`).evaluate((input, value) => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

test('AIST motion follows music through pause, speed, seeking, restart, and the loop boundary', async ({ page }) => {
  const errors = await load(page);
  let s = await state(page);
  expect(s.animation.id).toBe('gJB_sBM_cAll_d08_mJB1_ch01');
  expect(s.animation.duration).toBeCloseTo(640 / 60, 6);
  expect(s.playback.muted).toBe(true);
  await page.getByRole('button', { name: 'Enable music', exact: true }).click();
  await page.waitForFunction(() => window.__bodyField.getState().playback.clock === 'audio');
  s = await state(page);
  expect(s.playback.soundEnabled).toBe(true);
  expect(s.playback.muted).toBe(false);
  expect(s.playback.audioPaused).toBe(false);
  expect(s.animation.time).toBeCloseTo(s.playback.time, 5);
  const started = s.playback.audioTime;
  await page.waitForFunction(start => window.__bodyField.getState().playback.audioTime > start + 0.4, started);
  await page.getByRole('button', { name: 'Pause dance', exact: true }).click();
  const paused = await state(page);
  expect(paused.playback.audioPaused).toBe(true);
  // More than one rendered frame, so this catches motion continuing while paused.
  const steps = paused.fluid.steps;
  await page.waitForFunction(start => window.__bodyField.getState().fluid.steps > start + 12, steps);
  s = await state(page);
  expect(s.animation.time).toBe(paused.animation.time);
  expect(s.playback.audioTime).toBeCloseTo(paused.playback.audioTime, 3);
  await page.locator('summary').filter({ hasText: /^Playback/ }).click();
  await setRange(page, 'motion-seek', 4);
  s = await state(page);
  expect(s.animation.time).toBeCloseTo(4, 3);
  expect(s.playback.audioTime).toBeCloseTo(4, 3);
  for (const speed of [0.5, 1.5]) {
    await setRange(page, 'speed', speed);
    expect(await page.locator('#dance-music').evaluate(audio => audio.playbackRate)).toBe(speed);
  }
  await page.getByRole('button', { name: 'Restart dance & music' }).click();
  s = await state(page);
  expect(s.animation.time).toBe(0);
  expect(s.playback.audioTime).toBe(0);
  expect(s.playing).toBe(false);
  await setRange(page, 'motion-seek', 10.2);
  expect((await state(page)).playback.audioTime).toBeCloseTo(10.2, 2);
  await page.getByRole('button', { name: 'Play dance', exact: true }).click();
  await page.waitForFunction(() => {
    const s = window.__bodyField.getState();
    return s.playback.clock === 'audio' && s.playback.audioTime > 0.15 && s.playback.audioTime < 1 && s.animation.time < 1;
  });
  s = await state(page);
  expect(s.playing).toBe(true);
  expect(s.animation.time).toBeCloseTo(s.playback.time, 5);
  expect(s.playback.error).toBe(null);
  expect(s.particleCount).toBe(8000);
  expect(s.renderedPoints).toBeGreaterThanOrEqual(s.particleCount);
  expect(errors).toEqual([]);
  console.log(JSON.stringify({ animation: s.animation, playback: s.playback }));
});

test('mobile music and playback controls fit and work', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors = await load(page);
  await expect(page.getByRole('button', { name: 'Enable music', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Pause dance', exact: true }).click();
  await page.getByRole('button', { name: 'Adjust field' }).click();
  await page.locator('summary').filter({ hasText: /^Playback/ }).click();
  await expect(page.getByRole('slider', { name: 'Dance position', exact: true })).toBeVisible();
  const initialHand = (await state(page)).hand;
  await setRange(page, 'motion-seek', 4);
  const s = await state(page);
  expect(s.animation.time).toBeCloseTo(4, 3);
  expect(s.hand.every(Number.isFinite)).toBe(true);
  expect(s.hand).not.toEqual(initialHand);
  expect(s.foot.every(Number.isFinite)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  await page.getByRole('button', { name: 'Restart dance & music' }).click();
  expect((await state(page)).animation.time).toBe(0);
  await page.getByRole('button', { name: 'Close settings' }).click();
  expect(errors).toEqual([]);
});

test('blocked autoplay keeps a silent preview and recovers on the sound gesture', async ({ page }) => {
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (this.muted) return Promise.reject(new DOMException('Autoplay blocked for verification', 'NotAllowedError'));
      return play.call(this);
    };
  });
  const errors = await load(page);
  await page.waitForFunction(() => window.__bodyField.getState().animation.time > 0.2);
  expect((await state(page)).playback.clock).toBe('silent');
  await page.getByRole('button', { name: 'Enable music', exact: true }).click();
  await page.waitForFunction(() => window.__bodyField.getState().playback.clock === 'audio');
  const s = await state(page);
  expect(s.playback.muted).toBe(false);
  expect(s.playback.error).toBe(null);
  expect(s.animation.time).toBeCloseTo(s.playback.time, 5);
  expect(errors).toEqual([]);
});

test('missing local music keeps the motion preview usable', async ({ page }) => {
  await page.route('**/audio/aist-*.m4a', route => route.abort());
  const errors = await load(page);
  await page.waitForFunction(() => window.__bodyField.getState().playback.error);
  const before = (await state(page)).animation.time;
  await page.waitForFunction(start => window.__bodyField.getState().animation.time > start + 0.2, before);
  await page.getByRole('button', { name: 'Pause dance', exact: true }).click();
  expect((await state(page)).playback.audioPaused).toBe(true);
  expect(errors).toEqual([]);
});

test('all five dropdown takes switch motion and audio while preserving playback settings', async ({ page }) => {
  const errors = await load(page);
  await page.getByRole('button', { name: 'Pause dance', exact: true }).click();
  await page.getByRole('button', { name: 'Enable music', exact: true }).click();
  await setRange(page, 'speed', 0.5);
  const picker = page.getByRole('combobox', { name: 'Motion capture', exact: true });
  const options = (await state(page)).motionSelection.options;
  expect(options).toHaveLength(5);
  await expect(picker.locator('option')).toHaveCount(5);
  const poses = [];
  for (const option of [...options.slice(1), options[0]]) {
    await picker.selectOption(option.id);
    await page.waitForFunction(id => {
      const s = window.__bodyField.getState();
      return s.animation.id === id && !s.motionSelection.pendingId;
    }, option.id);
    let s = await state(page);
    expect(s.animation.duration).toBeCloseTo(option.duration, 5);
    expect(s.animation.time).toBe(0);
    expect(s.playing).toBe(false);
    expect(s.speed).toBe(0.5);
    expect(s.playback.soundEnabled).toBe(true);
    expect(s.playback.muted).toBe(false);
    expect(s.playback.audioPaused).toBe(true);
    expect(s.playback.audioUrl).toContain(`aist-${option.id}.m4a`);
    expect(await page.locator('#dance-music').count()).toBe(1);
    await page.locator('summary').filter({ hasText: /^Playback/ }).evaluate(summary => { summary.parentElement.open = true; });
    await setRange(page, 'motion-seek', 4);
    s = await state(page);
    poses.push(s.hand);
    expect(s.foot.every(Number.isFinite)).toBe(true);
    expect(s.foot[1]).toBeGreaterThan(-0.2);
    expect(s.foot[1]).toBeLessThan(3);
    expect(s.playback.audioTime).toBeCloseTo(4, 3);
  }
  // Distinct recordings must produce distinct poses, not just different labels.
  expect(new Set(poses.map(pose => pose.map(x => x.toFixed(3)).join(','))).size).toBe(5);
  await page.getByRole('button', { name: 'Play dance', exact: true }).click();
  await page.waitForFunction(() => window.__bodyField.getState().playback.clock === 'audio');
  const s = await state(page);
  expect(s.playback.rate).toBe(0.5);
  expect(s.animation.time).toBeCloseTo(s.playback.time, 5);
  expect(errors).toEqual([]);
});

test('a slow earlier selection cannot override the last dropdown choice, and loading failure can be retried', async ({ page }) => {
  const errors = await load(page);
  const options = (await state(page)).motionSelection.options;
  const picker = page.getByRole('combobox', { name: 'Motion capture', exact: true });
  const slowPath = `**/${options[1].path}`;
  await page.route(slowPath, async route => {
    await new Promise(resolve => setTimeout(resolve, 700));
    await route.continue();
  });
  const delayedResponse = page.waitForResponse(response => response.url().endsWith(options[1].path));
  await picker.selectOption(options[1].id);
  await picker.selectOption(options[2].id);
  await page.waitForFunction(id => window.__bodyField.getState().animation.id === id, options[2].id);
  await (await delayedResponse).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect((await state(page)).animation.id).toBe(options[2].id);
  await page.unroute(slowPath);

  const failedPath = `**/${options[3].path}`;
  await page.route(failedPath, route => route.fulfill({ status: 503, body: 'Unavailable' }));
  await picker.selectOption(options[3].id);
  await expect(page.getByRole('status').filter({ hasText: 'Could not load that motion' })).toBeVisible();
  expect((await state(page)).animation.id).toBe(options[2].id);
  await expect(picker).toHaveValue(options[2].id);
  await page.unroute(failedPath);
  await picker.selectOption(options[3].id);
  await page.waitForFunction(id => window.__bodyField.getState().animation.id === id, options[3].id);
  await page.waitForFunction(() => window.__bodyField.getState().playback.clock === 'audio');
  expect((await state(page)).playback.audioUrl).toContain(options[3].id);
  expect((await state(page)).motionSelection.error).toBe(null);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Adjust field' }).click();
  await expect(picker).toBeVisible();
  await picker.selectOption(options[4].id);
  await page.waitForFunction(id => window.__bodyField.getState().animation.id === id, options[4].id);
  await page.waitForFunction(() => window.__bodyField.getState().playback.clock === 'audio');
  const s = await state(page);
  expect(s.playing).toBe(true);
  expect(s.animation.time).toBeCloseTo(s.playback.time, 5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  expect(errors).toEqual([]);
});
