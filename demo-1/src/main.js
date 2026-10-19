import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { ModernDance } from './dance.js';
import { createSurfaceParticles } from './particles.js';
import './style.css';

const $ = id => document.getElementById(id);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 0.05, 50);
const desktopPosition = new THREE.Vector3(0, 1.12, 4.1);
const desktopTarget = new THREE.Vector3(0, 0.92, 0);
camera.position.copy(desktopPosition);
const dolly = new THREE.Group();
scene.add(dolly);
dolly.add(camera);
let renderer;
let dance, mesh, points;
let playing = true, elapsed = 0, speed = 1, lastTime;
let session = null;
const errors = [];

try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
} catch (error) {
  $('load-message').textContent = 'WebGL is unavailable. Enable hardware acceleration and reload.';
  throw error;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.domElement.setAttribute('aria-label', 'A human dancing in a black world, rendered entirely as soft surface dots');
$('world').append(renderer.domElement);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(desktopTarget);
controls.enableDamping = true;
controls.enablePan = false;
controls.minDistance = 1.7;
controls.maxDistance = 8;
controls.minPolarAngle = 0.15;
controls.maxPolarAngle = Math.PI * 0.85;
controls.update();

function resetView() {
  camera.position.copy(desktopPosition);
  controls.target.copy(desktopTarget);
  controls.update();
}

function resize() {
  camera.aspect = innerWidth / innerHeight;
  // Reserve room for the title above and the controls below on small screens.
  const mobile = innerWidth < 650;
  const stageHeight = Math.max(180, innerHeight - 435);
  camera.fov = mobile
    ? THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(1.9 * innerHeight / (2 * 4.1 * stageHeight))), 44, 78)
    : 38;
  camera.setViewOffset(innerWidth, innerHeight, 0, mobile ? 30 : 0, innerWidth, innerHeight);
  renderer.setSize(innerWidth, innerHeight);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
}
addEventListener('resize', resize);
resize();

