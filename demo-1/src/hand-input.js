import { MotionBrush } from './motion-brush.js';
import { webcamPalmUp } from './palm-scene.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));

// Two independent, mirrored palm brushes. Closed hands release the fluid;
// pinching focuses the same motion into a smaller, stronger brush.
export class HandInput {
  constructor(button) {
    this.button = button;
    this.brushes = [0, 1].map(() => new MotionBrush({ smoothing: 0.065, deadzone: 0.035, timeout: 160 }));
    this.enabled = false; this.starting = false; this.frames = 0; this.error = null;
    this.generation = 0;
    this.palms = [];
    button.addEventListener('click', () => this.enabled || this.starting ? this.stop() : this.start());
    addEventListener('pagehide', () => this.stop());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.stop(); });
    this.renderButton();
  }

  renderButton() {
    this.button.textContent = this.starting ? 'Cancel webcam hands' : this.enabled ? 'Disable webcam hands'
      : this.error || 'Enable webcam hands';
    this.button.setAttribute('aria-pressed', String(this.enabled));
    this.button.setAttribute('aria-busy', String(this.starting));
  }

  async start() {
    if (this.enabled || this.starting) return;
    const generation = ++this.generation;
    this.starting = true; this.error = null; this.renderButton();
    try {
      if (!isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new Error('Camera needs HTTPS · retry');
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } },
      });
      if (generation !== this.generation) { stream.getTracks().forEach(track => track.stop()); return; }
      this.stream = stream;
      stream.getVideoTracks().forEach(track => track.addEventListener('ended', () => {
        if (generation === this.generation) this.fail(new Error('Camera disconnected · retry'));
      }));
      this.video = document.createElement('video');
      this.video.muted = true; this.video.playsInline = true;
      this.video.setAttribute('aria-hidden', 'true');
      this.video.tabIndex = -1;
      Object.assign(this.video.style, { position: 'fixed', width: '1px', height: '1px', opacity: '0', pointerEvents: 'none' });
      document.body.append(this.video);
      this.video.srcObject = stream;
      await this.video.play();
      if (generation !== this.generation) return;
      const base = new URL(import.meta.env.BASE_URL, location.href).href;
      this.worker = new Worker(`${base}hand-worker.js`);
      this.worker.onerror = () => { if (generation === this.generation) this.fail(new Error('Hand tracking failed · retry')); };
      this.worker.onmessage = ({ data }) => {
        if (generation !== this.generation) return;
        if (data.type === 'ready') {
          clearTimeout(this.startupTimer);
          this.starting = false; this.enabled = true; this.renderButton();
          this.scheduleFrame();
        } else if (data.type === 'hands') {
          this.busy = false; this.frames++;
          this.receive(data);
        } else if (data.type === 'error') this.fail(new Error(data.message));
      };
      this.startupTimer = setTimeout(() => {
        if (generation === this.generation) this.fail(new Error('Hand tracking timed out · retry'));
      }, 30000);
      this.worker.postMessage({ type: 'init', base });
    } catch (error) { if (generation === this.generation) this.fail(error); }
  }

  fail(error) {
    console.warn('Hand tracking:', error.message);
    this.stop();
    this.error = error.name === 'NotAllowedError' ? 'Camera denied · retry'
      : error.name === 'NotFoundError' ? 'No camera · retry' : 'Hand tracking unavailable · retry';
    this.renderButton();
  }

  stop() {
    ++this.generation;
    this.enabled = this.starting = this.busy = false;
    clearTimeout(this.startupTimer);
    if (this.video && this.videoCallback !== undefined) this.video.cancelVideoFrameCallback?.(this.videoCallback);
    cancelAnimationFrame(this.animationCallback);
    this.worker?.terminate(); this.worker = null;
    this.stream?.getTracks().forEach(track => track.stop()); this.stream = null;
    if (this.video) { this.video.pause(); this.video.srcObject = null; this.video.remove(); this.video = null; }
    this.brushes.forEach(brush => brush.clear());
    this.palms = [];
    this.renderButton();
  }

  scheduleFrame() {
    if (!this.enabled) return;
    const tick = async now => {
      if (!this.enabled) return;
      this.scheduleFrame();
      if (this.busy || now - (this.lastFrame || 0) < 40 || this.video.readyState < 2) return;
      this.busy = true; this.lastFrame = now;
      const generation = this.generation;
      try {
        const frame = await createImageBitmap(this.video);
        if (generation !== this.generation) { frame.close(); return; }
        this.worker.postMessage({ type: 'frame', frame, time: now }, [frame]);
      } catch (error) { if (generation === this.generation) this.fail(error); }
    };
    if (this.video.requestVideoFrameCallback) this.videoCallback = this.video.requestVideoFrameCallback(tick);
    else this.animationCallback = requestAnimationFrame(tick);
  }

  receive({ landmarks, worldLandmarks = [], handedness, time }) {
    const receivedTime = performance.now();
    if (receivedTime - time > 250) { this.brushes.forEach(brush => brush.clear()); this.palms = []; return; }
    const previousPalms = this.palms;
    this.palms = [];
    const seen = new Set();
    for (let i = 0; i < landmarks.length; i++) {
      const hand = landmarks[i];
      if (hand.length !== 21) continue;
      let slot = handedness[i]?.[0]?.categoryName === 'Left' ? 0 : 1;
      if (seen.has(slot)) slot = 1 - slot;
      seen.add(slot);
      const brush = this.brushes[slot];
      const width = distance(hand[5], hand[17]);
      const pinch = distance(hand[4], hand[8]) < width * (brush.pinching ? 0.55 : 0.4);
      const open = [8, 12, 16, 20].filter(tip => distance(hand[tip], hand[0]) > distance(hand[tip - 2], hand[0]) * 1.16).length >= 2;
      const palm = [0, 5, 9, 13, 17].reduce((p, j) => ({ x: p.x + hand[j].x / 5, y: p.y + hand[j].y / 5 }), { x: 0, y: 0 });
      const world = worldLandmarks[i];
      const up = webcamPalmUp(world, handedness[i]?.[0]?.categoryName);
      const previous = previousPalms.find(p => p.id === `webcam-${slot}`);
      this.palms.push({ id: `webcam-${slot}`, x: 1 - palm.x, y: palm.y, up,
        tracked: true, open, time, receivedTime, previous: previous && { x: previous.x, y: previous.y } });
      if (!open && !pinch) { brush.clear(); continue; }
      brush.sample(1 - palm.x, palm.y, time, receivedTime);
      brush.pinching = pinch;
    }
    this.brushes.forEach((brush, i) => { if (!seen.has(i)) brush.clear(); });
  }

  readPalms(now) { return this.palms.filter(palm => now - palm.receivedTime < 160); }

  getState() {
    return { enabled: this.enabled, starting: this.starting, frames: this.frames, error: this.error,
      cameraActive: !!this.stream?.getVideoTracks().some(track => track.readyState === 'live') };
  }
}
