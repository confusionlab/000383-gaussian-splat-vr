import * as THREE from 'three';

const STORAGE_KEY = 'body-field-demo-1:palm-debug:v1';
const COLORS = { no: 0xf29382, up: 0xf0c879, contact: 0xb9eda1 };
const number = (value, digits = 2) => Number.isFinite(value) ? value.toFixed(digits) : '—';
const yes = value => value ? 'YES' : 'NO';

export function palmDebugLines(state) {
  const d = state.debug, p = state.parameters;
  if ('progress' in state) {
    const lines = [`Input: ${d.input.kind || 'Waiting'} · ${d.input.status || 'Waiting for tracking'}`,
      `State: ${state.mode} · transferred: ${Math.round(state.progress * 100)}%`,
      `Head height: ${number(state.height)} m · press: ${number(state.anchored ? -state.velocity : 0)} m/s`,
      `Exit: ${number(state.anchored ? state.exitVelocity : state.velocity)} m/s · launch: ${number(state.launchSpeed)} m/s`,
      `Completed portals: ${state.transfers} · anchored: ${yes(state.anchored)}`];
    if (d.blocked) lines.push(`Blocked: ${d.blocked}`);
    if (!d.hands.length) lines.push('', d.input.hint || 'Show an open palm facing down above her head.');
    for (const hand of d.hands) lines.push('', `${hand.id.toUpperCase()} · tracked ${yes(hand.tracked)} · open ${yes(hand.open)}`,
      `Palm facing down: ${hand.upKnown ? yes(hand.palmDown) : 'UNKNOWN'} (${number(hand.up)} ≤ ${number(-p.palmDown)})`,
      `Contact: ${yes(hand.contact)} · pressing: ${yes(hand.held)}`,
      `Side gap: ${number(hand.lateral)} / ${number(p.captureRadius)} m`,
      `Head gap: ${number(hand.heightGap)} / ±${number(p.catchTolerance)} m`, hand.reason);
    return lines;
  }
  const lines = [`Input: ${d.input.kind || 'Waiting'} · ${d.input.status || 'Waiting for tracking'}`,
    `State: ${state.mode} · holding: ${state.support || 'none'}`,
    `Dancer: ${number(state.height)} m · ${number(state.velocity)} m/s`,
    `Tosses: ${state.tosses} · armed: ${yes(d.tossArmed)} · peak: ${number(d.liftPeak)} m/s`];
  if (d.blocked) lines.push(`Blocked: ${d.blocked}`);
  if (state.mode === 'supported') lines.push(`Carry offset: ${state.supportOffset.map(value => number(value)).join(', ')} m`);
  if (d.releaseReason) lines.push(`Release: ${d.releaseReason}`);
  if (!d.hands.length) lines.push('', d.input.hint || 'No hand samples. Show an open palm to the tracker.');
  for (const hand of d.hands) {
    lines.push('', `${hand.id.toUpperCase()} · tracked ${yes(hand.tracked)} · open ${yes(hand.open)}`,
      `Palm facing up: ${hand.upKnown ? yes(hand.palmUp) : 'UNKNOWN'}  (${number(hand.up)} ≥ ${number(p.palmUp)})`,
      `Palm up + contact: ${yes(hand.contact)} · carrying: ${yes(hand.held)}`,
      `Side gap: ${number(hand.lateral)} / ${number(p.captureRadius)} m`,
      `Height gap: ${number(hand.heightGap)} / ±${number(p.catchTolerance)} m`,
      `Lift: ${number(hand.velocity)} m/s · acceleration: ${number(hand.acceleration)} m/s²`,
      hand.reason);
  }
  lines.push('', 'Green: contact · amber: palm up · red: not ready');
  return lines;
}

