import { PORTAL_DEFAULTS } from './portal-scene.js';
import { CAMERA_RANGE_FIELDS } from './camera-range.js';

const KEY = 'body-field-demo-1:portal-parameters:v1';
const fields = [
  ['captureRadius', 'Palm press width', .15, .9, .01, ' m'],
  ['catchTolerance', 'Head contact tolerance', .08, .5, .01, ' m'],
  ['palmDown', 'Palm-down threshold', .1, .95, .05, ''],
  ['splash', 'Impact splash', 0, 3, .05, '×'],
  ['riseHeight', 'Rise height', .2, 12, .05, ' m'],
  ['spread', 'Fluid spread', .1, 1.5, .05, '×'],
  ['gravity', 'Exit gravity', .2, 6, .1, ' m/s²'],
  ['fallSpeed', 'Exit descent speed', .08, 2, .02, ' m/s'],
  ...CAMERA_RANGE_FIELDS,
];

export function createPortalControls(parameters, onReset, onPreview) {
  const $ = id => document.getElementById(id);
  let saved;
  try { saved = JSON.parse(localStorage.getItem(KEY)); } catch { /* Optional storage. */ }
  if (saved && ((saved.heightDefaultsVersion ?? 0) < 2 && saved.riseHeight === .8
    || (saved.heightDefaultsVersion ?? 0) < 3 && saved.riseHeight === 3.2))
    saved.riseHeight = PORTAL_DEFAULTS.riseHeight;
  if (saved && saved.rangeDefaultsVersion !== 2 && saved.cameraDistance === 1)
    saved.cameraDistance = PORTAL_DEFAULTS.cameraDistance;
  for (const [key, label, min, max, step, unit] of fields) {
    parameters[key] = Math.max(min, Math.min(max, Number.isFinite(saved?.[key]) ? saved[key] : parameters[key]));
    const row = document.createElement('label'); row.className = 'range-row'; row.htmlFor = `portal-${key}`;
    const span = document.createElement('span'); span.textContent = label;
    const output = document.createElement('output'); output.htmlFor = row.htmlFor;
    const input = document.createElement('input');
    Object.assign(input, { id: row.htmlFor, type: 'range', min, max, step, value: parameters[key] });
    if (key === 'riseHeight') input.setAttribute('aria-description', 'Additional lift above the floor. Resistance builds gently across the rise and levels off smoothly. This is a soft target, so fast launches can overshoot it.');
    if (key === 'cameraDistance') input.setAttribute('aria-description', 'Preferred horizontal distance from the viewer while landing. Zero disables range correction. Desktop framing may require more distance.');
    const update = () => {
      parameters[key] = Number(input.value); output.value = `${parameters[key].toFixed(2)}${unit}`;
      input.style.setProperty('--fill', `${(parameters[key] - min) / (max - min) * 100}%`);
    };
    input.addEventListener('input', () => {
      update();
      try { localStorage.setItem(KEY, JSON.stringify({ ...parameters, heightDefaultsVersion: 3, rangeDefaultsVersion: 2 })); } catch { /* Session-only controls. */ }
    });
    row.append(span, output, input); $('portal-fields').append(row); update();
  }
  const restore = values => {
    for (const [key] of fields) {
      $(`portal-${key}`).value = Number.isFinite(values?.[key]) ? values[key] : PORTAL_DEFAULTS[key];
      $(`portal-${key}`).dispatchEvent(new Event('input', { bubbles: true }));
    }
  };
  $('preview-portal').addEventListener('click', onPreview);
  $('reset-portal').addEventListener('click', onReset);
  $('reset-portal-parameters').addEventListener('click', () => { restore(PORTAL_DEFAULTS); onReset(); });
  return { restore, capture: () => ({ ...parameters }) };
}
