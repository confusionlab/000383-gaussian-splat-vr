import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MocapDance } from './dance.js';
import { DancePlayback } from './playback.js';
import { createSurfaceParticles } from './particles.js';
import { decodeVolume } from './volume.js';
import { createFluidControls } from './fluid-controls.js';
import { createPresets } from './presets.js';
import { MotionBrush } from './motion-brush.js';
import { HandInput } from './hand-input.js';
import { XRHandInput } from './xr-hand-input.js';
import { XRHandOverlay } from './xr-hand-overlay.js';
import { createHandAppearanceControls } from './hand-appearance-controls.js';
import { XRFloorControls } from './xr-floor-controls.js';
import { createGround } from './ground.js';
import { createGroundControls } from './ground-controls.js';
import { createParticleShadingControls } from './particle-shading-controls.js';
import { readParticleShading } from './particle-shading.js';
import { FootSoles } from './foot-contact.js';
import { PalmScene, PALM_SCENE_ID, BASIC_2_ID, projectPalm, projectPalmMotion } from './palm-scene.js';
import { createSceneControls } from './scene-controls.js';
import { ArmSecondaryMotion } from './arm-secondary-motion.js';
import { BodySecondaryMotion } from './body-secondary-motion.js';
import { MousePalmInput } from './mouse-palm-input.js';
import { PalmDebugOverlay } from './palm-debug-overlay.js';
import { PortalScene, PORTAL_SCENE_ID } from './portal-scene.js';
import { CombinedScene, COMBINED_SCENE_ID } from './combined-scene.js';
import './style.css';

const $ = id => document.getElementById(id);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 0.05, 50);
const desktopPosition = new THREE.Vector3(0, 1.45, 5);
const desktopTarget = new THREE.Vector3(0, 0.55, 0);
camera.position.copy(desktopPosition);
const dolly = new THREE.Group();
scene.add(dolly);
dolly.add(camera);
let renderer;
let dance, mesh, points, playback, footSoles, armMotion, bodyMotion;
let playing = true, elapsed = 0, speed = 1, lastTime;
let meshOnly = false;
let session = null;
let motionOptions = [], motionRequest = 0, pendingMotion = null, motionError = null;
const captureCache = new Map();
const errors = [];
const formatTime = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

try {
  renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true, powerPreference: 'high-performance' });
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
const ground = createGround();
// Preserve single-coverage hand opacity inside the floor reflection too.
ground.getRenderTarget().stencilBuffer = true;
createGroundControls(ground);
const particleShading = createParticleShadingControls(() => points);
scene.add(ground);
// Lighting is only needed for the original mesh debug view.
const meshLights = new THREE.Group();
meshLights.add(new THREE.HemisphereLight(0xffffff, 0x40404a, 2));
const meshKey = new THREE.DirectionalLight(0xffffff, 3);
meshKey.position.set(-3, 5, 4);
meshLights.add(meshKey);
meshLights.visible = false;
scene.add(meshLights);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enabled = false;
controls.target.copy(desktopTarget);
controls.enableDamping = true;
controls.enableRotate = false;
controls.enablePan = false;
controls.enableZoom = false;
controls.minDistance = 1.7;
controls.maxDistance = 8;
controls.minPolarAngle = 0.15;
controls.maxPolarAngle = Math.PI * 0.49;
controls.update();
let interaction = 'push';
const pointer = { active: false, down: false, x: 0, y: 0 };
const pointerMotion = new MotionBrush();
const handInput = new HandInput($('hands'));
const xrHands = new XRHandInput();
const palmScene = new PalmScene();
const portalScene = new PortalScene();
const combinedScene = new CombinedScene(palmScene, portalScene);
const isHandScene = id => [PALM_SCENE_ID, PORTAL_SCENE_ID, COMBINED_SCENE_ID].includes(id);
const activeHandScene = () => sceneMode === COMBINED_SCENE_ID ? combinedScene : sceneMode === PORTAL_SCENE_ID ? portalScene : palmScene;
const usesPalmPhysics = () => sceneMode === PALM_SCENE_ID || (sceneMode === COMBINED_SCENE_ID && !combinedScene.portalActive);
const activePortalEffect = () => sceneMode === PORTAL_SCENE_ID ? portalScene : sceneMode === COMBINED_SCENE_ID ? combinedScene.portalState : null;
const palmDebug = new PalmDebugOverlay(scene);
const mousePalm = new MousePalmInput(renderer.domElement, $('mouse-palm-cursor'), $('mouse-palm-target'));
$('combined-mouse-gesture').addEventListener('change', () => { mousePalm.clear(); pointerMotion.clear(); });
let sceneMode = 'field', previousFieldMotion = null;
let palmInputState = null;
const sceneControls = createSceneControls({ parameters: palmScene.parameters, portalParameters: portalScene.parameters,
  onPortalPreview: () => { resetPalmScene(); (sceneMode === COMBINED_SCENE_ID ? combinedScene : portalScene).preview(); },
  onScene: async id => {
    if (!dance) throw new Error('Dancer is loading');
    const desiredMotion = isHandScene(id) ? BASIC_2_ID : previousFieldMotion;
    if (isHandScene(id) && sceneMode === 'field') previousFieldMotion = dance.source.id;
    if (desiredMotion && (dance.source.id !== desiredMotion || pendingMotion)) {
      $('motion-choice').value = desiredMotion;
      await switchMotion(desiredMotion);
      if (dance.source.id !== desiredMotion || motionError) throw new Error('Motion could not load');
    }
    if ([PORTAL_SCENE_ID, COMBINED_SCENE_ID].includes(id) && meshOnly) $('mesh-toggle').click();
    sceneMode = id;
    document.querySelector('[data-interaction="push"]').textContent = isHandScene(id) ? 'Mouse palm' : 'Push particles';
    $('mesh-toggle').disabled = [PORTAL_SCENE_ID, COMBINED_SCENE_ID].includes(id);
    $('motion-choice').disabled = isHandScene(id);
    if (points?.userData.trails) points.userData.trails.points.visible = !meshOnly;
    points?.userData.fluid?.setPortal(activePortalEffect());
    resetPalmScene();
  },
  onReset: resetPalmScene,
  onPreview: () => {
    resetPalmScene();
    palmScene.mode = 'flight'; palmScene.height = 1.1;
    palmScene.velocity = Math.min(palmScene.parameters.tossThreshold * palmScene.parameters.tossGain,
      palmScene.parameters.maxLaunch);
    palmScene.releaseUntil = .35;
    palmScene.offset.y = palmScene.height;
    applySceneTranslation(); armMotion?.rebase();
    bodyMotion?.rebase(bodyMotionOrigin());
  },
});
const xrHandOverlay = new XRHandOverlay(dolly);
const handAppearanceControls = createHandAppearanceControls(xrHandOverlay);
const xrFloorControls = new XRFloorControls({ onPlayPause: togglePlayback, onMotion: id => {
  $('motion-choice').value = id;
  $('motion-choice').dispatchEvent(new Event('change', { bubbles: true }));
}, onScene: () => {
  const ids = ['field', PALM_SCENE_ID, PORTAL_SCENE_ID, COMBINED_SCENE_ID];
  sceneControls.activate(ids[(ids.indexOf(sceneMode) + 1) % ids.length]).catch(() => {});
},
onDebug: () => palmDebug.toggle(), onHands: () => handAppearanceControls.toggleStyle() });
scene.add(xrFloorControls.group);
const handCursors = [0, 1].map(i => $(`hand-cursor-${i}`));
const pointerNdc = new THREE.Vector2();
const brushPlane = new THREE.Plane();
const viewDirection = new THREE.Vector3();
const viewRight = new THREE.Vector3();
const viewUp = new THREE.Vector3();
const planePoint = new THREE.Vector3();
const pointerRay = new THREE.Raycaster();
const forceCursor = $('force-cursor');

