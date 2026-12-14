export async function installPortalXR(page) {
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
}
