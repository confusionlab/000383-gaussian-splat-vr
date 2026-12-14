import * as THREE from 'three';

// Mouse/touch transport for the same palm gates and physics used by hand input.
// Reproject the previous screen position with the current camera, like XR hands.
export class MousePalmInput {
  constructor(canvas, cursor, target) {
    this.canvas = canvas; this.cursor = cursor; this.target = target;
    this.screen = new THREE.Vector2(); this.previous = null; this.enabled = false;
    this.hover = false; this.down = false; this.position = null; this.targetScreen = null;
    this.pending = false; this.sampleTime = null;
    this.ray = new THREE.Raycaster();
    const sample = event => {
      const rect = canvas.getBoundingClientRect();
      this.screen.set((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
      this.hover = true;
      this.pending = true;
    };
    canvas.addEventListener('pointermove', sample);
    canvas.addEventListener('pointerenter', sample);
    canvas.addEventListener('pointerdown', event => {
      if (!this.enabled || event.button !== 0) return;
      sample(event); this.down = true; this.previous = null; this.sampleTime = null;
      canvas.setPointerCapture(event.pointerId); event.preventDefault();
    });
    canvas.addEventListener('pointerup', () => { this.down = false; this.previous = null; });
    canvas.addEventListener('pointerleave', event => { if (!canvas.hasPointerCapture(event.pointerId)) this.clear(); });
    canvas.addEventListener('pointercancel', () => this.clear());
    canvas.addEventListener('lostpointercapture', () => { this.down = false; this.previous = null; });
  }
  clear() {
    this.down = this.hover = false; this.previous = null; this.position = null;
    this.sampleTime = null; this.pending = false;
    this.cursor.hidden = this.target.hidden = true;
  }
  setEnabled(enabled) {
    this.enabled = enabled;
    if (!enabled) { this.clear(); this.target.hidden = true; }
  }
  read(camera, plane, now, up, target) {
    if (!this.enabled) return [];
    const rect = this.canvas.getBoundingClientRect();
    const projected = target.clone().project(camera);
    this.targetScreen = [rect.left + (projected.x + 1) * rect.width / 2, rect.top + (1 - projected.y) * rect.height / 2];
    this.target.hidden = this.down || Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1 || Math.abs(projected.z) > 1;
    this.target.style.transform = `translate(${this.targetScreen[0] - 14}px, ${this.targetScreen[1] - 7}px)`;
    this.cursor.hidden = !this.hover;
    this.cursor.classList.toggle('pressing', this.down);
    this.cursor.textContent = `${this.down ? 'PALM' : 'HOLD'} ${up > 0 ? 'UP ↑' : 'DOWN ↓'}`;
    this.cursor.style.transform = `translate(${rect.left + this.screen.x * rect.width + 14}px, ${rect.top + this.screen.y * rect.height + 12}px)`;
    const project = screen => {
      this.ray.setFromCamera(new THREE.Vector2(screen.x * 2 - 1, 1 - screen.y * 2), camera);
      return this.ray.ray.intersectPlane(plane, new THREE.Vector3());
    };
    this.position = project(this.screen);
    if (!this.down || !this.position) { this.previous = null; return []; }
    let previous = this.screen;
    if (this.pending || !this.previous) {
      previous = this.previous; this.sampleTime = now; this.previous = this.screen.clone();
      this.pending = false;
    } else if (now - this.sampleTime >= 90) {
      // Render frames between pointer events are not hand braking. Supply one
      // stationary heartbeat after an actual pause, keeping a held mouse palm
      // continuous even when the user rests before moving again.
      this.sampleTime = now;
    }
    const palm = { id: 'mouse-palm', tracked: true, open: true, up, time: this.sampleTime,
      position: this.position.clone(), previousPosition: previous && project(previous) };
    return [palm];
  }
  getState() {
    return { enabled: this.enabled, active: this.enabled && this.down, screen: this.screen.toArray(),
      position: this.position?.toArray(), targetScreen: this.targetScreen };
  }
}