function resetPalmScene() {
  combinedScene.reset(); xrHands.palmHistory.clear();
  armMotion?.reset();
  bodyMotion?.reset(); points?.userData.setBodyDeformation(null);
  mousePalm.clear();
  palmInputState = null;
  if (dance) { dance.update(elapsed); mesh.skeleton.update(); }
  points?.userData.fluid?.reset();
}

function bodyMotionOrigin() {
  return dance.bones.Hips.getWorldPosition(new THREE.Vector3()).setY(palmScene.height);
}

function applySceneTranslation() {
  if (!dance?.bones.Hips) return;
  if (sceneMode === PALM_SCENE_ID) dance.applyWorldOffset(palmScene.offset);
  else if (sceneMode === COMBINED_SCENE_ID) dance.applyWorldOffset(combinedScene.worldOffset(dance.bones.Hips.getWorldPosition(new THREE.Vector3())));
  else if (sceneMode === PORTAL_SCENE_ID) {
    const root = dance.bones.Hips.getWorldPosition(new THREE.Vector3());
    dance.applyWorldOffset(portalScene.worldOffset(root));
  }
}

function updatePalmScene(dt, now, frame, looped) {
  const combinedMouseGesture = $('combined-mouse-gesture').value;
  mousePalm.setEnabled(isHandScene(sceneMode) && interaction === 'push' && !renderer.xr.isPresenting
    && (sceneMode !== COMBINED_SCENE_ID || combinedMouseGesture !== 'force'));
  if (!isHandScene(sceneMode) || !dance?.bones.Hips) return;
  const active = activeHandScene();
  const root = dance.bones.Hips.getWorldPosition(new THREE.Vector3());
  // Once attached, project onto the held plane. Using the new mocap root plus
  // last frame's offset leaks recorded depth travel back into the palm anchor.
  const stage = sceneMode === COMBINED_SCENE_ID ? combinedScene.stage(root) : sceneMode === PORTAL_SCENE_ID
    ? (portalScene.locked ? portalScene.origin.clone() : root.clone().add(portalScene.offset)).setY(0)
    : (palmScene.mode === 'supported' ? palmScene.anchor.clone() : root.clone().add(palmScene.offset)).setY(0);
  const eye = camera.getWorldPosition(new THREE.Vector3());
  const forward = camera.getWorldDirection(new THREE.Vector3());
  let exitCamera = camera;
  let palms, input, viewMatrix = camera.matrixWorld.elements.slice();
  if (renderer.xr.isPresenting) {
    const viewer = frame?.getViewerPose(renderer.xr.getReferenceSpace());
    if (!viewer) {
      palmInputState = null;
      active.update({ dt, root, palms: [], looped, camera: null,
        input: { kind: 'XR', status: 'Viewer pose unavailable', blocked: 'Viewer tracking lost' } });
      applySceneTranslation(); sceneControls.update(active.getState()); return;
    }
    dolly.updateMatrixWorld(true);
    const matrix = new THREE.Matrix4().fromArray(viewer.transform.matrix).premultiply(dolly.matrixWorld);
    viewMatrix = matrix.elements.slice();
    eye.setFromMatrixPosition(matrix);
    forward.set(0, 0, -1).transformDirection(matrix);
    exitCamera = camera.clone();
    exitCamera.matrixAutoUpdate = false; exitCamera.matrix.copy(matrix);
    exitCamera.matrixWorld.copy(matrix); exitCamera.matrixWorldInverse.copy(matrix).invert();
    if (viewer.views?.[0]?.projectionMatrix) {
      exitCamera.projectionMatrix.fromArray(viewer.views[0].projectionMatrix);
      exitCamera.projectionMatrixInverse.copy(exitCamera.projectionMatrix).invert();
    }
    palms = xrHands.readPalms(frame, renderer.xr.getReferenceSpace(), dolly, now).map(palm => ({
      ...palm, position: palm.point && projectPalm(palm.point, eye, forward, stage),
      previousPosition: palm.previousPoint && projectPalm(palm.previousPoint, eye, forward, stage),
      motionDelta: palm.point && palm.previousPoint && projectPalmMotion(palm.point, palm.previousPoint, eye, forward, stage),
    }));
    input = { kind: 'XR', status: `${palms.length} native hand source${palms.length === 1 ? '' : 's'}`,
      blocked: xrFloorControls.hover ? 'Floor controls active' : null,
      blockCatchOnly: true,
      hint: 'No native hand joints. Allow full hand tracking; gaze/pinch alone cannot supply palms.' };
  } else {
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(forward.clone().setY(0).normalize(), stage);
    const project = point => {
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(point.x * 2 - 1, 1 - point.y * 2), camera);
      return ray.ray.intersectPlane(plane, new THREE.Vector3());
    };
    const pressing = sceneMode === PORTAL_SCENE_ID || (sceneMode === COMBINED_SCENE_ID && combinedMouseGesture === 'portal');
    const mouseTarget = pressing
      ? stage.clone().setY(portalScene.locked ? portalScene.height * (1 - portalScene.progress) : portalScene.height + portalScene.flightHeight)
      : stage.clone().setY(palmScene.height);
    const simulated = mousePalm.read(camera, plane, now, pressing ? -1 : 1, mouseTarget);
    if (mousePalm.down || (!handInput.enabled && !handInput.starting)) {
      palms = simulated;
      input = { kind: 'Mouse', status: mousePalm.down ? 'Mouse palm active' : mousePalm.enabled
        ? 'Hold left button on the stage to activate a palm' : 'Orbit view active · select Mouse palm to simulate',
        hint: sceneMode === PORTAL_SCENE_ID ? 'Hold at her head and drag down to squash through the portal.'
          : 'Hold near her feet and drag to carry. Lift fast, then brake to toss; pull down fast to let go.' };
    } else {
      palms = handInput.readPalms(now).map(palm => ({ ...palm,
        position: project(palm), previousPosition: palm.previous && project(palm.previous),
      }));
      input = { kind: 'Webcam', status: handInput.error || (handInput.enabled ? `${handInput.frames} tracking frames`
        : handInput.starting ? 'Starting webcam' : 'Camera is off'),
        hint: 'No hand landmarks. Show an open hand in the camera view, or hold the mouse button on the stage.' };
    }
  }
  palmInputState = { viewMatrix, eye: eye.toArray(), forward: forward.toArray(), stage: stage.toArray(),
    palms: palms.map(palm => ({ id: palm.id, open: palm.open, up: palm.up, position: palm.position?.toArray() })) };
  if (!renderer.xr.isPresenting) {
    const panel = $('field-controls').getBoundingClientRect();
    exitCamera.userData.portalRightLimit = innerWidth >= 650 ? Math.min(.88, panel.left / innerWidth * 2 - 1 - .04) : .88;
  }
  exitCamera.userData.keepLandingVisible = !renderer.xr.isPresenting;
  const headHeight = dance.bones.Head?.getWorldPosition(new THREE.Vector3()).y;
  const revision = combinedScene.revision;
  active.update({ dt, root, palms, looped, input, camera: exitCamera, height: headHeight ? headHeight + .15 : 1.9 });
  if (sceneMode === COMBINED_SCENE_ID && combinedScene.revision !== revision) {
    armMotion?.reset(); bodyMotion?.reset();
    // Enter the press from the actual disturbed cloud, preserving its trails.
    // Rebase after the exit so body-following cannot drag across the portal.
    if (!combinedScene.portalActive) points?.userData.fluid?.reset();
  }
  applySceneTranslation();
  sceneControls.update(active.getState());
}
const fluidControls = createFluidControls(() => points?.userData.fluid, mode => {
  interaction = mode;
  controls.enableRotate = mode === 'orbit';
  controls.enableZoom = mode === 'orbit';
  controls.enabled = mode === 'orbit' && !renderer.xr.isPresenting;
  if (mode !== 'orbit') {
    // Clear leftover orbit damping while preserving the chosen viewpoint.
    const position = camera.position.clone();
    controls.enableDamping = false;
    controls.update();
    camera.position.copy(position);
    controls.update();
    controls.enableDamping = true;
  }
  pointer.active = false;
  pointer.down = false;
  pointerMotion.clear();
  mousePalm.clear();
  handInput.brushes.forEach(brush => brush.clear());
  forceCursor.classList.remove('active', 'pressing');

});

