import { test, expect } from '@playwright/test';

const state = page => page.evaluate(() => window.__bodyField.getState());
const range = (page, id, value) => page.locator(`#${id}`).evaluate((input, value) => {
  input.value = value; input.dispatchEvent(new Event('input', { bubbles: true }));
}, value);

test('revised defaults replace cached old defaults and keep explicitly tuned values', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('body-field-default-upgrade-fixture')) {
      localStorage.setItem('body-field-demo-1:scene-parameters:v1', JSON.stringify({
        gravity: 1.2, fallSpeed: .32, armInertia: 1, captureRadius: .51, armDamping: .47, tossGain: .7, maxLaunch: 3, releaseGrace: .18,
      }));
      localStorage.setItem('body-field-default-upgrade-fixture', 'true');
    }
  });
  await page.goto('/?scene=palm-feather');
  await page.waitForFunction(() => window.__bodyField?.getState().demoScene.id === 'palm-feather');
  expect((await state(page)).demoScene.parameters).toMatchObject({
    gravity: 2.7, fallSpeed: .72, armInertia: 2, captureRadius: .51, armDamping: .47,
    tossGain: 1.15, maxLaunch: 4, tossBrake: 6, dropAcceleration: 1.8,
    releaseGrace: .45, holdTiltTolerance: .35, dropSpeed: .65, tossLiftDistance: .12,
  });
  // Choosing a former default after the upgrade is an explicit preference.
  await range(page, 'scene-gravity', 1.2);
  await page.reload();
  await page.waitForFunction(() => window.__bodyField?.getState().demoScene.id === 'palm-feather');
  expect((await state(page)).demoScene.parameters.gravity).toBe(1.2);
  expect((await state(page)).demoScene.parameters.armInertia).toBe(2);
});

test('the high-launch defaults upgrade to the moderated toss and stronger fall without changing tuned braking', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('body-field-demo-1:scene-parameters:v1', JSON.stringify({
    defaultsVersion: 3, tossGain: 1.6, maxLaunch: 5, gravity: 1.8, fallSpeed: .48, tossBrake: 8,
  })));
  await page.goto('/?scene=palm-feather');
  await page.waitForFunction(() => window.__bodyField?.getState().demoScene.id === 'palm-feather');
  expect((await state(page)).demoScene.parameters).toMatchObject({
    tossGain: 1.15, maxLaunch: 4, gravity: 2.7, fallSpeed: .72, tossBrake: 8,
  });
});

test('scene selection, preview physics, independent parameters and presets survive reload', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/');
  await page.waitForFunction(() => window.__bodyField?.getState().ready);
  const original = (await state(page)).motionSelection.options[1].id;
  await page.locator('#motion-choice').selectOption(original);
  await page.waitForFunction(id => window.__bodyField.getState().animation.id === id, original);
  await page.locator('#scene-choice').selectOption('palm-feather');
  await expect(page.locator('#scene-choice')).toBeEnabled();
  expect((await state(page)).animation.id).toBe('gJB_sBM_cAll_d08_mJB1_ch01');
  await expect(page.locator('#motion-choice')).toBeDisabled();
  await range(page, 'scene-fallSpeed', .18);
  await range(page, 'scene-gravity', 2.5);
  await range(page, 'scene-armInertia', 1.5);
  await range(page, 'scene-armDamping', .25);
  await range(page, 'scene-armLimit', 20);
  await page.locator('#preview-palm-toss').click();
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.height > 1.1);
  const flying = await state(page);
  expect(flying.demoScene.height).toBeGreaterThan(1.1);
  expect(flying.root[1]).toBeGreaterThan(1.5);
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.velocity < 0);
  expect((await state(page)).demoScene.velocity).toBeGreaterThanOrEqual(-.18);
  await page.locator('#reset-palm-scene').click();
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.height === 0);
  await page.locator('#palm-scene-controls summary').click();
  await page.locator('#preset-new').click();
  await page.locator('#preset-name').fill('Feather slow');
  await page.getByRole('button', { name: 'Save new preset', exact: true }).click();
  const savedId = await page.locator('#preset-choice').inputValue();
  await page.locator('#scene-choice').selectOption('field');
  await expect(page.locator('#motion-choice')).toBeEnabled();
  await expect(page.locator('#palm-scene-controls')).toBeHidden();
  expect((await state(page)).animation.id).toBe(original);
  await page.reload();
  await page.waitForFunction(() => window.__bodyField?.getState().ready);
  expect((await state(page)).demoScene.parameters.fallSpeed).toBe(.18);
  await page.locator('#preset-choice').selectOption(savedId);
  await expect(page.locator('#preset-status')).toHaveText('Applied Feather slow.');
  expect((await state(page)).demoScene.id).toBe('palm-feather');
  expect((await state(page)).demoScene.parameters.gravity).toBe(2.5);
  expect((await state(page)).demoScene.parameters).toMatchObject({ armInertia: 1.5, armDamping: .25, armLimit: 20 });
  expect(errors).toEqual([]);
});

