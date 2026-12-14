import { test, expect } from '@playwright/test';

const state = page => page.evaluate(() => window.__bodyField.getState());
const measure = page => page.evaluate(() => window.__bodyField.measureFluid());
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
  await page.waitForFunction(() => window.__bodyField?.getState().fluid?.initialized);
  await page.locator('#play').click();
  await parameters(page, { flow: 0, returnStrength: 0, drag: 0, pointerStrength: 14, pointerRadius: 0.8 });
  await page.locator('#reform').click();
  await page.locator('#play').hover();
}
async function sweep(page, from, to, interval = 25) {
  await page.mouse.move(from, 390);
  await page.waitForTimeout(110);
  for (let i = 1; i <= 8; i++) {
    await page.mouse.move(from + (to - from) * i / 8, 390);
    await page.waitForTimeout(interval);
  }
}

test('hover and mouse down are inert; swipes carry particles in the movement direction and stop applying force at rest', async ({ page }) => {
  await load(page);
  await page.mouse.move(640, 390);
  await page.waitForTimeout(220);
  await page.mouse.down();
  await page.waitForTimeout(200);
  expect((await state(page)).fluid.pointerActive).toBe(false);
  expect((await measure(page)).meanSpeed).toBeLessThan(0.00001);
  await page.mouse.up();
  await sweep(page, 560, 680);
  const right = await measure(page);
  expect(right.meanVelocity[0]).toBeGreaterThan(0.01);
  await page.waitForTimeout(130);
  expect((await state(page)).fluid.pointerActive).toBe(false);
  const coasting = await measure(page);
  await page.waitForTimeout(150);
  expect((await measure(page)).meanDisplacement).toBeGreaterThan(coasting.meanDisplacement);
  await page.locator('#reform').click();
  await page.locator('#play').hover();
  await sweep(page, 680, 560);
  expect((await measure(page)).meanVelocity[0]).toBeLessThan(-0.01);
});

test('fast movement transfers a stronger force than slow movement; returning after leaving seeds a new baseline', async ({ page }) => {
  await load(page);
  // Sample the brush during motion: velocity should scale with movement speed,
  // irrespective of how long a particular browser frame takes to render.
  const slow = [], fast = [];
  for (const [interval, output] of [[90, slow], [16, fast]]) {
    await page.locator('#play').hover();
    await page.mouse.move(550, 390);
    for (let i = 1; i <= 6; i++) {
      await page.waitForTimeout(interval);
      await page.mouse.move(550 + i * 20, 390);
      await page.waitForTimeout(8);
      output.push(Math.hypot(...(await state(page)).fluid.brushes[0].velocity));
    }
  }
  const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
  expect(mean(fast)).toBeGreaterThan(mean(slow) * 1.5);
  await page.locator('#play').hover();
  await page.locator('#reform').click();
  await page.mouse.move(640, 390);
  await page.waitForTimeout(150);
  expect((await measure(page)).meanSpeed).toBeLessThan(0.00001);
});

async function fakeCamera(page) {
  await page.route('**/__hands-fixture.jpg', route => route.fulfill({
    path: new URL('./fixtures/right-hands.jpg', import.meta.url).pathname, contentType: 'image/jpeg',
  }));
  await page.addInitScript(() => {
    window.cameraCalls = 0;
    navigator.mediaDevices.getUserMedia = async constraints => {
      window.cameraCalls++; window.cameraConstraints = constraints;
      const canvas = document.createElement('canvas'); canvas.width = 720; canvas.height = 382;
      const context = canvas.getContext('2d');
      const image = new Image(); image.src = '/__hands-fixture.jpg'; await image.decode();
      window.handOffset = 0;
      window.showHands = true;
      const draw = () => {
        context.fillStyle = '#fff'; context.fillRect(0, 0, 720, 382);
        if (window.showHands) context.drawImage(image, 108 + window.handOffset, 57, 504, 267);
        window.cameraDraw = requestAnimationFrame(draw);
      };
      draw();
      window.cameraStream = canvas.captureStream(24);
      return window.cameraStream;
    };
  });
}