function trackPointer(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = event.clientX;
  pointer.y = event.clientY;
  pointer.active = interaction === 'push';
  if (pointer.active) pointerMotion.sample((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height, performance.now());
}
renderer.domElement.addEventListener('pointermove', trackPointer);
renderer.domElement.addEventListener('pointerenter', trackPointer);
renderer.domElement.addEventListener('pointerdown', event => {
  trackPointer(event);
  pointer.down = true;
});
renderer.domElement.addEventListener('pointerup', event => {
  pointer.down = false;
  if (event.pointerType === 'touch') clearPointer();
});
const clearPointer = () => { pointer.active = false; pointer.down = false; pointerMotion.clear(); mousePalm.clear(); };
renderer.domElement.addEventListener('pointerleave', event => {
  if (!renderer.domElement.hasPointerCapture(event.pointerId)) clearPointer();
});
renderer.domElement.addEventListener('pointercancel', clearPointer);
addEventListener('blur', clearPointer);

function screenPoint(x, y, destination) {
  pointerNdc.set(x * 2 - 1, 1 - y * 2);
  pointerRay.setFromCamera(pointerNdc, camera);
  pointerRay.ray.intersectPlane(brushPlane, destination);
}

function screenBrush(input, brush, cursor, distance) {
  const allowed = interaction === 'push' && !renderer.xr.isPresenting;
  const radiusScale = input.pinching ? 0.55 : 1;
  cursor.classList.toggle('active', allowed && input.present);
  cursor.classList.toggle('pinching', !!input.pinching);
  const diameter = fluidControls.parameters.pointerRadius * radiusScale * innerHeight * camera.projectionMatrix.elements[5] / distance;
  cursor.style.width = `${diameter}px`;
  cursor.style.height = `${diameter}px`;
  cursor.style.transform = `translate3d(${input.x * innerWidth - diameter / 2}px, ${input.y * innerHeight - diameter / 2}px, 0)`;
  brush.active = allowed && input.active;
  brush.data.set(radiusScale, input.pinching ? 1.8 : 1, 0, 0);
  if (!brush.active) { brush.velocity.set(0, 0, 0); return; }
  screenPoint(input.startX, input.startY, brush.start);
  screenPoint(input.x, input.y, brush.end);
  const width = 2 * distance / camera.projectionMatrix.elements[0];
  const height = 2 * distance / camera.projectionMatrix.elements[5];
  brush.velocity.copy(viewRight).multiplyScalar(input.vx * width)
    .addScaledVector(viewUp, -input.vy * height).clampLength(0, 6);
  brush.direction.copy(viewDirection);
}

function updatePointer(now, frame) {
  const simulation = points?.userData.fluid;
  if (!simulation) return;
  simulation.brushes.forEach(brush => { brush.active = false; });
  if (meshOnly) {
    forceCursor.classList.remove('active', 'pressing');
    handCursors.forEach(cursor => cursor.classList.remove('active'));
    return;
  }
  if (renderer.xr.isPresenting) {
    forceCursor.classList.remove('active');
    handCursors.forEach(cursor => cursor.classList.remove('active'));
    if (isHandScene(sceneMode) && sceneMode !== COMBINED_SCENE_ID) return;
    if (xrFloorControls.hover) { xrHands.clear(); return; }
    xrHands.update(frame, renderer.xr.getReferenceSpace(), dolly, simulation.brushes, now);
    if (sceneMode === COMBINED_SCENE_ID) for (const brush of simulation.brushes)
      if (!combinedScene.canApplyForce(brush.handId)) brush.active = false;
    return;
  }
  if (isHandScene(sceneMode) && sceneMode !== COMBINED_SCENE_ID) {
    forceCursor.classList.remove('active', 'pressing');
    handCursors.forEach(cursor => cursor.classList.remove('active'));
    return;
  }
  const distance = Math.max(0.5, camera.position.distanceTo(controls.target));
  camera.getWorldDirection(viewDirection);
  viewRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
  viewUp.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
  camera.getWorldPosition(planePoint).addScaledVector(viewDirection, distance);
  brushPlane.setFromNormalAndCoplanarPoint(viewDirection, planePoint);
  const input = pointerMotion.read(now);
  input.present = pointer.active;
  screenBrush(input, simulation.brushes[0], forceCursor, distance);
  forceCursor.classList.toggle('pressing', pointer.down);
  handInput.brushes.forEach((brush, i) => screenBrush(brush.read(now), simulation.brushes[i + 1], handCursors[i], distance));
  if (sceneMode === COMBINED_SCENE_ID) {
    if ($('combined-mouse-gesture').value !== 'force' || !combinedScene.canApplyForce('mouse-palm')) {
      simulation.brushes[0].active = false; forceCursor.classList.remove('active', 'pressing');
    }
    for (let i = 0; i < handInput.brushes.length; i++) if (!combinedScene.canApplyForce(`webcam-${i}`)) {
      simulation.brushes[i + 1].active = false; handCursors[i].classList.remove('active');
    }
  }
}

function resetView() {
  camera.position.copy(desktopPosition);
  controls.target.copy(desktopTarget);
  controls.update();
}

function resize() {
  camera.aspect = innerWidth / innerHeight;
  // Reserve room for the title above and the controls below on small screens.
  const mobile = innerWidth < 650;
  const stageHeight = Math.max(180, innerHeight - 330);
  camera.fov = mobile
    ? THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(1.9 * innerHeight / (2 * 4.1 * stageHeight))), 44, 78)
    : 38;
  camera.setViewOffset(innerWidth, innerHeight, 0, mobile ? 30 : 0, innerWidth, innerHeight);
  renderer.setSize(innerWidth, innerHeight);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  ground.userData.resize(renderer.domElement.width, renderer.domElement.height);
}
addEventListener('resize', resize);
resize();

