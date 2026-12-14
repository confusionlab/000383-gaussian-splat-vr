const STORAGE_KEY = 'body-field-demo-1:presets:v1';

// Reuse the controls' own handlers so restored settings reach the renderer,
// simulation, and labels through the same path as manual changes.
export function createPresets({ applyMotion, resetParticles, sceneControls }) {
  const $ = id => document.getElementById(id);
  const choice = $('preset-choice');
  const form = $('preset-form');
  const name = $('preset-name');
  const status = $('preset-status');
  const ranges = [...document.querySelectorAll('#field-controls input[type=range], #speed')]
    .filter(input => input.id !== 'motion-seek' && !input.closest('[data-scene-parameters], [data-global-hand-settings]'));
  const capture = () => ({
    ranges: Object.fromEntries(ranges.map(input => [input.id, Number(input.value)])),
    color: document.querySelector('.swatch.active')?.dataset.color,
    motionId: $('motion-choice').value,
    distribution: $('body-distribution').value,
    opacityCurve: $('trail-opacity-editor').opacityCurveEditor.getPoints(),
    interaction: document.querySelector('[data-interaction][aria-pressed=true]')?.dataset.interaction,
    grid: $('grid-toggle').getAttribute('aria-pressed') === 'true',
    scene: sceneControls.capture(),
  });
  const defaults = capture();
  let presets = [], applying = false, defaultId = 'default';
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{"version":1,"presets":[]}');
    if (saved.version !== 1 || !Array.isArray(saved.presets)) throw new Error('Invalid presets');
    const ids = new Set();
    presets = saved.presets.filter(preset => {
      if (!preset || typeof preset.id !== 'string' || !preset.id || preset.id === 'default' || ids.has(preset.id)
        || typeof preset.name !== 'string' || !preset.name.trim() || preset.name.length > 60
        || !preset.settings || typeof preset.settings !== 'object' || !preset.settings.ranges
        || typeof preset.settings.ranges !== 'object') return false;
      ids.add(preset.id);
      return true;
    });
    if (presets.some(preset => preset.id === saved.defaultId)) defaultId = saved.defaultId;
  } catch {
    status.textContent = 'Saved presets could not be read. You can save a new preset.';
  }
  const selected = () => presets.find(preset => preset.id === choice.value);
  function render(id = choice.value) {
    const custom = new Option('Custom settings', '');
    custom.disabled = true;
    const option = (label, id) => new Option(`${label}${id === defaultId ? ' · Startup default' : ''}`, id);
    choice.replaceChildren(custom, option('Default settings', 'default'), ...presets.map(preset => option(preset.name, preset.id)));
    choice.value = id;
    if (!choice.value) choice.value = 'default';
    refreshButtons();
  }
  function refreshButtons() {
    choice.disabled = applying;
    $('preset-new').disabled = applying;
    $('preset-update').disabled = applying || !selected();
    $('preset-default').disabled = applying || !choice.value || choice.value === defaultId;
    $('preset-default').textContent = choice.value === defaultId ? 'Default on startup' : 'Set as default';
    form.querySelectorAll('input, button').forEach(control => { control.disabled = applying; });
    choice.setAttribute('aria-busy', String(applying));
  }
  function persist(next, id, message, nextDefaultId = defaultId) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, presets: next, defaultId: nextDefaultId }));
    } catch {
      status.textContent = 'Could not save. Browser storage is unavailable or full.';
      return false;
    }
    presets = next;
    defaultId = nextDefaultId;
    render(id);
    status.textContent = message;
    return true;
  }
  function markChanged() {
    if (applying) return;
    const preset = selected();
    if (!preset) choice.value = '';
    refreshButtons();
    status.textContent = preset ? 'Unsaved changes · Update preset to keep them.' : 'Custom settings · Save as a new preset.';
  }
  async function applySelected() {
    const settings = selected()?.settings || defaults;
    applying = true;
    form.hidden = true;
    refreshButtons();
    status.textContent = 'Applying preset…';
    try {
      await sceneControls.restore(settings.scene);
      if (typeof settings.motionId === 'string') await applyMotion(settings.motionId);
      $('body-distribution').value = ['surface', 'volume', 'both'].includes(settings.distribution) ? settings.distribution : 'surface';
      $('body-distribution').dispatchEvent(new Event('change', { bubbles: true }));
      for (const input of ranges) {
        const value = settings.ranges[input.id] ?? defaults.ranges[input.id];
        if (typeof value !== 'number' || !Number.isFinite(value)) continue;
        input.value = Math.min(Number(input.max), Math.max(Number(input.min), value));
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      $('trail-opacity-editor').opacityCurveEditor.setPoints(settings.opacityCurve ?? defaults.opacityCurve);
      const color = [...document.querySelectorAll('.swatch')].find(button => button.dataset.color === settings.color);
      color?.click();
      const mode = [...document.querySelectorAll('[data-interaction]')].find(button => button.dataset.interaction === settings.interaction);
      mode?.click();
      if (typeof settings.grid === 'boolean' && settings.grid !== ($('grid-toggle').getAttribute('aria-pressed') === 'true')) $('grid-toggle').click();
      resetParticles();
      status.textContent = `Applied ${selected()?.name || 'default settings'}.`;
    } catch {
      choice.value = '';
      status.textContent = 'Could not apply the motion. Choose the preset again to retry.';
    } finally {
      applying = false;
      refreshButtons();
    }
  }
  choice.addEventListener('change', applySelected);
  $('preset-new').addEventListener('click', () => {
    form.hidden = false;
    name.value = '';
    status.textContent = '';
    name.focus();
  });
  $('preset-cancel').addEventListener('click', () => {
    form.hidden = true;
    $('preset-new').focus();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const label = name.value.trim();
    if (!label) {
      status.textContent = 'Enter a preset name.';
      name.focus();
      return;
    }
    if (presets.some(preset => preset.name.toLowerCase() === label.toLowerCase())) {
      status.textContent = 'That name already exists. Choose another name, or select it and use Update preset.';
      name.focus();
      return;
    }
    const preset = { id: crypto.randomUUID(), name: label, settings: capture() };
    if (persist([...presets, preset], preset.id, `Saved ${label}.`)) {
      form.hidden = true;
      choice.focus();
    }
  });
  $('preset-update').addEventListener('click', () => {
    const preset = selected();
    if (!preset || applying) return;
    persist(presets.map(item => item === preset ? { ...preset, settings: capture() } : item), preset.id, `Updated ${preset.name}.`);
  });
  $('preset-default').addEventListener('click', () => {
    if (applying || !choice.value || choice.value === defaultId) return;
    persist(presets, choice.value, `${selected()?.name || 'Default settings'} will load automatically.`, choice.value);
  });
  for (const input of ranges) input.addEventListener('input', markChanged);
  $('motion-choice').addEventListener('change', markChanged);
  $('scene-choice').addEventListener('change', markChanged);
  document.querySelectorAll('[data-scene-parameters] input').forEach(input => input.addEventListener('input', markChanged));
  $('body-distribution').addEventListener('change', markChanged);
  $('trail-opacity-editor').addEventListener('curvechange', markChanged);
  $('grid-toggle').addEventListener('change', markChanged);
  document.querySelectorAll('.swatch, [data-interaction], #reset-water').forEach(button => button.addEventListener('click', markChanged));
  render(defaultId);
  return { ready: defaultId !== 'default' ? applySelected() : Promise.resolve() };
}
