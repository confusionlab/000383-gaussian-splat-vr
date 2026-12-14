import { DEFAULT_OPACITY_CURVE, normalizeOpacityCurve, opacitySampler } from './opacity-curve.js';

const NS = 'http://www.w3.org/2000/svg';
const plot = { left: 25, right: 227, top: 15, bottom: 135 };
const xOf = age => plot.left + age * (plot.right - plot.left);
const yOf = opacity => plot.bottom - opacity * (plot.bottom - plot.top);

export function createOpacityCurveEditor(container, initial, onChange) {
  container.innerHTML = `
    <div class="curve-heading"><span id="opacity-curve-label">Opacity over life</span><button type="button" class="curve-reset">Reset curve</button></div>
    <svg class="opacity-graph" viewBox="0 0 240 160" role="group" aria-labelledby="opacity-curve-label" aria-describedby="opacity-curve-help">
      <path class="curve-grid" d="M25 15H227M25 75H227M25 135H227M25 15V135M126 15V135M227 15V135" />
      <text class="curve-axis" x="20" y="18" text-anchor="end">100</text><text class="curve-axis" x="20" y="138" text-anchor="end">0</text>
      <text class="curve-axis" x="25" y="151">Birth</text><text class="curve-axis" x="227" y="151" text-anchor="end">End of life</text>
      <path class="curve-area" /><path class="curve-line" />
      <g class="curve-points"></g>
    </svg>
    <div class="curve-readout"><output aria-live="off"></output><span>Life % / Opacity %</span></div>
    <p id="opacity-curve-help" class="curve-help">Click to add · Drag to move<br>Double-click a point to remove</p>`;
  const svg = container.querySelector('svg'), group = container.querySelector('.curve-points');
  const line = container.querySelector('.curve-line'), area = container.querySelector('.curve-area');
  const output = container.querySelector('output');
  const nodes = new Map();
  let points = [], selected = null, nextId = 0, drag = null;
  const getPoints = () => points.map(point => [point.x, point.y]);
  const byId = id => points.find(point => point.id === id);
  function render() {
    const sample = opacitySampler(getPoints());
    const path = Array.from({ length: 129 }, (_, i) => `${i ? 'L' : 'M'}${xOf(i / 128).toFixed(2)},${yOf(sample(i / 128)).toFixed(2)}`).join(' ');
    line.setAttribute('d', path);
    area.setAttribute('d', `${path} L${plot.right},${plot.bottom} L${plot.left},${plot.bottom} Z`);
    for (const [id, node] of nodes) if (!byId(id)) { node.remove(); nodes.delete(id); }
    points.forEach((point, index) => {
      let node = nodes.get(point.id);
      if (!node) {
        node = document.createElementNS(NS, 'circle');
        node.setAttribute('r', '4.5');
        node.setAttribute('tabindex', '0');
        node.setAttribute('role', 'slider');
        node.setAttribute('aria-valuemin', '0'); node.setAttribute('aria-valuemax', '100');
        node.dataset.pointId = point.id;
        node.classList.add('opacity-point');
        group.append(node); nodes.set(point.id, node);
      }
      node.setAttribute('cx', xOf(point.x)); node.setAttribute('cy', yOf(point.y));
      node.setAttribute('aria-label', `Opacity point ${index + 1}`);
      node.setAttribute('aria-valuenow', Math.round(point.y * 100));
      node.setAttribute('aria-valuetext', `${Math.round(point.x * 100)}% life, ${Math.round(point.y * 100)}% opacity`);
      node.classList.toggle('selected', point.id === selected);
    });
    const point = byId(selected);
    output.value = point ? `${Math.round(point.x * 100)} / ${Math.round(point.y * 100)}` : points.length ? `${points.length} points` : 'Constant 100%';
  }
  function changed() {
    render();
    onChange(getPoints());
    container.dispatchEvent(new CustomEvent('curvechange', { bubbles: true }));
  }
  function setPoints(value) {
    points = normalizeOpacityCurve(value).map(([x, y]) => ({ id: String(++nextId), x, y }));
    selected = null;
    changed();
  }
  function coordinates(event) {
    const point = svg.createSVGPoint(); point.x = event.clientX; point.y = event.clientY;
    const local = point.matrixTransform(svg.getScreenCTM().inverse());
    const x = (local.x - plot.left) / (plot.right - plot.left), y = (plot.bottom - local.y) / (plot.bottom - plot.top);
    return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)), inside: x >= 0 && x <= 1 && y >= 0 && y <= 1 };
  }
  function nearest(event) {
    const target = event.target.closest?.('[data-point-id]');
    if (target) return byId(target.dataset.pointId);
    const rect = svg.getBoundingClientRect(), c = coordinates(event);
    return points.find(point => Math.hypot((point.x - c.x) * (plot.right - plot.left), (point.y - c.y) * (plot.bottom - plot.top)) * rect.width / 240 < 11);
  }
  function move(point, x, y) {
    const index = points.indexOf(point);
    const left = index ? points[index - 1].x : 0, right = index < points.length - 1 ? points[index + 1].x : 1;
    const spacing = Math.min(0.0001, (right - left) / 3);
    point.x = Math.max(index ? left + spacing : 0, Math.min(index < points.length - 1 ? right - spacing : 1, x));
    point.y = Math.max(0, Math.min(1, y));
    changed();
  }
  function remove(point) {
    if (!point) return;
    points = points.filter(candidate => candidate !== point);
    selected = null;
    changed();
  }
  svg.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    event.preventDefault();
    let point = nearest(event);
    if (!point) {
      const c = coordinates(event);
      if (!c.inside) return;
      point = points.find(candidate => Math.abs(candidate.x - c.x) < 0.0001);
      if (point) point.y = c.y;
      else { point = { id: String(++nextId), ...c }; points.push(point); points.sort((a, b) => a.x - b.x); }
      selected = point.id;
      changed();
    } else { selected = point.id; render(); }
    drag = { id: point.id, pointer: event.pointerId };
    svg.setPointerCapture(event.pointerId);
    nodes.get(point.id)?.focus({ preventScroll: true });
  });
  svg.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.pointer) return;
    const point = byId(drag.id), c = coordinates(event);
    if (point) move(point, c.x, c.y);
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) svg.addEventListener(event, () => { drag = null; });
  svg.addEventListener('dblclick', event => { event.preventDefault(); remove(nearest(event)); });
  svg.addEventListener('focusin', event => {
    const point = byId(event.target.dataset.pointId);
    if (point) { selected = point.id; render(); }
  });
  svg.addEventListener('keydown', event => {
    const point = byId(event.target.dataset.pointId);
    if (!point) return;
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Delete', 'Backspace', ' '].includes(event.key)) {
      event.preventDefault(); event.stopPropagation();
      if (event.key === ' ') return;
      if (event.key === 'Delete' || event.key === 'Backspace') { remove(point); svg.focus(); return; }
      const step = event.shiftKey ? 0.05 : 0.01;
      move(point, point.x + (event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0),
        point.y + (event.key === 'ArrowUp' ? step : event.key === 'ArrowDown' ? -step : 0));
    }
  });
  container.querySelector('.curve-reset').addEventListener('click', () => setPoints(DEFAULT_OPACITY_CURVE));
  const editor = { getPoints, setPoints };
  container.opacityCurveEditor = editor;
  setPoints(initial);
  return editor;
}
