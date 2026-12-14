import { test, expect } from '@playwright/test';

test('mesh hand opacity defaults to 10%, adjusts live, and blends once across overlap and consecutive frames', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.route('**/__hand-opacity-qa', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Hand opacity QA</title>' }));
  await page.goto('/__hand-opacity-qa');
  const samples = await page.evaluate(async () => {
    const THREE = await import('/node_modules/.vite/deps/three.js');
    const { XRHandOverlay } = await import('/src/xr-hand-overlay.js');
    const renderer = new THREE.WebGLRenderer({ stencil: true });
    renderer.setSize(64, 32);
    const target = new THREE.WebGLRenderTarget(64, 32, { type: THREE.FloatType, stencilBuffer: true });
    const scene = new THREE.Scene(), overlay = new XRHandOverlay(new THREE.Group());
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 10);
    camera.position.z = 2;
    const geometry = new THREE.PlaneGeometry(1.3, 1.3);
    const surfaces = Array.from({ length: 5 }, () => {
      const mesh = new THREE.Mesh(geometry, overlay.material);
      scene.add(mesh); return mesh;
    });
    const read = (count, crossed = false, colored = false) => {
      surfaces.forEach((mesh, index) => {
        mesh.visible = index < count;
        mesh.position.set(crossed ? (index % 2 ? .25 : -.25) : 0, 0, -index * .02);
      });
      renderer.setClearColor(colored ? new THREE.Color().setRGB(.2, .3, .4) : 0, colored ? 1 : 0);
      renderer.setRenderTarget(target); renderer.render(scene, camera);
      return [11, 32, 52].map(x => {
        const pixel = new Float32Array(4);
        renderer.readRenderTargetPixels(target, x, 16, 1, 1, pixel);
        return [...pixel];
      });
    };
    const single = read(1), layered = read(5), crossed = read(2, true);
    const repeated = read(5), empty = read(0), returned = read(2);
    const coloredSingle = read(1, false, true), coloredOverlap = read(5, false, true);
    overlay.setParameters({ meshOpacity: 35 }); const adjusted = read(5);
    overlay.setParameters({ meshOpacity: 0 }); const hidden = read(5);
    renderer.setRenderTarget(null); target.dispose(); geometry.dispose(); overlay.material.dispose(); renderer.dispose();
    return { single, layered, crossed, repeated, empty, returned, coloredSingle, coloredOverlap, adjusted, hidden };
  });
  const center = samples.single[1];
  expect(center[3]).toBeCloseTo(.1, 6);
  for (const key of ['layered', 'crossed', 'repeated', 'returned']) {
    samples[key][1].forEach((value, channel) => expect(value).toBeCloseTo(center[channel], 6));
  }
  // Both single-hand regions and their overlap have exactly the same alpha.
  for (const pixel of samples.crossed) expect(pixel[3]).toBeCloseTo(.1, 6);
  expect(samples.empty[1][3]).toBe(0);
  samples.coloredOverlap[1].forEach((value, channel) => expect(value).toBeCloseTo(samples.coloredSingle[1][channel], 6));
  expect(samples.coloredSingle[1][0]).toBeCloseTo(.2 * .9 + .1, 5);
  expect(samples.coloredSingle[1][1]).toBeCloseTo(.3 * .9 + .1, 5);
  expect(samples.coloredSingle[1][2]).toBeCloseTo(.4 * .9 + .1, 5);
  expect(samples.adjusted[1][3]).toBeCloseTo(.35, 6);
  expect(samples.hidden[1][3]).toBe(0);
  expect(errors).toEqual([]);
});
