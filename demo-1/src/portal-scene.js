import * as THREE from 'three';
import { resistRise, riseResistanceBand } from './rise-resistance.js';
import { CAMERA_RANGE_DEFAULTS, cameraRangeCorrection, cancelRadialTravel } from './camera-range.js';

export const PORTAL_SCENE_ID = 'palm-portal';
export const PORTAL_DEFAULTS = Object.freeze({
  captureRadius: .5, catchTolerance: .32, palmDown: .5, splash: 1.2, spread: .65,
  gravity: 2.7, fallSpeed: .72, riseHeight: 4.8,
  ...CAMERA_RANGE_DEFAULTS,
});

// Test the whole dancer envelope, not just the floor point. A portal chosen
// on screen must leave room for the dancer to finish rising there.
export function portalFitsView(point, camera, height = 1.9, radius = .42) {
  camera.updateMatrixWorld(true);
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  for (const y of [.02, height]) for (const side of [-1, 1]) {
    const p = point.clone().addScaledVector(right, side * radius); p.y = y;
    p.project(camera);
    if (![p.x, p.y, p.z].every(Number.isFinite) || (p.x < -.88 || p.x > (camera.userData.portalRightLimit ?? .88))
      || Math.abs(p.y) > .91 || p.z < -1 || p.z > 1) return false;
  }
  return true;
}

export function choosePortalExit(origin, camera, height = 1.9, random = Math.random) {
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
  const forward = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
  const candidates = [];
  for (const side of [-1, 1]) for (const distance of [.95, 1.2, 1.5, 1.8])
    for (const depth of [0, -.35, .35, .7]) {
      const point = origin.clone().addScaledVector(right, side * distance).addScaledVector(forward, depth).setY(0);
      if (portalFitsView(point, camera, height)) candidates.push(point);
    }
  return candidates.length ? candidates[Math.min(candidates.length - 1, Math.floor(random() * candidates.length))] : null;
}

export function portalContact(palm, origin, ceiling, parameters) {
  const projected = !!palm.position?.toArray().every(Number.isFinite);
  const upKnown = Number.isFinite(palm.up), palmDown = upKnown && palm.up <= -parameters.palmDown;
  const lateral = projected ? Math.hypot(palm.position.x - origin.x, palm.position.z - origin.z) : null;
  const heightGap = projected ? palm.position.y - ceiling : null;
  const eligible = palm.tracked !== false && !!palm.open && palmDown && projected;
  const inWidth = projected && lateral <= parameters.captureRadius;
  const inHeight = projected && Math.abs(heightGap) <= parameters.catchTolerance;
  const reason = palm.tracked === false ? 'Hand tracking lost'
    : !upKnown ? 'Palm orientation unavailable' : !palm.open ? 'Open your hand'
    : !palmDown ? 'Turn your palm face down' : !projected ? 'Aim your palm at the dancer'
    : !inWidth ? 'Move your palm over the dancer' : !inHeight ? 'Align your palm with the top of the dancer'
    : 'Press down to squash';
  return { projected, upKnown, palmDown, eligible, inWidth, inHeight, lateral, heightGap,
    contact: eligible && inWidth && inHeight, reason };
}