async function loadDancer() {
  try {
    const catalogRequest = fetch(`${import.meta.env.BASE_URL}animations/catalog.json`).then(response => {
      if (!response.ok) throw new Error(`Motion options could not load: ${response.status}`);
      return response.json();
    });
    const [gltf, capture, catalog, volume] = await Promise.all([
      new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/ballerina.glb`),
      catalogRequest.then(catalog => {
        const motion = catalog.clips.find(clip => clip.id === catalog.defaultId);
        if (!motion) throw new Error('The default motion is missing from the catalog.');
        return fetch(`${import.meta.env.BASE_URL}${motion.path}`).then(response => {
          if (!response.ok) throw new Error(`Motion capture could not load: ${response.status}`);
          return response.json();
        });
      }),
      catalogRequest,
      fetch(`${import.meta.env.BASE_URL}models/ballerina-volume.bin`).then(response => {
        if (!response.ok) throw new Error(`Body volume could not load: ${response.status}`);
        return response.arrayBuffer();
      }).then(decodeVolume),
    ]);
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
    footSoles = new FootSoles(mesh);
    dance = new MocapDance(model, mesh.skeleton, capture);
    armMotion = new ArmSecondaryMotion(dance, palmScene.parameters);
    bodyMotion = new BodySecondaryMotion(palmScene.parameters);
    motionOptions = catalog.clips;
    captureCache.set(capture.source.id, Promise.resolve(capture));
    $('motion-choice').replaceChildren(...motionOptions.map(option => new Option(option.label, option.id)));
    $('motion-choice').value = capture.source.id;
    $('motion-choice').disabled = false;
    playback = new DancePlayback(`${import.meta.env.BASE_URL}${capture.source.audio.path}`, dance.duration, updateSoundButton);
    playback.setRate(speed);
    playback.setPlaying(playing);
    $('sound').disabled = false;
    $('restart-motion').disabled = false;
    $('motion-seek').disabled = false;
    $('motion-seek').max = dance.duration;
    points = createSurfaceParticles(mesh, renderer, 80000, volume);
    particleShading.apply();
    updateDistribution();
    if (points.userData.fluid) {
      points.userData.fluid.setParameters(fluidControls.parameters);
    } else {
      document.querySelectorAll('#fluid-fields input, #pointer-fields input, #body-fields input').forEach(input => { input.disabled = true; });
    }
    if (!points.userData.trails) document.querySelectorAll('#trail-fields input').forEach(input => { input.disabled = true; });
    const selectedColor = document.querySelector('.swatch.active').dataset.color;
    points.material.uniforms.uTint.value.set(colors[selectedColor]);
    points.material.uniforms.uNatural.value = selectedColor === 'natural' ? 1 : 0;
    dance.update(0);
    mesh.skeleton.update();
    $('loader').classList.add('loaded');
    $('loader').setAttribute('aria-hidden', 'true');
    document.body.dataset.ready = 'true';
    $('mesh-toggle').disabled = false;
    await sceneControls.activate(COMBINED_SCENE_ID);
    const presets = createPresets({
      sceneControls,
      applyMotion: async id => {
        if (id === dance.source.id && !pendingMotion) return;
        if (!motionOptions.some(option => option.id === id)) throw new Error('Motion unavailable');
        $('motion-choice').value = id;
        await switchMotion(id);
        if (dance.source.id !== id || motionError) throw new Error('Motion could not load');
      },
      resetParticles: () => points?.userData.fluid?.reset(),
    });
    await presets.ready;
    $('scene-choice').disabled = false;
    const requestedScene = new URLSearchParams(location.search).get('scene');
    if (requestedScene === 'field' || isHandScene(requestedScene)) await sceneControls.activate(requestedScene);
  } catch (error) {
    errors.push(error.message);
    console.error('Unable to load dancer:', error);
    $('load-message').textContent = 'The human could not load. Please reload to try again.';
    document.querySelector('.loading-orbit').style.display = 'none';
  }
}
loadDancer();

function loadCapture(option) {
  if (!captureCache.has(option.id)) {
    const request = fetch(`${import.meta.env.BASE_URL}${option.path}`).then(response => {
      if (!response.ok) throw new Error(`Motion capture could not load: ${response.status}`);
      return response.json();
    }).catch(error => {
      captureCache.delete(option.id);
      throw error;
    });
    captureCache.set(option.id, request);
  }
  return captureCache.get(option.id);
}

async function switchMotion(id) {
  const option = motionOptions.find(option => option.id === id);
  if (!option || !dance) return;
  const request = ++motionRequest;
  pendingMotion = id;
  motionError = null;
  $('motion-choice').setAttribute('aria-busy', 'true');
  $('motion-change-status').textContent = 'Loading motion…';
  try {
    const capture = await loadCapture(option);
    if (request !== motionRequest) return;
    // Swap motion and music together only after the selected capture is ready.
    // The current take remains usable while loading or if the request fails.
    dance.setCapture(capture);
    armMotion?.reset();
    bodyMotion?.reset();
    combinedScene.reset();
    mesh.skeleton.update();
    elapsed = 0;
    playback.setSource(`${import.meta.env.BASE_URL}${capture.source.audio.path}`, dance.duration);
    $('motion-seek').max = dance.duration;
    $('motion-seek').value = 0;
    points?.userData.fluid?.reset();
    $('motion-change-status').textContent = '';
  } catch (error) {
    if (request !== motionRequest) return;
    motionError = error.message;
    $('motion-choice').value = dance.source.id;
    $('motion-change-status').textContent = 'Could not load that motion. Choose it again to retry.';
  } finally {
    if (request === motionRequest) {
      pendingMotion = null;
      $('motion-choice').setAttribute('aria-busy', 'false');
    }
  }
}
$('motion-choice').addEventListener('change', event => {
  if (isHandScene(sceneMode) && event.target.value !== BASIC_2_ID) { event.target.value = BASIC_2_ID; return; }
  switchMotion(event.target.value);
});

function togglePlayback() {
  playing = !playing;
  playback?.setPlaying(playing);
  armMotion?.resetInput();
  bodyMotion?.resetInput();
  if (playback && dance) {
    elapsed = playback.time;
    dance.update(elapsed);
    applySceneTranslation();
    mesh.skeleton.update();
  }
  $('play').setAttribute('aria-label', playing ? 'Pause dance' : 'Play dance');
  $('play-label').textContent = playing ? 'Pause' : 'Play';
  $('play-icon').textContent = playing ? 'Ⅱ' : '▷';
}
function updateSoundButton() {
  if (!playback) return;
  $('sound').textContent = playback.error || (playback.soundEnabled ? 'Sound on' : 'Enable sound');
  $('sound').setAttribute('aria-pressed', String(playback.soundEnabled));
  $('sound').setAttribute('aria-label', playback.soundEnabled ? 'Mute music' : 'Enable music');
}
$('sound').addEventListener('click', () => playback?.setSoundEnabled(!playback.soundEnabled));
function seekMotion(value) {
  if (!playback) return;
  elapsed = playback.seek(value);
  armMotion?.reset();
  bodyMotion?.reset();
  dance.update(elapsed);
  applySceneTranslation();
  mesh.skeleton.update();
  points?.userData.fluid?.reset();
}
$('restart-motion').addEventListener('click', () => seekMotion(0));
$('motion-seek').addEventListener('input', event => seekMotion(Number(event.target.value)));
$('play').addEventListener('click', togglePlayback);
function updateSpeed() {
  speed = Number($('speed').value);
  playback?.setRate(speed);
  $('speed-value').value = `${speed.toFixed(1)}×`;
  $('speed').style.setProperty('--fill', `${(speed - 0.5) * 100}%`);
}
$('speed').addEventListener('input', updateSpeed);
updateSpeed();
$('reset').addEventListener('click', resetView);
function updateDistribution() {
  points?.userData.setDistribution($('body-distribution').value, Number($('density').value), Number($('volume-density').value));
}
$('body-distribution').addEventListener('change', updateDistribution);
for (const id of ['size', 'density', 'volume-density', 'body-visibility']) {
  const input = $(id);
  const update = () => {
    const value = Number(input.value);
    input.style.setProperty('--fill', `${(value - Number(input.min)) / (Number(input.max) - Number(input.min)) * 100}%`);
    if (id === 'size') {
      $('size-value').value = value.toFixed(1);
      if (points) points.material.uniforms.uSize.value = value;
    } else if (id === 'density' || id === 'volume-density') {
      $(`${id}-value`).value = `${value / 1000}k`;
      updateDistribution();
    } else {
      $('body-visibility-value').value = `${value}%`;
      if (points) points.material.uniforms.uBodyOpacity.value = value / 100;
    }
  };
  input.addEventListener('input', update);
  update();
}
const colors = { white: '#ffffff', ice: '#92d9f0', ember: '#ffac72', natural: '#ffffff' };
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
  const editing = event.target.closest?.('input, select, textarea, [contenteditable]:not([contenteditable="false"]), [role="textbox"]');
  if (event.key.toLowerCase() === 'g' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey && !editing) {
    event.preventDefault();
    toggleGrid();
  }
  if (event.code === 'Space' && !['INPUT', 'SELECT', 'BUTTON'].includes(document.activeElement.tagName)) {
    event.preventDefault();
    togglePlayback();
  }
});

function toggleGrid() {
  const uniform = ground.material.uniforms.uGrid;
  uniform.value = uniform.value ? 0 : 1;
  $('grid-toggle').setAttribute('aria-pressed', String(!!uniform.value));
  $('grid-toggle').dispatchEvent(new Event('change'));
}
$('grid-toggle').addEventListener('click', toggleGrid);

$('mesh-toggle').addEventListener('click', () => {
  if (!mesh || !points) return;
  meshOnly = !meshOnly;
  mesh.visible = meshOnly;
  points.visible = !meshOnly;
  const trails = points.userData.trails;
  if (trails) { trails.points.visible = !meshOnly; trails.emitting = false; }
  meshLights.visible = meshOnly;
  clearPointer();
  handInput.brushes.forEach(brush => brush.clear());
  points.userData.fluid?.brushes.forEach(brush => { brush.active = false; });
  forceCursor.classList.remove('active', 'pressing');
  handCursors.forEach(cursor => cursor.classList.remove('active'));
  // Restart at the current pose when leaving debug mode; avoid stale trails
  // and velocities from the time when both simulations were suspended.
  points.userData.fluid?.reset();
  $('mesh-toggle').setAttribute('aria-pressed', String(meshOnly));
  renderer.domElement.setAttribute('aria-label', meshOnly
    ? 'An animated ballerina mesh in a black world'
    : 'A human dancing in a black world, rendered entirely as soft surface dots');
});

async function setupVR() {
  const button = $('enter-vr');
  if (!isSecureContext) {
    return;
  }
  try {
    if (!navigator.xr || !(await navigator.xr.isSessionSupported('immersive-vr'))) {
      return;
    }
    button.disabled = false;
    button.hidden = false;
    $('vr-label').textContent = 'Enter VR';
    button.addEventListener('click', async () => {
      try {
        if (session) { await session.end(); return; }
        // Enable audio in the entry gesture, before requestSession consumes it.
        playback?.setSoundEnabled(true);
        session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] });
        session.addEventListener('select', handleXRSelect);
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
          controls.enabled = interaction === 'orbit';
          resetView();
          resize();
        }, { once: true });
      } catch (error) {
        errors.push(error.message);
        if (session) await session.end().catch(() => {});
        session = null;
        dolly.position.set(0, 0, 0);
        controls.enabled = interaction === 'orbit';
        document.body.classList.remove('immersive');
        resetView();
        resize();
        $('vr-label').textContent = 'Try VR again';
        console.warn('WebXR session:', error);
      }
    });
  } catch (error) {
    console.warn('WebXR support check:', error);
  }
}
setupVR();
function handleXRSelect(event) {
  if (xrFloorControls.select(event, renderer.xr.getReferenceSpace(), dolly)) return;
  const source = event.inputSource;
  // Controller triggers outside the floor panel retain the playback shortcut.
  // Vision Pro pinches outside the controls continue to leave playback alone.
  if (source?.targetRayMode === 'tracked-pointer' && source.gamepad && !source.hand) togglePlayback();
}
renderer.xr.addEventListener('sessionstart', () => {
  lastTime = undefined; clearPointer(); handInput.stop(); xrHands.clear();
  xrHandOverlay.clear();
  xrHandOverlay.load();
  resetPalmScene();
});
renderer.xr.addEventListener('sessionend', () => { lastTime = undefined; xrHands.clear(); xrHandOverlay.clear(); xrFloorControls.clear(); resetPalmScene(); });
document.addEventListener('visibilitychange', () => { lastTime = undefined; clearPointer(); armMotion?.reset(); bodyMotion?.reset(); });

renderer.setAnimationLoop((timestamp, frame) => {
  const frameDelta = lastTime === undefined ? 0 : Math.max(0, (timestamp - lastTime) / 1000);
  const delta = Math.min(frameDelta, 0.05);
  lastTime = timestamp;
  const previousElapsed = elapsed;
  if (playback) elapsed = playback.update(frameDelta);
  if (!renderer.xr.isPresenting && interaction === 'orbit') controls.update();
  camera.updateMatrixWorld();
  if (dance) {
    dance.update(elapsed);
    const looped = elapsed < previousElapsed - dance.duration / 2;
    updatePalmScene(delta, timestamp, frame, looped);
    if (looped) armMotion?.resetInput();
    if (usesPalmPhysics()) armMotion?.update(frameDelta);
    if (looped) bodyMotion?.resetInput();
    bodyMotion?.update(frameDelta, bodyMotionOrigin(), usesPalmPhysics());
    points?.userData.setBodyDeformation(bodyMotion?.getState());
    sceneControls.updateBody(bodyMotion?.getState(), meshOnly);
    mesh.skeleton.update();
    // A recorded take restarts at its original stage position. Re-form the
    // particles there instead of dragging the previous loop's body across it.
    if (looped && (!activePortalEffect() || (!portalScene.locked && !portalScene.flightHeight))) points?.userData.fluid?.reset();
    $('seek-time').value = `${formatTime(dance.action.time)} / ${formatTime(Math.ceil(dance.duration))}`;
    if (document.activeElement !== $('motion-seek')) $('motion-seek').value = dance.action.time;
    $('motion-seek').style.setProperty('--fill', `${dance.action.time / dance.duration * 100}%`);
    if (!meshOnly) {
      const uniforms = points.material.uniforms;
      uniforms.uSize.value = Number($('size').value);
      uniforms.uBodyOpacity.value = Number($('body-visibility').value) / 100;
      updateDistribution();
      uniforms.uPixelRatio.value = renderer.getPixelRatio();
      // XR has its own drawing-buffer dimensions, independent of the desktop canvas.
      const xrCamera = renderer.xr.isPresenting ? renderer.xr.getCamera().cameras[0] : null;
      uniforms.uViewportHeight.value = xrCamera?.viewport?.w || renderer.domElement.height;
    }
  }
  xrHandOverlay.update(frame, renderer.xr.getReferenceSpace(), timestamp);
  xrFloorControls.update(renderer.xr.isPresenting ? frame : null, renderer.xr.getReferenceSpace(), dolly, {
    ready: !!dance, playing, options: isHandScene(sceneMode) ? motionOptions.filter(option => option.id === BASIC_2_ID) : motionOptions, motionId: dance?.source.id,
    pending: pendingMotion, error: motionError,
    sceneId: sceneMode,
    debugEnabled: palmDebug.enabled,
    handStyle: xrHandOverlay.parameters.style,
  });
  palmDebug.update({ active: isHandScene(sceneMode) && !!dance, xr: renderer.xr.isPresenting,
    state: activeHandScene().getState(), viewMatrix: palmInputState?.viewMatrix, now: timestamp });
  if (!meshOnly) {
    updatePointer(performance.now(), frame);
    points?.userData.fluid?.setPortal(activePortalEffect());
    points?.userData.fluid?.setFeather(usesPalmPhysics() ? palmScene.parameters : null);
    points?.userData.fluid?.update(delta);
    points?.userData.trails?.update(frameDelta, playing || (sceneMode === PORTAL_SCENE_ID
      && ['pressing', 'settling', 'flight'].includes(portalScene.mode)) || (sceneMode === COMBINED_SCENE_ID
      && (combinedScene.portalActive || palmScene.mode !== 'floor' || points.userData.fluid.brushes.some(brush => brush.active))));
  }
  renderer.render(scene, camera);
});

// Small read-only diagnostics for checking the rendered scene in a browser.
window.__bodyField = {
  getState: () => ({ ready: !!points, playing, speed, elapsed,
    demoScene: { id: sceneMode, ...activeHandScene().getState() },
    palmInput: palmInputState,
    palmDebug: palmDebug.getState(),
    armSecondaryMotion: { enabled: usesPalmPhysics() && palmScene.parameters.armInertia > 0,
      ...armMotion?.getState() },
    bodySecondaryMotion: bodyMotion?.getState(),
    mousePalm: mousePalm.getState(),
    root: dance?.bones.Hips.getWorldPosition(new THREE.Vector3()).toArray(),
    particleCount: points ? points.geometry.drawRange.count + points.userData.volumePoints.geometry.drawRange.count : undefined,
    distribution: points?.userData.distribution,
    renderMode: meshOnly ? 'mesh' : 'particles',
    meshVisible: !!mesh?.visible, surfaceVisible: !!points?.visible,
    trailsVisible: !!points?.userData.trails?.points.visible,
    mainDotsVisibility: points?.material.uniforms.uBodyOpacity.value * 100,
    particleShading: points ? { main: readParticleShading(points.material),
      trail: points.userData.trails ? readParticleShading(points.userData.trails.points.material) : null } : null,
    pointSize: points?.material.uniforms.uSize.value, color: document.querySelector('.swatch.active')?.dataset.color,
    xrPresenting: renderer.xr.isPresenting, renderCalls: renderer.info.render.calls,
    floorControls: xrFloorControls.getState(),
    renderedPoints: renderer.info.render.points, errors: [...errors],
    ground: { y: ground.position.y, reflective: true, reflectionPasses: ground.userData.reflectionPasses,
      shading: { ...ground.userData.shading },
      gridVisible: !!ground.material.uniforms.uGrid.value, gridSpacing: ground.material.uniforms.uGridSpacing.value,
      origin: ground.position.toArray(),
      resolution: [ground.getRenderTarget().width, ground.getRenderTarget().height] },
    playback: playback?.getState(),
    trails: points?.userData.trails ? { supported: true, emitting: points.userData.trails.emitting,
      workload: { ...points.userData.trails.workload },
      bodyDrag: points.userData.fluid.params.trailBodyDrag,
      opacityCurve: points.userData.trails.opacityCurve.map(point => [...point]),
      size: points.userData.trails.points.material.uniforms.uSize.value,
      capacity: points.userData.trails.capacity, lifetime: points.userData.fluid.params.trailLifetime,
      emissionRate: points.userData.fluid.params.trailRate, inheritedMotion: points.userData.fluid.params.trailMomentum,
      drag: points.userData.fluid.params.trailDrag } : { supported: false, error: points?.userData.trailError },
    motionSelection: { pendingId: pendingMotion, error: motionError, options: motionOptions },
    gestureInput: { ...handInput.getState(), xrHands: xrHands.count, overlay: xrHandOverlay.getState(),
      hands: handInput.brushes.map(brush => ({ present: brush.receivedTime !== null && performance.now() - brush.receivedTime < brush.timeout, pinching: brush.pinching })) },
    animation: dance ? { name: dance.clip.name, source: dance.source.provider, type: dance.source.type,
      tracks: dance.clip.tracks.length, duration: dance.duration, time: dance.action.time,
      captureDuration: dance.source.captureDuration, takes: dance.source.takes?.map(take => ({
        id: take.id, start: take.start, duration: take.duration,
      })), id: dance.source.id } : null,
    hand: dance?.bones.LeftHand.getWorldPosition(new THREE.Vector3()).toArray(),
    foot: dance?.bones.LeftFoot.getWorldPosition(new THREE.Vector3()).toArray(),
    camera: camera.position.toArray(),
    cameraTarget: controls.target.toArray(),
    fluid: points?.userData.fluid ? {
      supported: true, initialized: points.userData.fluid.initialized,
      sceneResponse: { airDrag: points.userData.fluid.position.material.uniforms.uAirDrag.value,
        bodyDamping: points.userData.fluid.position.material.uniforms.uBodyDamping.value },
      params: { ...points.userData.fluid.params,
        trailOpacityCurve: points.userData.fluid.params.trailOpacityCurve.map(point => [...point]) }, steps: points.userData.fluid.steps,
      pointerActive: points.userData.fluid.pointer.active, interaction,
      brushes: points.userData.fluid.brushes.map(brush => ({ active: brush.active, velocity: brush.velocity.toArray(),
        radiusScale: brush.data.x, gain: brush.data.y, physical: brush.data.w === 1, screenSpace: brush.data.w === 2 })),
    } : { supported: false, error: points?.userData.fluidError },
  }),
  measureFluid: sampleCount => points?.userData.fluid?.measure(sampleCount),
  measureTrails: () => points?.userData.trails?.measure(),
  measureGround: () => {
    if (!footSoles) return null;
    const soleY = footSoles.minimumY();
    return { soleY, floorY: ground.position.y, clearance: soleY - ground.position.y };
  },
};
