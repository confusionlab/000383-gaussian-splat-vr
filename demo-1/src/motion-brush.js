// Screen-space velocity comes only from input samples, never camera motion.
// A new/reacquired pointer establishes a baseline without imparting an impulse.
export class MotionBrush {
  constructor({ smoothing = 0.025, deadzone = 0.006, timeout = 90 } = {}) {
    Object.assign(this, { smoothing, deadzone, timeout });
    this.clear();
  }

  clear() {
    this.time = null;
    this.receivedTime = null;
    this.x = this.y = this.vx = this.vy = 0;
    this.startX = this.startY = 0;
    this.pending = false;
    this.pinching = false;
  }

  sample(x, y, time, receivedTime = time) {
    if (![x, y, time].every(Number.isFinite)) { this.clear(); return; }
    const dt = this.time === null ? 0 : (time - this.time) / 1000;
    const dx = x - this.x, dy = y - this.y;
    if (dt <= 0 || dt > 0.18 || Math.hypot(dx, dy) > 0.5) {
      this.vx = this.vy = 0;
      this.startX = x; this.startY = y;
      this.pending = false;
    } else {
      if (!this.pending) { this.startX = this.x; this.startY = this.y; }
      this.pending = true;
      const blend = this.smoothing ? 1 - Math.exp(-dt / this.smoothing) : 1;
      this.vx += (dx / Math.max(dt, 0.004) - this.vx) * blend;
      this.vy += (dy / Math.max(dt, 0.004) - this.vy) * blend;
      // A truly still sample stops driving immediately. Particle momentum is
      // stored by the simulation, not by an indefinitely active pointer.
      if (Math.hypot(dx, dy) < 0.00001) this.vx = this.vy = 0;
    }
    this.x = x; this.y = y; this.time = time;
    this.receivedTime = receivedTime;
  }

  read(now) {
    const age = this.receivedTime === null ? Infinity : Math.max(0, now - this.receivedTime);
    const decay = Math.exp(-age / 30);
    const vx = this.vx * decay, vy = this.vy * decay;
    const moving = age < this.timeout && Math.hypot(vx, vy) > this.deadzone;
    const result = { x: this.x, y: this.y, startX: this.pending ? this.startX : this.x,
      startY: this.pending ? this.startY : this.y, vx: moving ? vx : 0, vy: moving ? vy : 0,
      active: moving, present: age < this.timeout, pinching: this.pinching };
    this.pending = false;
    return result;
  }
}