export class PortalScene {
  constructor(parameters = {}) { this.parameters = { ...PORTAL_DEFAULTS, ...parameters }; this.reset(); }
  reset() {
    this.origin = null; this.destination = null; this.height = 1.9; this.progress = 0;
    this.speed = 0; this.mode = 'ready'; this.support = null; this.transfers = 0;
    this.settling = 0; this.previewTime = null; this.lastPalm = null; this.lostFor = 0;
    this.locked = false; this.offset = new THREE.Vector3(); this.lastRoot = null;
    this.baseHeight = 0; this.flightHeight = 0; this.flightVelocity = 0;
    this.exitLift = 0; this.exitVelocity = 0; this.launchSpeed = 0;
    this.rangeActive = false; this.landingRange = { distance: null, target: null };
    this.debug = { input: {}, hands: [], target: [0, 1.9, 0], blocked: null };
  }
  preview() { this.previewTime = 0; }
  worldOffset(root) {
    return this.locked ? new THREE.Vector3(this.origin.x - root.x, this.baseHeight, this.origin.z - root.z)
      : this.offset.clone().setY(this.flightHeight);
  }
  integrateFlight(dt, exit = false) {
    const heightKey = exit ? 'exitLift' : 'flightHeight', velocityKey = exit ? 'exitVelocity' : 'flightVelocity';
    let remaining = dt;
    while (remaining > 1e-7) {
      const step = Math.min(remaining, 1 / 120);
      this[velocityKey] = Math.max(-this.parameters.fallSpeed, this[velocityKey] - this.parameters.gravity * step);
      this[velocityKey] = resistRise(this[heightKey], this[velocityKey], this.parameters.riseHeight,
        riseResistanceBand(this.parameters.riseHeight), step);
      if (this[velocityKey] < 0) this[velocityKey] = Math.max(this[velocityKey],
        -Math.max(.025, this.parameters.fallSpeed * Math.sqrt(Math.max(0, this[heightKey]) / .65)));
      this[heightKey] = Math.max(0, this[heightKey] + this[velocityKey] * step);
      if (!this[heightKey]) this[velocityKey] = 0;
      remaining -= step;
    }
  }
  update({ dt, root, palms = [], input = {}, camera, height, looped = false, externalFlight = false }) {
    dt = THREE.MathUtils.clamp(Number.isFinite(dt) ? dt : 0, 0, .05);
    const rootDelta = this.lastRoot ? root.clone().sub(this.lastRoot).setY(0) : new THREE.Vector3();
    if (!this.locked) {
      if (looped && this.lastRoot && (this.flightHeight > 0 || (this.rangeActive && this.parameters.cameraDistance > 0))) {
        this.offset.x += this.lastRoot.x - root.x; this.offset.z += this.lastRoot.z - root.z;
      }
      this.origin = root.clone().add(this.offset).setY(0);
      this.height = Math.max(1.7, height || 1.9);
      if (!externalFlight && (this.flightHeight > 0 || this.flightVelocity > 0)) this.integrateFlight(dt);
      if (this.flightHeight > 0 && this.flightVelocity <= 0) this.rangeActive = true;
      if (this.rangeActive && camera && this.parameters.cameraDistance > 0) {
        if (!looped) this.offset.add(cancelRadialTravel(root.clone().add(this.offset), rootDelta, camera));
        const range = cameraRangeCorrection(root.clone().add(this.offset), camera, this.parameters, dt);
        this.offset.add(range.correction);
        this.landingRange = { distance: range.distance, target: range.target };
        this.origin.copy(root).add(this.offset).setY(0);
      }
      this.mode = this.flightHeight > 0 ? 'flight' : 'ready';
    }
    this.lastRoot = root.clone(); this.speed = 0;
    const oldProgress = this.progress;
    let blocked = input.blocked || null;
    if (this.mode === 'settling') {
      this.integrateFlight(dt, true); this.settling += dt;
      if (this.settling > .65) {
        this.offset.copy(this.destination).sub(root).setY(0);
        this.flightHeight = this.exitLift; this.flightVelocity = this.exitVelocity;
        if (this.flightVelocity <= 0) this.rangeActive = true;
        this.origin.copy(this.destination); this.destination = null; this.progress = 0;
        this.locked = false; this.baseHeight = 0;
        this.mode = this.flightHeight > 0 ? 'flight' : 'ready';
        this.support = null; this.lastPalm = null; this.transfers++;
      }
    } else {
      const ceiling = this.locked ? this.height * (1 - this.progress) : this.height + this.flightHeight;
      const checks = palms.map(palm => ({ palm, check: portalContact(palm, this.origin, ceiling, this.parameters) }));
      let held = checks.find(({ palm, check }) => palm.id === this.support && check.eligible && check.inWidth);
      if (!held && !blocked) {
        held = checks.find(({ check }) => check.contact);
        if (held) { this.support = held.palm.id; this.lastPalm = null; }
      }
      const begin = () => {
        if (this.locked) return true;
        const destination = choosePortalExit(this.origin, camera, this.height);
        if (!destination) { blocked = 'Widen the view to leave room for the portal exit'; return false; }
        this.destination = destination; this.locked = true;
        this.rangeActive = false;
        this.baseHeight = this.flightHeight; this.height += this.baseHeight;
        this.exitLift = this.exitVelocity = this.launchSpeed = 0;
        return true;
      };
      if (this.previewTime !== null && !blocked) {
        if (begin()) {
          this.previewTime += dt;
          this.progress = Math.max(this.progress, THREE.MathUtils.clamp((this.previewTime - .3) / 1.2, 0, 1));
          this.speed = (this.progress - oldProgress) * this.height / Math.max(dt, .001);
          this.exitVelocity = this.speed; this.mode = 'pressing';
        } else this.previewTime = null;
      } else if (held && !blocked) {
        this.lostFor = 0;
        if ((held.palm.position.y < ceiling - .002 || this.locked) && begin()) {
          this.mode = 'pressing';
          this.progress = Math.max(this.progress, THREE.MathUtils.clamp(1 - held.palm.position.y / this.height, 0, 1));
        }
        // Preserve measured speed between mouse/webcam samples, while using
        // same-view reprojection so camera motion cannot create an impulse.
        const previous = held.palm.previousPosition;
        if (this.locked && previous && this.lastPalm && held.palm.time > this.lastPalm.time && held.palm.time - this.lastPalm.time < 150)
          this.speed = THREE.MathUtils.clamp((previous.y - held.palm.position.y) / ((held.palm.time - this.lastPalm.time) / 1000), 0, 6);
        else if (this.locked && held.palm.time === this.lastPalm?.time) this.speed = this.lastPalm.speed;
        this.exitVelocity = this.speed;
        this.lastPalm = { time: held.palm.time, speed: this.speed };
      } else {
        this.lostFor += dt; this.lastPalm = null; this.exitVelocity = 0;
        if (this.lostFor > .2) {
          this.support = null;
          this.mode = this.locked ? 'paused' : this.flightHeight > 0 ? 'flight' : 'ready';
        }
      }
      if (this.progress >= .985) {
        this.progress = 1; this.mode = 'settling'; this.settling = 0; this.previewTime = null;
        this.launchSpeed = this.speed; this.exitVelocity = this.launchSpeed;
      }
    }
    const ceiling = this.locked ? this.height * (1 - this.progress) : this.height + this.flightHeight;
    this.debug = { input, blocked, target: [this.origin.x, ceiling, this.origin.z], hands: palms.map(palm => {
      const check = portalContact(palm, this.origin, ceiling, this.parameters);
      const held = palm.id === this.support && check.eligible && check.inWidth && !blocked;
      return { id: palm.id, tracked: palm.tracked !== false, open: !!palm.open, up: palm.up, ...check, held,
        reason: blocked || (held ? this.locked ? 'Squashing · linked portal rising' : 'Head contact · lower palm to squash' : check.reason),
        position: palm.position?.toArray(), point: palm.point?.toArray(), normal: palm.normal?.toArray() };
    }) };
    return this;
  }
  getState() {
    return { mode: this.mode, height: this.locked ? this.height * (1 - this.progress) : this.height + this.flightHeight,
      bodyHeight: this.height, progress: this.progress, velocity: this.locked ? -this.speed : this.flightVelocity,
      anchored: this.locked, offset: this.offset.clone().setY(this.flightHeight).toArray(),
      flightHeight: this.flightHeight, launchSpeed: this.launchSpeed, exitLift: this.exitLift, exitVelocity: this.exitVelocity,
      support: this.support, transfers: this.transfers, origin: this.origin?.toArray(), destination: this.destination?.toArray(),
      landingRange: { active: this.rangeActive, ...this.landingRange },
      parameters: { ...this.parameters }, debug: this.debug };
  }
}