test('native XR palm catches, carries, anchors recorded travel, tosses, and releases on loss', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    const matrix = (x = 0, y = 0, z = 0) => new DOMMatrix().translate(x, y, z).toFloat32Array();
    window.XRWebGLBinding = undefined;
    WebGL2RenderingContext.prototype.makeXRCompatible = async () => {};
    window.XRWebGLLayer = class {
      constructor() { this.framebuffer = null; this.framebufferWidth = 1280; this.framebufferHeight = 800; }
      getViewport() { return { x: 0, y: 0, width: 1280, height: 800 }; }
    };
    const joints = ['wrist', 'middle-finger-metacarpal', 'middle-finger-phalanx-proximal',
      'index-finger-phalanx-proximal', 'pinky-finger-phalanx-proximal', 'middle-finger-tip', 'thumb-tip', 'index-finger-tip'];
    const hand = { handedness: 'right', targetRayMode: 'tracked-pointer', hand: new Map(joints.map(name => [name, name])) };
    const session = new EventTarget();
    Object.assign(session, { inputSources: [hand], visibilityState: 'visible', environmentBlendMode: 'opaque',
      renderState: {}, enabledFeatures: ['local-floor', 'hand-tracking'], requestReferenceSpace: async () => ({}),
      updateRenderState(s) { Object.assign(this.renderState, s); },
      requestAnimationFrame(callback) { return requestAnimationFrame(time => callback(time, frame)); },
      cancelAnimationFrame: id => cancelAnimationFrame(id), end: async () => session.dispatchEvent(new Event('end')) });
    window.palmTest = { x: 0, y: 1.25, z: -.5, up: false, tracked: true, session };
    const frame = { session, getViewerPose() {
      const f = 1 / Math.tan(Math.PI / 5), near = .05, far = 50, view = matrix(0, 1.6);
      return { transform: { matrix: view }, views: [{ transform: { matrix: view }, projectionMatrix:
        [f / 1.6, 0, 0, 0, 0, f, 0, 0, 0, 0, -(far + near) / (far - near), -1, 0, 0, -2 * far * near / (far - near), 0] }] };
    }, getPose(space) { return space?.matrix ? { transform: { matrix: space.matrix } } : null; }, getJointPose(name) {
      const { x, z, up, tracked, motion } = window.palmTest; if (!tracked) return null;
      const y = motion ? motion.y + motion.speed * Math.min(motion.duration, Math.max(0, (performance.now() - motion.start) / 1000))
        : window.palmTest.y;
      const across = up ? -1 : 1;
      const local = { wrist: [0, 0, .065], 'middle-finger-metacarpal': [0, 0, .025],
        'middle-finger-phalanx-proximal': [0, 0, -.035],
        'index-finger-phalanx-proximal': [-.04 * across, 0, -.035],
        'pinky-finger-phalanx-proximal': [.04 * across, 0, -.035],
        'middle-finger-tip': [0, 0, -.14], 'thumb-tip': [-.1, 0, 0], 'index-finger-tip': [-.04, 0, -.14] }[name];
      if (!local) return null;
      const position = { x: x + local[0], y: y + local[1], z: z + local[2] };
      return { transform: { position, matrix: matrix(position.x, position.y, position.z) } };
    } };
    window.palmTest.frame = frame;
    Object.defineProperty(navigator, 'xr', { configurable: true, value: {
      isSessionSupported: async () => true, requestSession: async () => session } });
  });
  await page.goto('/?scene=palm-feather');
  await page.waitForFunction(() => window.__bodyField?.getState().demoScene.id === 'palm-feather');
  await page.locator('#play').click();
  await page.locator('#palm-debug-toggle').click();
  await page.locator('#enter-vr').click();
  await page.waitForFunction(() => window.__bodyField.getState().xrPresenting);
  await page.waitForFunction(() => window.__bodyField.getState().palmDebug.xrPanelVisible
    && window.__bodyField.getState().demoScene.debug.hands[0]?.up === -1);
  expect((await state(page)).demoScene.debug.hands[0]).toMatchObject({ palmUp: false, contact: false, reason: 'Palm is not facing up' });
  await page.evaluate(() => { window.palmTest.up = true; window.palmTest.x = .5; });
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.debug.hands[0]?.palmUp);
  expect((await state(page)).demoScene.debug.hands[0]).toMatchObject({ contact: false, reason: 'Move palm sideways under the dancer' });
  await page.evaluate(() => { window.palmTest.tracked = false; });
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.debug.hands[0]?.tracked === false);
  await expect.poll(async () => (await state(page)).palmDebug.text).toContain('Palm facing up: UNKNOWN');
  const beforeContact = (await state(page)).root;
  // Aim the real synthetic palm ray at the current recorded root's floor spot.
  await page.evaluate(() => {
    const [x, , z] = window.__bodyField.getState().root;
    const ratio = .5 / (2.3 - z);
    Object.assign(window.palmTest, { tracked: true, x: (x + .12) * ratio, y: 1.6 * (1 - ratio) + .1 * ratio });
  });
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.mode === 'supported', null, { timeout: 5000 });
  expect((await state(page)).demoScene.debug.hands[0]).toMatchObject({ palmUp: true, contact: true, held: true, reason: 'Supporting dancer' });
  await page.waitForTimeout(250);
  const afterContact = await state(page);
  afterContact.root.forEach((value, axis) => expect(Math.abs(value - beforeContact[axis])).toBeLessThan(.001));
  expect(afterContact.demoScene.supportOffset[0]).toBeCloseTo(-.12, 3);
  expect(afterContact.demoScene.supportOffset[1]).toBeCloseTo(-.1, 3);
  const start = (await state(page)).root;
  for (let i = 0; i < 10; i++) {
    await page.evaluate(() => { window.palmTest.y += .004; });
    await page.waitForTimeout(40);
  }
  await expect.poll(async () => (await state(page)).demoScene.height).toBeGreaterThan(.1);
  await page.screenshot({ path: test.info().outputPath('xr-palm-debug.png') });
  // The floor strip exposes the same toggle without leaving the headset.
  await page.evaluate(async () => {
    const THREE = await import('/node_modules/.vite/deps/three.js');
    const button = window.__bodyField.getState().floorControls.buttons.find(button => button.id === 'debug');
    const origin = new THREE.Vector3(0, 1.6, 0);
    const target = new THREE.Vector3(...button.position).sub(new THREE.Vector3(0, 0, 2.3));
    const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), target.sub(origin).normalize());
    const matrix = new THREE.Matrix4().compose(origin, rotation, new THREE.Vector3(1, 1, 1)).elements;
    const source = { targetRayMode: 'transient-pointer', targetRaySpace: { matrix } };
    window.palmTest.floorSource = source;
    window.palmTest.session.inputSources.push(source);
    window.palmTest.session.dispatchEvent(Object.assign(new Event('select'), { inputSource: source, frame: window.palmTest.frame }));
  });
  await page.waitForFunction(() => !window.__bodyField.getState().palmDebug.enabled);
  expect((await state(page)).palmDebug.xrPanelVisible).toBe(false);
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.debug.blocked === 'Floor controls active');
  await page.waitForTimeout(650);
  expect((await state(page)).demoScene.mode).toBe('supported');
  await page.evaluate(() => {
    window.palmTest.session.inputSources = window.palmTest.session.inputSources.filter(source => source !== window.palmTest.floorSource);
  });
  // The actual Basic 2 clip advances, but its world X/Z remain on the palm.
  await page.evaluate(() => document.getElementById('play').click());
  await page.waitForTimeout(650);
  const held = await state(page);
  expect(held.demoScene.mode).toBe('supported');
  expect(Math.abs(held.root[0] - start[0])).toBeLessThan(.002);
  expect(Math.abs(held.root[2] - start[2])).toBeLessThan(.002);
  expect(held.fluid.brushes.every(brush => !brush.active)).toBe(true);
  // A sustained quick lift must ride the palm, then release when it brakes.
  await page.evaluate(() => {
    window.palmTest.motion = { y: window.palmTest.y, start: performance.now(), speed: .6, duration: .4 };
  });
  await page.waitForTimeout(250);
  const lifting = (await state(page)).demoScene;
  expect(lifting.mode).toBe('supported'); expect(lifting.tosses).toBe(0);
  expect(lifting.height).toBeGreaterThan(held.demoScene.height + .35);
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.mode === 'flight');
  expect((await state(page)).demoScene.tosses).toBe(1);
  expect((await state(page)).demoScene.velocity).toBeGreaterThan(2);
  expect((await state(page)).demoScene.debug.releaseReason).toBe('Lift braked · toss');
  await page.evaluate(() => { window.palmTest.tracked = false; });
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.velocity < 0);
  const falling = await state(page);
  expect(falling.demoScene.velocity).toBeGreaterThanOrEqual(-falling.demoScene.parameters.fallSpeed);
  await page.evaluate(() => document.getElementById('reset-palm-scene').click());
  await page.evaluate(() => {
    const [x, , z] = window.__bodyField.getState().root, ratio = .5 / (2.3 - z);
    Object.assign(window.palmTest, { tracked: true, motion: null, x: x * ratio, y: 1.6 * (1 - ratio) });
  });
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.mode === 'supported');
  await page.evaluate(() => {
    window.palmTest.motion = { y: window.palmTest.y, start: performance.now(), speed: .1, duration: 1 };
  });
  await page.waitForTimeout(1200);
  const beforeDrop = (await state(page)).demoScene;
  expect(beforeDrop.mode).toBe('supported'); expect(beforeDrop.height).toBeGreaterThan(.3);
  await page.evaluate(() => {
    window.palmTest.motion = { y: window.palmTest.motion.y + .1, start: performance.now(), speed: -.8, duration: .4 };
  });
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.mode === 'flight');
  const dropped = (await state(page)).demoScene;
  expect(dropped.tosses).toBe(0); expect(dropped.debug.releaseReason).toBe('Palm dropped away');
  expect(dropped.height).toBeGreaterThan(beforeDrop.height - .04);
  expect(dropped.velocity).toBeLessThanOrEqual(0);
  await page.evaluate(() => window.palmTest.session.end());
  await page.waitForFunction(() => !window.__bodyField.getState().xrPresenting);
  expect((await state(page)).demoScene.mode).toBe('floor');
  expect(errors).toEqual([]);
});
