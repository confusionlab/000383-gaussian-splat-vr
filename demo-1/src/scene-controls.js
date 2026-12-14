import { PALM_DEFAULTS, PALM_SCENE_ID } from './palm-scene.js';
import { PORTAL_SCENE_ID } from './portal-scene.js';
import { createPortalControls } from './portal-controls.js';
import { CAMERA_RANGE_FIELDS } from './camera-range.js';
import { COMBINED_SCENE_ID } from './combined-scene.js';

const STORAGE_KEY = 'body-field-demo-1:scene-parameters:v1';
const DEFAULTS_VERSION = 13;
const MOUSE_GESTURE_KEY = 'body-field-demo-1:combined-mouse-gesture:v1';
const previousDefaults = { gravity: 1.2, fallSpeed: .32, armInertia: 1 };
const fields = [
  ['captureRadius', 'Palm catch width', .1, .8, .01, ' m'],
  ['catchTolerance', 'Catch height tolerance', .03, .5, .01, ' m'],
  ['palmUp', 'Palm-up threshold', .1, .95, .05, ''],
  ['holdTiltTolerance', 'Carry tilt tolerance', 0, .8, .05, ''],
  ['followTime', 'Palm horizontal smoothing', .01, .25, .005, ' s'],
  ['tossThreshold', 'Fast-lift threshold', .3, 5, .1, ' m/s'],
  ['tossLiftDistance', 'Minimum toss lift', .02, .5, .01, ' m'],
  ['tossBrake', 'Toss braking threshold', .5, 30, .5, ' m/s²'],
  ['tossGain', 'Toss strength', .1, 3, .05, '×'],
  ['maxLaunch', 'Maximum launch speed', .5, 8, .1, ' m/s'],
  ['dropAcceleration', 'Downward release threshold', .2, 20, .1, ' m/s²'],
  ['dropSpeed', 'Minimum withdrawal speed', .1, 2, .05, ' m/s'],
  ['gravity', 'Float gravity', .2, 5, .1, ' m/s²'],
  ['windBend', 'Wind flexibility', 0, 5, .1, '×'],
  ['fallSpeed', 'Maximum descent speed', .08, 1.5, .02, ' m/s'],
  ['landingSoftness', 'Soft landing distance', .1, 1.5, .05, ' m'],
  ['releaseGrace', 'Tracking / pose grace', .05, 1, .01, ' s'],
  ...CAMERA_RANGE_FIELDS,
  ['bodySquash', 'Squash inertia', 0, 3, .05, '×'],
  ['bodySway', 'Sideways sway', 0, 3, .05, '×'],
  ['bodySpring', 'Body spring speed', .5, 5, .1, ' Hz'],
  ['bodyDamping', 'Body damping', .1, 1.5, .01, ''],
  ['bodySquashLimit', 'Squash / stretch limit', 0, 35, 1, '%'],
  ['bodySwayLimit', 'Top sway limit', 0, .5, .01, ' m'],
  ['armInertia', 'Arm inertia', 0, 3, .05, '×'],
  ['armSpring', 'Arm spring speed', .5, 4, .1, ' Hz'],
  ['armDamping', 'Arm damping', .1, 1.5, .01, ''],
  ['armLimit', 'Arm rotation limit', 0, 60, 1, '°'],
];

