import { HAND_DEFAULTS, HAND_LIMITS, normalizeHandParameters } from './hand-particles.js';

const STORAGE_KEY = 'body-field-demo-1:hand-appearance:v2';
const LEGACY_STORAGE_KEY = 'body-field-demo-1:hand-appearance:v1';
const VISIBILITY_DEFAULTS_VERSION = 2;
const fields = [
  ['meshOpacity', 'Mesh opacity', 1, '%', 'mesh'],
  ['density', 'Surface density', 100, ' dots / hand', 'surface'],
  ['opacity', 'Dot opacity', 1, '%', 'surface'],
  ['dotSize', 'Dot size', .1, ' mm', 'surface'],
  ['scatter', 'Surface scatter', .1, ' mm', 'surface'],
  ['trailRate', 'Hand particle generation', 100, ' /s / hand', 'trails'],
  ['trailLifetime', 'Trail lifespan', .05, ' s', 'trails'],
  ['trailMomentum', 'Inherited motion', .01, '×', 'trails'],
  ['trailSize', 'Trail dot size', .1, '×', 'trails'],
  ['trailOpacity', 'Trail opacity', 1, '%', 'trails'],
  ['trailDrag', 'Trail drag', .1, '', 'trails'],
];

export function createHandAppearanceControls(overlay) {
  const $ = id => document.getElementById(id);
  let parameters = { ...HAND_DEFAULTS };
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    const legacy = saved === null ? JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY) || '{}') : null;
    const previous = saved === null ? legacy : JSON.parse(saved);
    parameters = normalizeHandParameters(previous);
    // Upgrade cached appearance once; later opacity/generation edits persist.
    const version = previous?.visibilityDefaultsVersion || 0;
    if (version < VISIBILITY_DEFAULTS_VERSION) {
      if (version < 1) {
        parameters.opacity = parameters.trailOpacity = 100;
        if (previous?.trailLifetime === 1.35) parameters.trailLifetime = HAND_DEFAULTS.trailLifetime;
      }
      parameters.style = 'mesh'; parameters.meshOpacity = HAND_DEFAULTS.meshOpacity;
      parameters.trailRate = 0;
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...parameters, visibilityDefaultsVersion: VISIBILITY_DEFAULTS_VERSION }));
    }
  }
  catch { /* Browser storage is optional. */ }
  const persist = () => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...parameters, visibilityDefaultsVersion: VISIBILITY_DEFAULTS_VERSION })); $('hand-appearance-status').textContent = ''; }
    catch { $('hand-appearance-status').textContent = 'Browser storage unavailable. Hand settings last for this session.'; }
  };
  const apply = () => {
    overlay.setParameters(parameters);
    $('hand-render-style').value = parameters.style;
    $('hand-particle-fields').hidden = parameters.style !== 'particles';
    $('hand-mesh-controls').hidden = parameters.style !== 'mesh';
  };
  for (const [key, label, step, unit, group] of fields) {
    const row = document.createElement('label'); row.className = 'range-row'; row.htmlFor = `hand-${key}`;
    const name = document.createElement('span'); name.textContent = label;
    const output = document.createElement('output'); output.htmlFor = row.htmlFor; output.id = `${row.htmlFor}-value`;
    const input = document.createElement('input'), [min, max] = HAND_LIMITS[key];
    Object.assign(input, { id: row.htmlFor, type: 'range', min, max, step, value: parameters[key] });
    const update = () => {
      parameters[key] = Number(input.value);
      output.value = `${Number(input.value).toFixed(step >= 1 ? 0 : step < .1 ? 2 : 1)}${unit}`;
      input.style.setProperty('--fill', `${(parameters[key] - min) / (max - min) * 100}%`);
    };
    input.addEventListener('input', () => { update(); apply(); persist(); });
    row.append(name, output, input); $(`hand-${group}-fields`).append(row); update();
  }
  $('hand-render-style').addEventListener('change', () => {
    parameters.style = $('hand-render-style').value; apply(); persist();
  });
  $('reset-hand-appearance').addEventListener('click', () => {
    parameters = { ...HAND_DEFAULTS };
    for (const [key] of fields) {
      const input = $(`hand-${key}`); input.value = parameters[key];
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    apply(); persist();
  });
  apply();
  return { toggleStyle: () => {
    parameters.style = parameters.style === 'particles' ? 'mesh' : 'particles'; apply(); persist();
  } };
}
