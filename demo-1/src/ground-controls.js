import { GROUND_DEFAULTS } from './ground.js';

const fields = [
  { key: 'brightness', label: 'Floor brightness', uniform: 'uFloorBrightness', max: 200, step: 1, scale: 100, unit: '%', hint: 'Brightness of the floor surface, independent of the reflected dancer.' },
  { key: 'reflection', label: 'Reflection strength', uniform: 'uReflectionStrength', max: 200, step: 1, scale: 100, unit: '%', hint: 'Brightness of the reflected dancer. Zero turns off the reflection pass.' },
  { key: 'softness', label: 'Reflection softness', uniform: 'uReflectionSoftness', max: 4, step: 0.1, scale: 1, unit: ' px', hint: 'Softens reflected dots. Zero gives a sharp reflection.' },
  { key: 'fade', label: 'Edge fade', uniform: 'uEdgeFade', max: 200, step: 1, scale: 100, unit: '%', hint: 'How quickly the floor fades into black with distance. Higher values make a smaller pool of light.' },
];

export function createGroundControls(ground) {
  const panel = document.getElementById('floor-fields');
  for (const field of fields) {
    const label = document.createElement('label');
    label.className = 'range-row'; label.htmlFor = `floor-${field.key}`;
    const name = document.createElement('span'); name.textContent = field.label;
    const output = document.createElement('output'); output.id = `${label.htmlFor}-value`; output.htmlFor = label.htmlFor;
    const input = document.createElement('input');
    Object.assign(input, { id: label.htmlFor, type: 'range', min: 0, max: field.max, step: field.step, value: GROUND_DEFAULTS[field.key] });
    input.setAttribute('aria-description', field.hint);
    const update = () => {
      const value = Number(input.value);
      ground.userData.shading[field.key] = value;
      ground.material.uniforms[field.uniform].value = value / field.scale;
      output.value = `${value.toFixed(field.step < 1 ? 1 : 0)}${field.unit}`;
      input.style.setProperty('--fill', `${value / field.max * 100}%`);
    };
    input.addEventListener('input', update);
    label.append(name, output, input); panel.append(label); update();
  }
  document.getElementById('reset-floor').addEventListener('click', () => {
    for (const field of fields) {
      const input = document.getElementById(`floor-${field.key}`);
      input.value = GROUND_DEFAULTS[field.key];
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
}