test('real local hand inference detects two hands, stirs with their velocity, releases on tracking loss, and stops the camera', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const assetFailures = [];
  page.on('response', response => { if (/mediapipe|hand_landmarker/.test(response.url()) && !response.ok()) assetFailures.push(response.url()); });
  await fakeCamera(page);
  await load(page);
  await parameters(page, { pointerRadius: 1, pointerStrength: 22 });
  expect(await page.evaluate(() => window.cameraCalls)).toBe(0);
  await page.locator('#hands').click();
  await page.waitForFunction(() => window.__bodyField.getState().gestureInput.frames >= 5);
  await expect.poll(async () => (await state(page)).gestureInput.hands.filter(hand => hand.present).length).toBe(2);
  expect((await state(page)).gestureInput.cameraActive).toBe(true);
  expect(await page.evaluate(() => window.cameraConstraints.audio)).toBe(false);
  await page.waitForTimeout(400);
  await page.locator('#reform').click();
  const still = await measure(page);
  const speeds = [];
  for (let i = 1; i <= 12; i++) {
    await page.evaluate(i => { window.handOffset = i * 6; }, i);
    await page.waitForTimeout(70);
    speeds.push(...(await state(page)).fluid.brushes.slice(1).map(brush => Math.hypot(...brush.velocity)));
  }
  expect(Math.max(...speeds)).toBeGreaterThan(0.1);
  const moved = await measure(page);
  expect(moved.meanVelocity[0]).toBeLessThan(still.meanVelocity[0] - 0.005);
  await page.evaluate(() => { window.showHands = false; });
  await page.waitForFunction(() => window.__bodyField.getState().gestureInput.hands.every(hand => !hand.present));
  expect((await state(page)).fluid.brushes.slice(1).every(brush => !brush.active)).toBe(true);
  await page.locator('#hands').click();
  expect((await state(page)).gestureInput.cameraActive).toBe(false);
  expect(await page.evaluate(() => window.cameraStream.getTracks().every(track => track.readyState === 'ended'))).toBe(true);
  expect(errors).toEqual([]);
  expect(assetFailures).toEqual([]);
  console.log(JSON.stringify({ still, moved, peakHandSpeed: Math.max(...speeds) }));
});

test('a denied camera leaves the scene usable and offers a working retry', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Denied for test', 'NotAllowedError'); };
  });
  await load(page);
  await page.locator('#hands').click();
  await expect(page.locator('#hands')).toHaveText('Camera denied · retry');
  expect((await state(page)).gestureInput.cameraActive).toBe(false);
  await sweep(page, 550, 670);
  expect((await measure(page)).meanSpeed).toBeGreaterThan(0.01);
  await page.locator('#hands').click();
  await expect(page.locator('#hands')).toHaveText('Camera denied · retry');
});

test('pinch focuses the hand brush, a closed fist releases it, and reacquisition cannot create a jump impulse', async ({ page }) => {
  await load(page);
  const result = await page.evaluate(async () => {
    const { HandInput } = await import('/src/hand-input.js');
    const hands = new HandInput(document.createElement('button'));
    const hand = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.55, z: 0 }));
    hand[0] = { x: 0.5, y: 0.7, z: 0 };
    for (const [i, x] of [[5, .42], [9, .48], [13, .54], [17, .60]]) {
      hand[i] = { x, y: .54, z: 0 }; hand[i + 1] = { x, y: .40, z: 0 };
      hand[i + 2] = { x, y: .32, z: 0 }; hand[i + 3] = { x, y: .24, z: 0 };
    }
    hand[4] = { ...hand[8], x: hand[8].x + .01 };
    const send = () => hands.receive({ landmarks: [structuredClone(hand)], handedness: [[{ categoryName: 'Left' }]], time: performance.now() });
    send(); const pinch = hands.brushes[0].pinching;
    for (const i of [4, 8, 12, 16, 20]) hand[i] = { x: .5, y: .64, z: 0 };
    hand[4].x = .65; send();
    const fistReleased = hands.brushes[0].time === null;
    hand[8] = { x: .5, y: .23, z: 0 }; hand[12] = { x: .53, y: .23, z: 0 };
    hand[0].x = .8; hand[9].x = .8; send();
    const reacquired = hands.brushes[0].read(performance.now());
    hands.stop();
    return { pinch, fistReleased, reacquired };
  });
  expect(result.pinch).toBe(true);
  expect(result.fistReleased).toBe(true);
  expect(result.reacquired.active).toBe(false);
});

test('canceling a pending camera request stops any stream that arrives afterward', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => new Promise(resolve => { window.resolveCamera = resolve; });
  });
  await load(page);
  await page.locator('#hands').click();
  await expect(page.locator('#hands')).toHaveText('Cancel webcam hands');
  await page.locator('#hands').click();
  await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    window.lateStream = canvas.captureStream();
    window.resolveCamera(window.lateStream);
  });
  await expect.poll(() => page.evaluate(() => window.lateStream.getTracks().every(track => track.readyState === 'ended'))).toBe(true);
  expect((await state(page)).gestureInput.cameraActive).toBe(false);
  await expect(page.locator('#hands')).toHaveText('Enable webcam hands');
});
