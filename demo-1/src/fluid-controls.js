import { FLUID_DEFAULTS, TRAIL_MAX_RATE, TRAIL_MAX_LIFETIME } from './fluid.js';
import { createOpacityCurveEditor } from './opacity-curve-editor.js';

const fields = [
  { key: 'bodyDrag', label: 'Body drag', min: 0, max: 300, step: 1, unit: '%', hint: 'Inertia of the main dots as the dancer moves. Higher values resist changes in direction, carry momentum and overshoot slightly before settling. Zero follows immediately.' },
  { key: 'trailBodyDrag', label: 'Particle body drag', min: 0, max: 100, step: 1, unit: '%', hint: 'How slowly the particle trails follow the main dots. Higher values add more lag, independently of the main dots’ Body drag.' },
  { key: 'trailSize', label: 'Particle size', min: 0.1, max: 3, step: 0.1, unit: '×', hint: 'Size of the trailing particles, independent of the main body dots.' },
  { key: 'trailLifetime', label: 'Lifespan', min: 0.1, max: TRAIL_MAX_LIFETIME, step: 0.1, unit: ' s', hint: 'How long newly emitted particles live before disappearing. The opacity curve controls their brightness over that life.' },
  { key: 'trailRate', label: 'Emission rate', min: 0, max: TRAIL_MAX_RATE, step: 1000, unit: '/s', hint: 'Potential particles emitted each second from the moving body. Zero stops emission; existing particles finish fading.' },
  { key: 'trailMomentum', label: 'Inherited motion', min: 0, max: 2, step: 0.05, unit: '×', hint: 'How much of the surface velocity each particle inherits at birth. Zero leaves particles at their birth positions.' },
  { key: 'trailDrag', label: 'Trail drag', min: 0, max: 5, step: 0.1, hint: 'Resistance slowing emitted particles. Zero preserves their momentum.' },
  { key: 'inertia', label: 'Inertia', min: 0.25, max: 5, step: 0.05, unit: '×', hint: 'Particle mass for mouse, hand, and current forces. Also controls how strongly emitted particles retain their momentum.' },
  { key: 'drag', label: 'Water drag', min: 0, max: 12, step: 0.1, hint: 'How quickly water resistance removes velocity. Higher values settle sooner.' },
  { key: 'returnStrength', label: 'Return to body', min: 0, max: 60, step: 1, hint: 'Strength of the spring pulling each particle toward its moving place on the body.' },
  { key: 'flow', label: 'Current strength', min: 0, max: 3, step: 0.05, hint: 'Strength of the swirling water current. Set to zero for inertia without ambient flow.' },
  { key: 'flowScale', label: 'Eddy scale', min: 0.3, max: 8, step: 0.1, unit: ' m', hint: 'Width of the water eddies. Higher values make larger, broader currents.' },
  { key: 'flowSpeed', label: 'Current speed', min: 0, max: 2, step: 0.05, hint: 'How fast the current evolves. Zero keeps a steady current.' },
  { key: 'pointerStrength', label: 'Motion strength', min: 0, max: 200, step: 1, hint: 'Velocity-to-force gain for mouse, touch and hands. Faster movement transfers more momentum; stationary inputs apply no force.' },
  { key: 'pointerRadius', label: 'Brush radius', min: 0.05, max: 1, step: 0.01, unit: ' m', hint: 'Width of the motion brush in world meters. Pinch to focus a hand brush.' },
];

export function createFluidControls(getSimulation, onInteractionChange) {
  const parameters = { ...FLUID_DEFAULTS };
  const panel = document.getElementById('fluid-fields');
  const pointerPanel = document.getElementById('pointer-fields');
  const trailPanel = document.getElementById('trail-fields');
  const bodyPanel = document.getElementById('body-fields');
  const curveContainer = document.getElementById('trail-opacity-editor');
  const opacityCurve = createOpacityCurveEditor(curveContainer, parameters.trailOpacityCurve, points => {
    parameters.trailOpacityCurve = points;
    getSimulation()?.setParameters(parameters);
  });
  for (const field of fields) {
    const label = document.createElement('label');
    label.className = 'range-row';
    label.htmlFor = `fluid-${field.key}`;
    const name = document.createElement('span');
    name.textContent = field.label;
    const output = document.createElement('output');
    output.id = `fluid-${field.key}-value`;
    output.htmlFor = label.htmlFor;
    const input = document.createElement('input');
    Object.assign(input, { id: label.htmlFor, type: 'range', min: field.min, max: field.max, step: field.step, value: parameters[field.key] });
    input.setAttribute('aria-description', field.hint);
    const update = () => {
      parameters[field.key] = Number(input.value);
      const decimals = field.step < 0.1 ? 2 : field.step < 1 ? 1 : 0;
      output.value = `${parameters[field.key].toFixed(decimals)}${field.unit || ''}`;
      input.style.setProperty('--fill', `${(parameters[field.key] - field.min) / (field.max - field.min) * 100}%`);
      getSimulation()?.setParameters(parameters);
    };
    input.addEventListener('input', update);
    label.append(name, output, input);
    (field.key === 'bodyDrag' ? bodyPanel : field.key.startsWith('trail') ? trailPanel : field.key.startsWith('pointer') ? pointerPanel : panel).append(label);
    if (field.key === 'trailLifetime') trailPanel.append(curveContainer);
    update();
  }
  document.getElementById('reform').addEventListener('click', () => getSimulation()?.reset());
  document.getElementById('reset-water').addEventListener('click', () => {
    for (const field of fields) {
      const input = document.getElementById(`fluid-${field.key}`);
      input.value = FLUID_DEFAULTS[field.key];
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    opacityCurve.setPoints(FLUID_DEFAULTS.trailOpacityCurve);
    getSimulation()?.reset();
  });
  for (const button of document.querySelectorAll('[data-interaction]')) {
    button.addEventListener('click', () => {
      document.querySelectorAll('[data-interaction]').forEach(other => {
        other.setAttribute('aria-pressed', String(other === button));
      });
      onInteractionChange(button.dataset.interaction);
    });
  }
  const toggle = document.getElementById('settings-toggle');
  toggle.addEventListener('click', () => {
    const open = document.body.classList.toggle('settings-open');
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'Close settings ×' : 'Adjust field ↗';
  });
  return { parameters, opacityCurve };
}