async function loadDancer() {
  try {
    const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/dancer.glb`);
    const model = gltf.scene;
    scene.add(model);
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const height = box.max.y - box.min.y;
    model.scale.multiplyScalar(1.75 / height);
    model.updateMatrixWorld(true);
    box.setFromObject(model);
    model.position.x -= (box.max.x + box.min.x) / 2;
    model.position.z -= (box.max.z + box.min.z) / 2;
    model.position.y -= box.min.y;
    model.updateMatrixWorld(true);
    model.traverse(object => { if (object.isSkinnedMesh) mesh = object; });
    if (!mesh) throw new Error('The human model has no skinned mesh.');
    dance = new ModernDance(model, mesh.skeleton);
    points = createSurfaceParticles(mesh);
    const selectedColor = document.querySelector('.swatch.active').dataset.color;
    points.material.uniforms.uTint.value.set(colors[selectedColor]);
    points.material.uniforms.uNatural.value = selectedColor === 'natural' ? 1 : 0;
    dance.update(0);
    mesh.skeleton.update();
    $('loader').classList.add('loaded');
    $('loader').setAttribute('aria-hidden', 'true');
    document.body.dataset.ready = 'true';
  } catch (error) {
    errors.push(error.message);
    console.error('Unable to load dancer:', error);
    $('load-message').textContent = 'The human could not load. Please reload to try again.';
    document.querySelector('.loading-orbit').style.display = 'none';
  }
}
loadDancer();

function togglePlayback() {
  playing = !playing;
  $('play').setAttribute('aria-label', playing ? 'Pause dance' : 'Play dance');
  $('play-label').textContent = playing ? 'Pause' : 'Play';
  $('play-icon').textContent = playing ? 'Ⅱ' : '▷';
  $('motion-status').textContent = playing ? 'MODERN GROOVE' : 'MOTION PAUSED';
}
$('play').addEventListener('click', togglePlayback);
$('speed').addEventListener('change', event => { speed = Number(event.target.value); });
$('reset').addEventListener('click', resetView);
for (const id of ['size', 'density']) {
  const input = $(id);
  const update = () => {
    const value = Number(input.value);
    input.style.setProperty('--fill', `${(value - Number(input.min)) / (Number(input.max) - Number(input.min)) * 100}%`);
    if (id === 'size') {
      $('size-value').value = value.toFixed(1);
      if (points) points.material.uniforms.uSize.value = value;
    } else {
      $('density-value').value = `${value / 1000}k`;
      $('particle-count').textContent = `${value.toLocaleString('en-US')} POINTS`;
      if (points) points.geometry.setDrawRange(0, value);
    }
  };
  input.addEventListener('input', update);
  update();
}
const colors = { pearl: '#e5eee7', ice: '#92d9f0', ember: '#ffac72', natural: '#ffffff' };
document.querySelectorAll('.swatch').forEach(button => button.addEventListener('click', () => {
  document.querySelectorAll('.swatch').forEach(other => {
    const active = button === other;
    other.classList.toggle('active', active);
    other.setAttribute('aria-pressed', String(active));
  });
  if (points) {
    points.material.uniforms.uTint.value.set(colors[button.dataset.color]);
    points.material.uniforms.uNatural.value = button.dataset.color === 'natural' ? 1 : 0;
  }
}));
addEventListener('keydown', event => {
  if (event.code === 'Space' && !['INPUT', 'SELECT', 'BUTTON'].includes(document.activeElement.tagName)) {
    event.preventDefault();
    togglePlayback();
  }
});

async function setupVR() {
  const button = $('enter-vr');
  if (!isSecureContext) {
    $('vr-label').textContent = 'VR needs HTTPS';
    $('vr-help').textContent = 'OPEN OVER HTTPS ON YOUR HEADSET';
    return;
  }
  try {
    if (!navigator.xr || !(await navigator.xr.isSessionSupported('immersive-vr'))) {
      $('vr-label').textContent = 'VR not detected';
      $('vr-help').textContent = 'OPEN IN A WEBXR HEADSET BROWSER';
      return;
    }
    button.disabled = false;
    $('vr-label').textContent = 'Enter VR';
    button.addEventListener('click', async () => {
      try {
        if (session) { await session.end(); return; }
        session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
        // A life-size dancer stands 2.3 meters ahead of the headset's floor origin.
        dolly.position.set(0, 0, 2.3);
        camera.clearViewOffset();
        controls.enabled = false;
        await renderer.xr.setSession(session);
        document.body.classList.add('immersive');
        session.addEventListener('end', () => {
          session = null;
          document.body.classList.remove('immersive');
          dolly.position.set(0, 0, 0);
          controls.enabled = true;
          resetView();
          resize();
        }, { once: true });
      } catch (error) {
        errors.push(error.message);
        if (session) await session.end().catch(() => {});
        session = null;
        dolly.position.set(0, 0, 0);
        controls.enabled = true;
        document.body.classList.remove('immersive');
        resetView();
        resize();
        $('vr-help').textContent = 'VR COULD NOT START — TRY AGAIN';
        console.warn('WebXR session:', error);
      }
    });
  } catch (error) {
    $('vr-label').textContent = 'VR unavailable';
    $('vr-help').textContent = 'DESKTOP ORBIT IS AVAILABLE';
    console.warn('WebXR support check:', error);
  }
}
setupVR();
// A controller trigger offers playback control while the desktop UI is hidden.
for (let i = 0; i < 2; i++) {
  const controller = renderer.xr.getController(i);
  controller.addEventListener('select', togglePlayback);
  dolly.add(controller);
}
renderer.xr.addEventListener('sessionstart', () => { lastTime = undefined; });
renderer.xr.addEventListener('sessionend', () => { lastTime = undefined; });
document.addEventListener('visibilitychange', () => { lastTime = undefined; });

renderer.setAnimationLoop(timestamp => {
  const delta = lastTime === undefined ? 0 : Math.min((timestamp - lastTime) / 1000, 0.05);
  lastTime = timestamp;
  if (playing) elapsed += delta * speed;
  if (dance) {
    dance.update(elapsed);
    mesh.skeleton.update();
    const uniforms = points.material.uniforms;
    uniforms.uSize.value = Number($('size').value);
    points.geometry.setDrawRange(0, Number($('density').value));
    uniforms.uPixelRatio.value = renderer.getPixelRatio();
    // XR has its own drawing-buffer dimensions, independent of the desktop canvas.
    const xrCamera = renderer.xr.isPresenting ? renderer.xr.getCamera().cameras[0] : null;
    uniforms.uViewportHeight.value = xrCamera?.viewport?.w || renderer.domElement.height;
  }
  if (!renderer.xr.isPresenting) controls.update();
  renderer.render(scene, camera);
});

// Small read-only diagnostics for checking the rendered scene in a browser.
window.__bodyField = {
  getState: () => ({ ready: !!points, playing, speed, elapsed, particleCount: points?.geometry.drawRange.count,
    pointSize: points?.material.uniforms.uSize.value, color: document.querySelector('.swatch.active')?.dataset.color,
    xrPresenting: renderer.xr.isPresenting, renderCalls: renderer.info.render.calls,
    renderedPoints: renderer.info.render.points, errors: [...errors],
    hand: dance?.bones.LeftHand.getWorldPosition(new THREE.Vector3()).toArray(),
    camera: camera.position.toArray(),
  }),
};
