import { PARTICLE_SHADING_DEFAULTS } from './particle-shading.js';

const fields = [
  { key: 'brightness', label: 'brightness', uniform: 'uParticleBrightness', max: 300, step: 1, scale: 100, unit: '%', hint: 'Brightness of the dots and their halos. Zero hides this layer.' },
  { key: 'glow', label: 'glow', uniform: 'uGlow', max: 200, step: 1, scale: 100, unit: '%', hint: 'Strength of the soft light around each dot. Zero restores the original shading.' },
  { key: 'spread', label: 'glow spread', uniform: 'uGlowSpread', min: 1, max: 6, step: 0.1, scale: 1, unit: '×', hint: 'Width of the glow halo. The central dot keeps its original size. Requires glow above zero.' },
  { key: 'softness', label: 'edge softness', uniform: 'uEdgeSoftness', max: 100, step: 1, scale: 100, unit: '%', hint: 'Shape of each dot: crisp at zero, soft and diffuse at 100%.' },
];

export function createParticleShadingControls(getParticles) {
  const settings = { main: { ...PARTICLE_SHADING_DEFAULTS }, trail: { ...PARTICLE_SHADING_DEFAULTS } };
  const apply = () => {
    const points = getParticles();
    for (const [layer, material] of [['main', points?.material], ['trail', points?.userData.trails?.points.material]]) {
      if (material) for (const field of fields) material.uniforms[field.uniform].value = settings[layer][field.key] / field.scale;
    }
  };
  const panel = document.getElementById('particle-shading-fields');
  for (const [layer, title] of [['main', 'Main dots'], ['trail', 'Trail particles']]) {
    const group = document.createElement('fieldset'); group.className = 'shading-group';
    const legend = document.createElement('legend'); legend.textContent = title; group.append(legend);
    for (const field of fields) {
      const label = document.createElement('label'); label.className = 'range-row'; label.htmlFor = `shading-${layer}-${field.key}`;
      const name = document.createElement('span'); name.textContent = `${layer === 'main' ? 'Main' : 'Trail'} ${field.label}`;
      const output = document.createElement('output'); output.id = `${label.htmlFor}-value`; output.htmlFor = label.htmlFor;
      const input = document.createElement('input');
      Object.assign(input, { id: label.htmlFor, type: 'range', min: field.min ?? 0, max: field.max, step: field.step, value: settings[layer][field.key] });
      input.setAttribute('aria-description', field.hint);
      const update = () => {
        const value = Number(input.value); settings[layer][field.key] = value;
        output.value = `${value.toFixed(field.step < 1 ? 1 : 0)}${field.unit}`;
        input.style.setProperty('--fill', `${(value - Number(input.min)) / (field.max - Number(input.min)) * 100}%`);
        apply();
      };
      input.addEventListener('input', update);
      label.append(name, output, input); group.append(label); update();
    }
    panel.append(group);
  }
  document.getElementById('reset-particle-shading').addEventListener('click', () => {
    for (const layer of ['main', 'trail']) for (const field of fields) {
      const input = document.getElementById(`shading-${layer}-${field.key}`);
      input.value = PARTICLE_SHADING_DEFAULTS[field.key]; input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  return { apply };
}