// DOM for desktop; a viewer-relative canvas and world markers inside WebXR.
// All values come from the same gates used to acquire support, not a second
// interpretation of the gesture. Updating the display never enables input.
export class PalmDebugOverlay {
  constructor(scene) {
    this.button = document.getElementById('palm-debug-toggle');
    this.panel = document.getElementById('palm-debug-panel');
    this.text = document.getElementById('palm-debug-text');
    this.enabled = false; this.visible = false; this.lastDraw = -Infinity; this.drawKey = '';
    try { this.enabled = localStorage.getItem(STORAGE_KEY) === 'true'; } catch { /* Session-only debug. */ }
    this.button.addEventListener('click', () => this.toggle());
    this.syncButton();
    this.markers = new THREE.Group(); this.markers.name = 'Palm contact debug markers'; this.markers.visible = false;
    scene.add(this.markers);
    const material = color => new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false, transparent: true, opacity: .85 });
    this.target = new THREE.Mesh(new THREE.RingGeometry(.94, 1, 64), material(0x8ec9f0));
    this.target.rotation.x = -Math.PI / 2; this.target.renderOrder = 10002;
    this.markers.add(this.target);
    this.hands = [0, 1].map(() => {
      const projected = new THREE.Mesh(new THREE.SphereGeometry(.026, 12, 8), material(COLORS.no));
      projected.renderOrder = 10003;
      const normal = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), .13, COLORS.no, .035, .02);
      for (const object of [normal.line, normal.cone]) {
        object.material.depthTest = false; object.material.depthWrite = false; object.renderOrder = 10003;
      }
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
        new THREE.LineBasicMaterial({ color: COLORS.no, transparent: true, opacity: .5, depthTest: false, depthWrite: false }));
      line.renderOrder = 10002;
      this.markers.add(projected, normal, line);
      return { projected, normal, line };
    });
    this.canvas = document.createElement('canvas'); this.canvas.width = 1200; this.canvas.height = 1100;
    this.context = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas); this.texture.colorSpace = THREE.SRGBColorSpace;
    this.viewerPanel = new THREE.Group(); this.viewerPanel.name = 'Palm debug readout'; this.viewerPanel.matrixAutoUpdate = false;
    this.viewerPanel.visible = false; scene.add(this.viewerPanel);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(.76, .76 * 1100 / 1200),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    mesh.position.set(-.52, -.18, -1.45); mesh.renderOrder = 10004; this.viewerPanel.add(mesh);
  }

  syncButton() {
    this.button.textContent = this.enabled ? 'Hide palm debug' : 'Show palm debug';
    this.button.setAttribute('aria-pressed', String(this.enabled));
  }

  toggle() {
    this.enabled = !this.enabled; this.syncButton(); this.lastDraw = -Infinity;
    try { localStorage.setItem(STORAGE_KEY, String(this.enabled)); } catch { /* Session-only debug. */ }
    if (!this.enabled) this.hide();
  }

  hide() { this.visible = false; this.panel.hidden = true; this.viewerPanel.visible = this.markers.visible = false; }

  update({ active, xr, state, viewMatrix, now }) {
    if (!active || !this.enabled) { this.hide(); return; }
    this.visible = true; this.panel.hidden = xr; this.markers.visible = true;
    this.viewerPanel.visible = xr && !!viewMatrix;
    if (this.viewerPanel.visible) {
      this.viewerPanel.matrix.fromArray(viewMatrix); this.viewerPanel.matrixWorldNeedsUpdate = true;
    }
    const d = state.debug;
    this.target.position.fromArray(d.target); this.target.position.y += .006;
    this.target.scale.setScalar(state.parameters.captureRadius);
    for (let i = 0; i < this.hands.length; i++) {
      const marker = this.hands[i], hand = d.hands[i];
      marker.projected.visible = !!hand?.position;
      marker.normal.visible = !!hand?.point && !!hand?.normal;
      marker.line.visible = !!hand?.position && !!hand?.point;
      if (!hand) continue;
      const color = hand.contact ? COLORS.contact : (hand.palmUp || hand.palmDown) ? COLORS.up : COLORS.no;
      if (hand.position) { marker.projected.position.fromArray(hand.position); marker.projected.material.color.setHex(color); }
      if (marker.normal.visible) {
        marker.normal.position.fromArray(hand.point); marker.normal.setDirection(new THREE.Vector3(...hand.normal)); marker.normal.setColor(color);
      }
      if (marker.line.visible) {
        const positions = marker.line.geometry.attributes.position;
        positions.setXYZ(0, ...hand.point); positions.setXYZ(1, ...hand.position); positions.needsUpdate = true;
        marker.line.geometry.computeBoundingSphere(); marker.line.material.color.setHex(color);
      }
    }
    if (now - this.lastDraw < 100) return;
    this.lastDraw = now;
    const lines = palmDebugLines(state), key = lines.join('\n');
    if (key === this.drawKey) return;
    this.drawKey = key; this.text.textContent = key;
    const c = this.context;
    c.clearRect(0, 0, 1200, 1100); c.fillStyle = 'rgba(8, 15, 12, .94)'; c.fillRect(0, 0, 1200, 1100);
    c.strokeStyle = '#689a78'; c.lineWidth = 3; c.strokeRect(2, 2, 1196, 1096);
    c.font = '500 34px "IBM Plex Mono", monospace'; c.fillStyle = '#c8ecaf'; c.fillText(state.combined ? 'PALM / COMBINED · DEBUG' : 'progress' in state ? 'PALM / PORTAL · DEBUG' : 'PALM / FEATHER · DEBUG', 32, 54);
    c.font = '30px "IBM Plex Mono", monospace';
    for (let i = 0; i < lines.length; i++) {
      c.fillStyle = lines[i].includes('YES') ? '#b9eda1' : lines[i].includes('NO') || lines[i].includes('Blocked:') ? '#f0c879' : '#e4ebe1';
      c.fillText(lines[i], 32, 102 + i * 37, 1136);
    }
    this.texture.needsUpdate = true;
  }

  getState() {
    return { enabled: this.enabled, visible: this.visible, xrPanelVisible: this.viewerPanel.visible,
      markersVisible: this.markers.visible, text: this.drawKey };
  }
}