export function createSceneControls({ parameters, portalParameters, onScene, onReset, onPreview, onPortalPreview }) {
  const $ = id => document.getElementById(id);
  let id = 'field', request = 0;
  const gestures = ['force', 'lift', 'portal'];
  try {
    const saved = localStorage.getItem(MOUSE_GESTURE_KEY);
    if (gestures.includes(saved)) $('combined-mouse-gesture').value = saved;
  } catch { /* Optional desktop preference. */ }
  $('combined-mouse-gesture').addEventListener('change', () => {
    try { localStorage.setItem(MOUSE_GESTURE_KEY, $('combined-mouse-gesture').value); } catch { /* Optional storage. */ }
  });
  // Flight uses normal air. Older presets' thick-air values no longer apply.
  parameters.airDrag = 0;
  const portalControls = createPortalControls(portalParameters, onReset, onPortalPreview);
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    // Adopt the revised defaults in browsers that cached the old defaults.
    // Explicitly tuned values and named presets keep their saved settings.
    if (saved && typeof saved === 'object') {
      const version = saved.defaultsVersion || 1;
      if (version < 2) for (const [key, value] of Object.entries(previousDefaults))
        if (saved[key] === value) saved[key] = PALM_DEFAULTS[key];
      if (version < 3) for (const [key, value] of Object.entries({ tossGain: .7, maxLaunch: 3 }))
        if (saved[key] === value) saved[key] = PALM_DEFAULTS[key];
      if (version < 4) for (const [key, value] of Object.entries({ tossGain: 1.6, maxLaunch: 5 }))
        if (saved[key] === value) saved[key] = PALM_DEFAULTS[key];
      if (version < 5) for (const [key, value] of Object.entries({ gravity: 1.8, fallSpeed: .48 }))
        if (saved[key] === value) saved[key] = PALM_DEFAULTS[key];
      if (version < 6 && saved.releaseGrace === .18) saved.releaseGrace = PALM_DEFAULTS.releaseGrace;
      if (version < 7) for (const [key, value] of Object.entries({ bodySpring: 2.2, bodySquashLimit: 18 }))
        if (saved[key] === value) saved[key] = PALM_DEFAULTS[key];
      if (version < 8) for (const [key, value] of Object.entries({
        armSpring: 1.7, armDamping: .32, bodySpring: 3.2, bodyDamping: .48, bodySquash: 1, bodySquashLimit: 24,
      })) if (saved[key] === value) saved[key] = PALM_DEFAULTS[key];
      if (version < 12 && saved.windBend === 2) saved.windBend = PALM_DEFAULTS.windBend;
      if (version < 13 && saved.windBend === 4) saved.windBend = PALM_DEFAULTS.windBend;
      if (version < 9 && saved.cameraDistance === 1) saved.cameraDistance = PALM_DEFAULTS.cameraDistance;
      if (version < 10 && saved.airDrag === 3) saved.airDrag = PALM_DEFAULTS.airDrag;
      if (version < 11) for (const [key, value] of Object.entries({
        bodySpring: 1.8, bodySway: 1, bodySwayLimit: .22, armSpring: 1.1, armLimit: 28,
      })) if (saved[key] === value) saved[key] = PALM_DEFAULTS[key];
    }
    if (saved && typeof saved === 'object') for (const [key, , min, max] of fields) {
      if (Number.isFinite(saved[key])) parameters[key] = Math.max(min, Math.min(max, saved[key]));
    }
  } catch { /* Storage is optional; controls still work. */ }
  const persist = () => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...parameters, defaultsVersion: DEFAULTS_VERSION })); }
    catch { $('scene-save-status').textContent = 'Browser storage unavailable. Parameters last for this session.'; }
  };
  const armGroup = document.createElement('fieldset'); armGroup.className = 'shading-group';
  const legend = document.createElement('legend'); legend.textContent = 'Arm secondary motion'; armGroup.append(legend);
  const bodyGroup = document.createElement('fieldset'); bodyGroup.className = 'shading-group';
  const bodyLegend = document.createElement('legend'); bodyLegend.textContent = 'Particle squash & sway'; bodyGroup.append(bodyLegend);
  for (const [key, label, min, max, step, unit] of fields) {
    const row = document.createElement('label'); row.className = 'range-row'; row.htmlFor = `scene-${key}`;
    const span = document.createElement('span'); span.textContent = label;
    const output = document.createElement('output'); output.htmlFor = row.htmlFor; output.id = `${row.htmlFor}-value`;
    const input = document.createElement('input');
    Object.assign(input, { id: row.htmlFor, type: 'range', min, max, step, value: parameters[key] });
    if (key === 'armInertia') input.setAttribute('aria-description', 'Vertical arm lag over the recorded pose. Zero disables secondary arm motion.');
    if (key === 'windBend') input.setAttribute('aria-description', 'How easily the body and arms bend opposite their movement through normal air. Changes shape without braking the throw. Zero removes wind-driven bending.');
    if (key === 'armDamping') input.setAttribute('aria-description', 'Lower values add more bounce. Higher values settle the arms faster.');
    if (key === 'tossBrake') input.setAttribute('aria-description', 'After a fast upward lift, braking this sharply releases the dancer. Higher values require a more abrupt stop.');
    if (key === 'dropAcceleration') input.setAttribute('aria-description', 'Downward acceleration threshold, at least float gravity. A palm that outruns the descent limit also releases support.');
    if (key === 'holdTiltTolerance') input.setAttribute('aria-description', 'After connecting, allow more palm tilt before starting the release grace period. Catching still requires the palm-up threshold.');
    if (key === 'tossLiftDistance') input.setAttribute('aria-description', 'Require this much fast upward travel before a braking gesture can toss. Filters isolated tracking spikes.');
    if (key === 'dropSpeed') input.setAttribute('aria-description', 'Ignore downward tracking wobbles slower than this. Faster withdrawals can release the dancer.');
    if (key === 'cameraDistance') input.setAttribute('aria-description', 'Preferred horizontal distance from the viewer while landing. Zero disables range correction. Desktop framing may require more distance.');
    const update = () => {
      parameters[key] = Number(input.value);
      output.value = `${Number(input.value).toFixed(step < .01 ? 3 : 2)}${unit}`;
      input.style.setProperty('--fill', `${(parameters[key] - min) / (max - min) * 100}%`);
    };
    input.addEventListener('input', () => { update(); persist(); });
    row.append(span, output, input);
    if (key.startsWith('arm')) {
      if (!armGroup.isConnected) $('palm-fields').append(armGroup);
      armGroup.append(row);
    } else if (key.startsWith('body')) {
      if (!bodyGroup.isConnected) $('palm-fields').append(bodyGroup);
      bodyGroup.append(row);
    } else $('palm-fields').append(row);
    update();
  }
  const hint = document.createElement('p'); hint.className = 'source-credit';
  hint.textContent = 'Light, flexible arms bend behind their motion through normal air. Damping controls how smoothly they settle. Zero inertia follows the mocap exactly.';
  armGroup.append(hint);
  const bodyHint = document.createElement('p'); bodyHint.className = 'source-credit';
  bodyHint.textContent = 'A flexible body bends behind its travel, with a fixed foot pivot and restrained squash. Wind flexibility changes the shape response without slowing the throw; high damping keeps it from wobbling.';
  bodyGroup.append(bodyHint);
  const bodyReadout = document.createElement('p'); bodyReadout.id = 'body-deformation-readout';
  bodyReadout.className = 'source-credit'; bodyGroup.append(bodyReadout);
  const applyParameters = values => {
    for (const [key] of fields) {
      const input = $(`scene-${key}`);
      input.value = Number.isFinite(values?.[key]) ? values[key] : PALM_DEFAULTS[key];
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  };
  async function activate(next) {
    if (!['field', PALM_SCENE_ID, PORTAL_SCENE_ID, COMBINED_SCENE_ID].includes(next)) next = 'field';
    const token = ++request;
    $('scene-choice').disabled = true;
    $('scene-choice').setAttribute('aria-busy', 'true');
    try {
      await onScene(next);
      if (token !== request) return;
      id = next; $('scene-choice').value = id;
      $('palm-scene-controls').hidden = ![PALM_SCENE_ID, COMBINED_SCENE_ID].includes(id);
      $('portal-scene-controls').hidden = ![PORTAL_SCENE_ID, COMBINED_SCENE_ID].includes(id);
      $('combined-scene-controls').hidden = id !== COMBINED_SCENE_ID;
      $('scene-help').textContent = id === COMBINED_SCENE_ID
        ? 'Basic 2 · Wave to push particles. Palm up at her feet to lift and throw; palm down at her head to squash through a portal. Catch the dancer again at the exit.'
        : id === PORTAL_SCENE_ID
        ? 'Basic 2 · She dances freely until you press a face-down palm onto her head. Squash toward the floor; the exit launches upward at your downward stroke speed.'
        : id === PALM_SCENE_ID
        ? 'Basic 2 · Align an upturned palm beneath her feet. Lift to carry, lift fast then brake to toss, or pull down quickly to let her fall. Native VR hands or webcam hands.'
        : 'The original field: recorded floor travel and hand-driven particles.';
      $('scene-state').hidden = id === 'field';
      $('palm-debug-toggle').hidden = id === 'field';
      $('hand-scene-help').textContent = id === COMBINED_SCENE_ID
        ? 'All three interactions in one scene. A carrying hand controls the dancer while a free hand can still push particles. Native VR/webcam gestures switch automatically.'
        : id === PORTAL_SCENE_ID
        ? 'Mouse palm: hold the left button at her head and drag down. Native VR/webcam: face your open palm down and press toward the floor. Raise above the new dancer to repeat.'
        : id === PALM_SCENE_ID
        ? 'Mouse palm: hold the left button near her feet, then drag to carry, squash and sway. Lift fast then stop to toss. Native VR/webcam: use an open palm facing up.'
        : 'Vision Pro: enter VR and allow hand tracking. Wave an open hand to push particles. No pinch needed.';
    } catch {
      $('scene-choice').value = id;
      $('scene-help').textContent = 'Scene could not load. Select it again to retry.';
      throw new Error('Scene could not load');
    } finally {
      if (token === request) { $('scene-choice').disabled = false; $('scene-choice').setAttribute('aria-busy', 'false'); }
    }
  }
  $('scene-choice').addEventListener('change', () => { activate($('scene-choice').value).catch(() => {}); });
  $('reset-palm-parameters').addEventListener('click', () => { applyParameters(PALM_DEFAULTS); onReset(); });
  $('reset-palm-scene').addEventListener('click', onReset);
  $('preview-palm-toss').addEventListener('click', onPreview);
  return { activate, get id() { return id; }, capture: () => ({ id, palm: { ...parameters }, portal: portalControls.capture(), mouseGesture: $('combined-mouse-gesture').value }),
    restore: async settings => {
      applyParameters(settings?.palm || parameters); portalControls.restore(settings?.portal || portalParameters);
      if (gestures.includes(settings?.mouseGesture)) {
        $('combined-mouse-gesture').value = settings.mouseGesture; $('combined-mouse-gesture').dispatchEvent(new Event('change'));
      }
      await activate(settings?.id || 'field');
    },
    updateBody: (body, meshOnly) => {
      if (!body) return;
      const message = meshOnly ? 'Mesh only is active. Switch to particles to see squash and sway.'
        : `${body.squash < 0 ? 'Stretch' : 'Squash'} ${Math.abs(body.squash * 100).toFixed(1)}% · top sway ${(Math.hypot(...body.sway) * 100).toFixed(1)} cm`;
      if (bodyReadout.textContent !== message) bodyReadout.textContent = message;
    },
    update: state => {
      const message = id === PORTAL_SCENE_ID || (id === COMBINED_SCENE_ID && state.interaction === 'portal')
        ? state.debug.blocked || (state.mode === 'settling' ? `Portal launch · ${state.exitVelocity.toFixed(2)} m/s`
          : state.mode === 'flight' ? state.velocity > 0 ? 'Shooting up · dancing freely' : 'Landing · dancing freely'
          : state.progress > 0 ? `${Math.round(state.progress * 100)}% transferred · ${state.mode === 'paused' ? 'Palm paused · resume at the squash height' : 'Press down · watch the other side rise'}`
          : 'Palm face down · start above her head')
        : state.mode === 'supported' ? 'On your palm' : state.mode === 'flight'
        ? state.velocity > 0 ? 'Floating up' : 'Feather landing' : id === COMBINED_SCENE_ID
        ? 'Wave to push · Palm up to lift · Palm down to portal' : 'On the floor · Ready for your palm';
      if ($('scene-state').textContent !== message) $('scene-state').textContent = message;
    },
  };
}
