import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { Matrix4, Quaternion, Vector3 } from 'three';

// Real bind poses provide all five articulated fingers for the overlay fixture.
const handRig = Object.fromEntries(['left', 'right'].map(side => {
  const buffer = readFileSync(new URL(`../public/models/xr-hands/${side}.glb`, import.meta.url));
  const gltf = JSON.parse(buffer.subarray(20, 20 + buffer.readUInt32LE(12)).toString());
  return [side, Object.fromEntries(gltf.skins[0].joints.map(index => {
    const node = gltf.nodes[index];
    return [node.name, new Matrix4().compose(new Vector3(...node.translation),
      new Quaternion(...node.rotation), new Vector3(...(node.scale || [1, 1, 1]))).toArray()];
  }))];
}));

// Synthetic WebXR transport only. The app's session setup, joint mapping and
// GPU simulation all run normally; this does not validate headset tracking.
test('open XR hands move particles from the initial viewing distance without a pinch', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(handRig => {
    const matrix = (x = 0, y = 0, z = 0) => new DOMMatrix().translate(x, y, z).toFloat32Array();
    window.XRWebGLBinding = undefined;
    WebGL2RenderingContext.prototype.makeXRCompatible = async () => {};
    window.XRWebGLLayer = class {
      constructor() { this.framebuffer = null; this.framebufferWidth = 1280; this.framebufferHeight = 800; }
      getViewport() { return { x: 0, y: 0, width: 1280, height: 800 }; }
    };
    const hand = { handedness: 'left', targetRayMode: 'tracked-pointer',
      hand: new Map(Object.keys(handRig.left).map(name => [name, { name, side: 'left' }])) };
    const session = new EventTarget();
    Object.assign(session, {
      inputSources: [hand], visibilityState: 'visible', environmentBlendMode: 'opaque', renderState: {},
      enabledFeatures: ['local-floor', 'hand-tracking'],
      requestReferenceSpace: async () => ({}),
      updateRenderState(state) { Object.assign(this.renderState, state); },
      requestAnimationFrame(callback) { return requestAnimationFrame(time => callback(time, frame)); },
      cancelAnimationFrame: id => cancelAnimationFrame(id),
      end: async () => session.dispatchEvent(new Event('end')),
    });
    window.xrTest = { x: -0.08, tracked: true, closed: false, session, hand };
    const frame = {
      session,
      getViewerPose() {
        // One synthetic eye is enough to exercise Three's immersive rendering.
        const f = 1 / Math.tan(Math.PI / 5), near = .05, far = 50;
        const viewMatrix = new DOMMatrix().translate(0, 1.6, 0)
          .rotate(window.xrTest.lookDown === true ? -55 : (window.xrTest.lookDown || 0), 0, 0).toFloat32Array();
        return { transform: { matrix: viewMatrix }, views: [{
          transform: { matrix: viewMatrix },
          projectionMatrix: [f / 1.6, 0, 0, 0, 0, f, 0, 0,
            0, 0, -(far + near) / (far - near), -1, 0, 0, -2 * far * near / (far - near), 0],
        }] };
      },
      getPose(space) { return space?.matrix ? { transform: { matrix: space.matrix } } : null; },
      getJointPose({ name, side }) {
        const { x, tracked, closed, missingJoint, restRig } = window.xrTest;
        if (!tracked || name === missingJoint) return null;
        const rest = handRig[side];
        const wrist = rest.wrist;
        const pose = new DOMMatrix().translate(x + (side === 'right' ? .22 : 0), 1.27, -.5)
          .rotate(0, 0, 180).rotate(0, 90, 0).translate(-wrist[12], -wrist[13], -wrist[14])
          .multiply(new DOMMatrix(rest[name]));
        // Open hand: thumb/index remain separated throughout the sweep.
        const positions = {
          wrist: [x, 1.27, -.5], 'middle-finger-metacarpal': [x, 1.35, -.5],
          'middle-finger-phalanx-proximal': [x, 1.4, -.5],
          'thumb-tip': [x + .1, 1.47, -.5], 'index-finger-tip': [x, 1.47, -.5],
          'middle-finger-tip': [x, closed ? 1.31 : 1.5, -.5],
        };
        if (positions[name] && !restRig) {
          [pose.m41, pose.m42, pose.m43] = positions[name];
        }
        return { transform: { position: { x: pose.m41, y: pose.m42, z: pose.m43 }, matrix: pose.toFloat32Array() } };
      },
    };
    window.xrTest.frame = frame;
    Object.defineProperty(navigator, 'xr', { configurable: true, value: {
      isSessionSupported: async () => true,
      requestSession: async (mode, options) => { window.xrTest.options = options; return session; },
    } });
  }, handRig);
  await page.goto('/');
  await page.waitForFunction(() => window.__bodyField?.getState().fluid?.initialized);
  await page.locator('#play').click();
  await page.evaluate(() => {
    for (const [key, value] of Object.entries({ flow: 0, returnStrength: 0, drag: 0, pointerRadius: .8 })) {
      const input = document.getElementById(`fluid-${key}`);
      input.value = value; input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  await page.locator('#reform').click();
  await page.locator('#enter-vr').click();
  await page.waitForFunction(() => window.__bodyField.getState().xrPresenting && window.__bodyField.getState().gestureInput.xrHands === 1);
  await page.waitForFunction(() => window.__bodyField.getState().gestureInput.overlay.loaded
    && window.__bodyField.getState().gestureInput.overlay.hands.some(hand => hand.visible));
  expect(await page.evaluate(() => window.__bodyField.getState().gestureInput.overlay)).toMatchObject({
    color: '#ffffff', opacity: .1, error: null, style: 'mesh',
    hands: expect.arrayContaining([{ handedness: 'left', visible: true, joints: 25 },
      { handedness: 'right', visible: false, joints: 25 }]),
  });
  await page.screenshot({ path: test.info().outputPath('xr-hand-interaction.png') });
  const particleHands = await page.evaluate(() => window.__bodyField.getState().gestureInput.overlay.particles);
  expect(particleHands.hands.find(hand => hand.side === 'left').surface).toBe(0);
  expect(particleHands.hands.find(hand => hand.side === 'left')).not.toHaveProperty('forearm');
  expect(await page.evaluate(() => window.__bodyField.getState().gestureInput.overlay.parameters.opacity)).toBe(100);
  expect(particleHands.totalBirths).toBe(0);
  expect(await page.evaluate(() => window.xrTest.options.optionalFeatures)).toContain('hand-tracking');
  expect(await page.evaluate(() => window.__bodyField.getState().fluid.brushes[0].physical)).toBe(false);
  expect(await page.evaluate(() => window.__bodyField.getState().fluid.brushes[0].screenSpace)).toBe(true);
  expect(await page.evaluate(() => window.__bodyField.measureFluid().meanSpeed)).toBeLessThan(.00001);
  for (let i = 1; i <= 12; i++) {
    await page.evaluate(i => { window.xrTest.x = -.08 + i * (.16 / 12); }, i);
    await page.waitForTimeout(30);
  }
  const moved = await page.evaluate(() => window.__bodyField.measureFluid());
  expect(moved.finite).toBe(true);
  expect(moved.meanVelocity[0]).toBeGreaterThan(.01);
  expect(await page.evaluate(() => window.__bodyField.getState().gestureInput.overlay.particles.totalBirths)).toBe(0);
  // Mesh hands can generate trails independently of their surface rendering.
  await page.evaluate(() => {
    const input = document.getElementById('hand-trailRate'); input.value = 1000;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  for (let i = 1; i <= 12; i++) {
    await page.evaluate(i => { window.xrTest.x = .08 - i * (.16 / 12); }, i);
    await page.waitForTimeout(30);
  }
  expect(await page.evaluate(() => window.__bodyField.getState().gestureInput.overlay.particles.totalBirths)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.__bodyField.getState().gestureInput.overlay.style)).toBe('mesh');
  await page.evaluate(() => {
    const input = document.getElementById('hand-trailRate'); input.value = 0;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(await page.evaluate(() => window.__bodyField.getState().playing)).toBe(false);
  await page.waitForTimeout(120);
  expect(await page.evaluate(() => window.__bodyField.getState().fluid.brushes[0].active)).toBe(false);
  await page.evaluate(() => { window.xrTest.closed = true; });
  await page.waitForFunction(() => window.__bodyField.getState().gestureInput.xrHands === 0);
  expect(await page.evaluate(() => window.__bodyField.getState().gestureInput.overlay.hands.find(hand => hand.handedness === 'left').visible)).toBe(true);
  await page.evaluate(() => {
    window.xrTest.closed = false;
    window.xrTest.session.inputSources.push({ ...window.xrTest.hand, handedness: 'right',
      hand: new Map([...window.xrTest.hand.hand.keys()].map(name => [name, { name, side: 'right' }])) });
  });
  await page.waitForFunction(() => window.__bodyField.getState().gestureInput.xrHands === 2);
  await page.waitForFunction(() => window.__bodyField.getState().gestureInput.overlay.hands.every(hand => hand.visible));
  await page.evaluate(() => { window.xrTest.missingJoint = 'pinky-finger-tip'; });
  await page.waitForFunction(() => window.__bodyField.getState().gestureInput.overlay.hands.every(hand => !hand.visible));
  await page.evaluate(() => {
    window.xrTest.missingJoint = null;
    window.xrTest.restRig = true;
    window.xrTest.lookDown = -35;
    document.getElementById('mesh-toggle').click();
  });
  await page.waitForFunction(() => window.__bodyField.getState().renderMode === 'mesh'
    && window.__bodyField.getState().gestureInput.overlay.hands.every(hand => hand.visible));
  await page.screenshot({ path: test.info().outputPath('xr-particle-hand-overlays.png') });
  await page.evaluate(() => { window.xrTest.lookDown = false; });
  await page.evaluate(() => document.getElementById('mesh-toggle').click());
  await page.evaluate(() => { window.xrTest.closed = false; window.xrTest.tracked = false; });
  await page.waitForTimeout(60);
  expect(await page.evaluate(() => window.__bodyField.getState().gestureInput.xrHands)).toBe(0);
  expect(await page.evaluate(() => window.__bodyField.getState().gestureInput.overlay.hands.every(hand => !hand.visible))).toBe(true);
  expect(await page.evaluate(() => window.__bodyField.getState().fluid.brushes.every(brush => !brush.active))).toBe(true);
  const floor = () => page.evaluate(() => window.__bodyField.getState().floorControls);
  expect((await floor()).visible).toBe(true);
  expect((await floor()).buttons.map(button => button.id)).toEqual(['play', 'selector', 'scene', 'hands']);
  const pressFloor = async (id, controller = false) => page.evaluate(async ({ id, controller }) => {
    const THREE = await import('/node_modules/.vite/deps/three.js');
    const button = window.__bodyField.getState().floorControls.buttons.find(button => button.id === id);
    const origin = new THREE.Vector3(0, 1.6, 0);
    const target = new THREE.Vector3(...button.position).sub(new THREE.Vector3(0, 0, 2.3));
    const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), target.sub(origin).normalize());
    const matrix = new THREE.Matrix4().compose(origin, rotation, new THREE.Vector3(1, 1, 1)).elements;
    const source = { targetRayMode: controller ? 'tracked-pointer' : 'transient-pointer',
      targetRaySpace: { matrix }, ...(controller ? { gamepad: { buttons: [], axes: [] } } : {}) };
    // Natural input follows two persistent hand entries, as on Vision Pro.
    const session = window.xrTest.session, previous = session.inputSources;
    session.inputSources = [...previous, source];
    session.dispatchEvent(Object.assign(new Event('select'), { inputSource: source, frame: window.xrTest.frame }));
    session.inputSources = previous;
  }, { id, controller });
  await pressFloor('hands');
  await page.waitForFunction(() => window.__bodyField.getState().gestureInput.overlay.style === 'particles');
  expect(await page.evaluate(() => window.__bodyField.getState().gestureInput.overlay.particles.trails)).toBe(0);
  await pressFloor('hands');
  await page.waitForFunction(() => window.__bodyField.getState().gestureInput.overlay.style === 'mesh');
  await pressFloor('play', true);
  await page.waitForFunction(() => window.__bodyField.getState().playing);
  await pressFloor('play');
  await page.waitForFunction(() => !window.__bodyField.getState().playing);
  const originalMotion = await page.evaluate(() => window.__bodyField.getState().animation.id);
  await pressFloor('selector');
  await page.waitForFunction(() => window.__bodyField.getState().floorControls.buttons.length === 9);
  const nextMotion = await page.evaluate(() => window.__bodyField.getState().motionSelection.options
    .find(option => option.id !== window.__bodyField.getState().animation.id));
  await page.evaluate(() => { window.xrTest.lookDown = true; });
  await page.waitForTimeout(100);
  await page.screenshot({ path: test.info().outputPath('xr-floor-animation-menu.png') });
  await pressFloor(`motion:${nextMotion.id}`);
  await page.waitForFunction(id => window.__bodyField.getState().animation.id === id
    && !window.__bodyField.getState().motionSelection.pendingId, nextMotion.id);
  expect((await floor()).menuOpen).toBe(false);
  expect((await floor()).motionId).toBe(nextMotion.id);
  await expect(page.locator('#motion-choice')).toHaveValue(nextMotion.id);
  expect(await page.evaluate(() => window.__bodyField.getState().playing)).toBe(false);
  const retryMotion = await page.evaluate(({ originalMotion, nextId }) => window.__bodyField.getState().motionSelection.options
    .find(option => option.id !== originalMotion && option.id !== nextId), { originalMotion, nextId: nextMotion.id });
  await page.route(`**/${retryMotion.path}`, route => route.abort());
  await pressFloor('selector');
  await page.waitForFunction(() => window.__bodyField.getState().floorControls.buttons.length === 9);
  await pressFloor(`motion:${retryMotion.id}`);
  await page.waitForFunction(() => !!window.__bodyField.getState().floorControls.error);
  expect((await floor()).motionId).toBe(nextMotion.id);
  await page.unroute(`**/${retryMotion.path}`);
  await pressFloor('selector');
  await page.waitForFunction(() => window.__bodyField.getState().floorControls.buttons.length === 9);
  await pressFloor(`motion:${retryMotion.id}`);
  await page.waitForFunction(id => window.__bodyField.getState().animation.id === id
    && !window.__bodyField.getState().floorControls.pending, retryMotion.id);
  expect((await floor()).error).toBe(null);
  await page.screenshot({ path: test.info().outputPath('xr-floor-controls.png') });
  await pressFloor('scene');
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.id === 'palm-feather'
    && window.__bodyField.getState().floorControls.motionId === 'gJB_sBM_cAll_d08_mJB1_ch01');
  expect((await floor()).motionId).toBe('gJB_sBM_cAll_d08_mJB1_ch01');
  await page.waitForFunction(() => window.__bodyField.getState().floorControls.buttons
    .some(button => button.id === 'scene' && button.label.includes('Palm / Feather')));
  await pressFloor('scene');
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.id === 'palm-portal');
  await pressFloor('scene');
  await page.waitForFunction(() => window.__bodyField.getState().demoScene.id === 'palm-combined');
  await pressFloor('scene');
  await page.waitForFunction(id => window.__bodyField.getState().demoScene.id === 'field'
    && window.__bodyField.getState().floorControls.motionId === id, retryMotion.id);
  expect((await floor()).motionId).toBe(retryMotion.id);
  await page.evaluate(() => window.xrTest.session.end());
  await page.waitForFunction(() => !window.__bodyField.getState().xrPresenting);
  expect(await page.evaluate(() => window.__bodyField.getState().gestureInput.overlay.hands.every(hand => !hand.visible))).toBe(true);
  expect((await floor()).visible).toBe(false);
  expect(errors).toEqual([]);
});
