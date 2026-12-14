import * as THREE from 'three';

const WIDTH = 1400, HEIGHT = 1100, WORLD_WIDTH = 1.05;
const WORLD_HEIGHT = WORLD_WIDTH * HEIGHT / WIDTH;

// A world-anchored floor strip. Selection comes from the XR session directly:
// Vision Pro's natural inputs can appear after both persistent hand sources.
export class XRFloorControls {
  constructor({ onPlayPause, onMotion, onScene, onDebug, onHands }) {
    this.onPlayPause = onPlayPause; this.onMotion = onMotion;
    this.onScene = onScene;
    this.onDebug = onDebug;
    this.onHands = onHands;
    this.open = false; this.hover = null; this.buttons = []; this.drawKey = '';
    this.state = { ready: false, playing: true, options: [], motionId: null, pending: null, error: null };
    this.canvas = document.createElement('canvas');
    this.canvas.width = WIDTH; this.canvas.height = HEIGHT;
    this.context = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    this.group = new THREE.Group();
    this.group.name = 'Floor playback and animation controls';
    this.group.position.set(0, .025, 1.3);
    this.group.rotation.x = -Math.PI / 2;
    this.group.visible = false;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_WIDTH, WORLD_HEIGHT),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthWrite: false,
        depthTest: false, side: THREE.DoubleSide, toneMapped: false }));
    this.mesh.position.y = WORLD_HEIGHT / 2;
    this.mesh.renderOrder = 9000;
    this.group.add(this.mesh);
    this.ray = new THREE.Raycaster(); this.ray.far = 8;
    this.matrix = new THREE.Matrix4();
    document.fonts?.ready.then(() => { this.drawKey = ''; });
  }

  clear() { this.open = false; this.hover = null; this.group.visible = false; this.drawKey = ''; }

  hit(frame, source, referenceSpace, dolly) {
    if (!this.group.visible || !referenceSpace || !source?.targetRaySpace) return null;
    const pose = frame.getPose(source.targetRaySpace, referenceSpace);
    if (!pose) return null;
    dolly.updateMatrixWorld(true); this.group.updateMatrixWorld(true);
    this.matrix.fromArray(pose.transform.matrix).premultiply(dolly.matrixWorld);
    this.ray.ray.origin.setFromMatrixPosition(this.matrix);
    this.ray.ray.direction.set(0, 0, -1).transformDirection(this.matrix);
    const intersection = this.ray.intersectObject(this.mesh, false)[0];
    if (!intersection) return null;
    const x = intersection.uv.x * WIDTH, y = (1 - intersection.uv.y) * HEIGHT;
    return this.buttons.find(button => x >= button.x && x <= button.x + button.width
      && y >= button.y && y <= button.y + button.height) || null;
  }

  select(event, referenceSpace, dolly) {
    if (!this.group.visible) return false;
    const button = this.hit(event.frame, event.inputSource, referenceSpace, dolly);
    if (!button) {
      const consumed = this.open;
      this.open = false; this.drawKey = '';
      return consumed;
    }
    if (button.id === 'play') this.onPlayPause();
    else if (button.id === 'scene') { this.open = false; this.onScene?.(); }
    else if (button.id === 'debug') { this.open = false; this.onDebug?.(); }
    else if (button.id === 'hands') { this.open = false; this.onHands?.(); }
    else if (button.id === 'selector') this.open = !this.open;
    else {
      this.open = false;
      if (button.motionId !== this.state.motionId || this.state.error) this.onMotion(button.motionId);
    }
    this.drawKey = '';
    return true;
  }

  update(frame, referenceSpace, dolly, state) {
    this.state = state;
    this.group.visible = !!frame && state.ready;
    if (!this.group.visible) { this.open = false; this.hover = null; return; }
    this.layout();
    this.hover = null;
    for (const source of frame.session.inputSources) {
      if (source.targetRayMode !== 'transient-pointer' && !source.gamepad) continue;
      const hit = this.hit(frame, source, referenceSpace, dolly);
      if (hit) { this.hover = hit.id; break; }
    }
    const key = JSON.stringify([state, this.open, this.hover]);
    if (key !== this.drawKey) { this.draw(); this.drawKey = key; }
  }

  layout() {
    const handScene = ['palm-feather', 'palm-portal', 'palm-combined'].includes(this.state.sceneId);
    const sceneLabel = this.state.sceneId === 'palm-combined' ? 'Palm / Combined · Next: Body / Field'
      : this.state.sceneId === 'palm-portal' ? 'Palm / Portal · Next: Combined'
      : this.state.sceneId === 'palm-feather' ? 'Palm / Feather · Next: Portal' : 'Body / Field · Next: Palm / Feather';
    this.buttons = [{ id: 'play', label: this.state.playing ? 'Pause' : 'Play', x: 12, y: 900, width: 188, height: 180 },
      { id: 'selector', label: 'Choose animation', x: 222, y: 900, width: 1166, height: 180 },
      { id: 'scene', label: sceneLabel, x: 12, y: 12, width: handScene ? 750 : 982, height: 100 },
      { id: 'hands', label: this.state.handStyle === 'mesh' ? 'Mesh hands' : 'Particle hands',
        x: handScene ? 784 : 1016, y: 12, width: handScene ? 350 : 372, height: 100 }];
    if (handScene) this.buttons.push({ id: 'debug',
      label: this.state.debugEnabled ? 'Debug on' : 'Debug off', x: 1156, y: 12, width: 232, height: 100 });
    if (this.open) this.state.options.forEach((option, index) => this.buttons.push({
      id: `motion:${option.id}`, motionId: option.id, label: option.label,
      x: 222, y: 140 + index * 142, width: 1166, height: 130,
    }));
  }

  draw() {
    const c = this.context, { playing, options, motionId, pending, error } = this.state;
    c.clearRect(0, 0, WIDTH, HEIGHT);
    const box = (button, selected = false) => {
      c.fillStyle = this.hover === button.id ? '#343636' : selected ? '#272a29' : '#151717';
      c.beginPath(); c.roundRect(button.x, button.y, button.width, button.height, 24); c.fill();
      c.strokeStyle = this.hover === button.id ? '#eeeeea' : '#454946'; c.lineWidth = 2; c.stroke();
    };
    const text = (value, x, y, size, color = '#eeeee9', mono = false) => {
      c.font = `${mono ? 400 : 500} ${size}px ${mono ? '"IBM Plex Mono"' : '"DM Sans"'}, sans-serif`;
      c.fillStyle = color; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(value, x, y);
    };
    const play = this.buttons[0], selector = this.buttons[1];
    box(play); box(selector);
    box(this.buttons[2]); text(this.buttons[2].label, 46, 62, 36);
    const hands = this.buttons.find(button => button.id === 'hands');
    box(hands); text(hands.label, hands.x + 22, 62, 32);
    const debug = this.buttons.find(button => button.id === 'debug');
    if (debug) { box(debug, this.state.debugEnabled); text(debug.label, debug.x + 18, 62, 30); }
    c.fillStyle = '#eeeee9';
    if (playing) { c.fillRect(78, 942, 17, 49); c.fillRect(111, 942, 17, 49); }
    else { c.beginPath(); c.moveTo(82, 938); c.lineTo(133, 967); c.lineTo(82, 996); c.closePath(); c.fill(); }
    c.textAlign = 'center'; c.font = '500 32px "DM Sans", sans-serif'; c.fillText(play.label, 106, 1031);
    text('ANIMATION', 258, 944, 28, '#9da39e', true);
    const selected = options.find(option => option.id === (pending || motionId));
    text(selected?.label || 'Loading animations…', 258, 996, 46);
    if (pending || error) text(pending ? 'Loading…' : 'Could not load. Choose again to retry.', 258, 1050, 25, '#c4c7c0');
    c.strokeStyle = '#eeeee9'; c.lineWidth = 4;
    c.beginPath(); c.moveTo(1308, this.open ? 1007 : 982); c.lineTo(1324, this.open ? 991 : 998);
    c.lineTo(1340, this.open ? 1007 : 982); c.stroke();
    if (this.open) {
      for (const button of this.buttons.filter(button => button.motionId)) {
        box(button, button.motionId === motionId);
        text(button.label, button.x + 34, button.y + 65, 44);
        if (button.motionId === motionId) {
          c.strokeStyle = '#eeeee9'; c.lineWidth = 4; c.beginPath();
          c.moveTo(1301, button.y + 65); c.lineTo(1313, button.y + 77); c.lineTo(1338, button.y + 48); c.stroke();
        }
      }
    }
    this.texture.needsUpdate = true;
  }

  getState() {
    this.group.updateMatrixWorld(true);
    return { visible: this.group.visible, menuOpen: this.open, playing: this.state.playing,
      motionId: this.state.motionId, pending: this.state.pending, error: this.state.error,
      buttons: this.buttons.map(button => ({ id: button.id, label: button.label,
        position: this.mesh.localToWorld(new THREE.Vector3(
          ((button.x + button.width / 2) / WIDTH - .5) * WORLD_WIDTH,
          (.5 - (button.y + button.height / 2) / HEIGHT) * WORLD_HEIGHT, 0,
        )).toArray() })),
    };
  }
}
