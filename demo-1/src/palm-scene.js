import * as THREE from 'three';
import { ARM_DEFAULTS } from './arm-secondary-motion.js';
import { BODY_DEFAULTS } from './body-secondary-motion.js';
import { CAMERA_RANGE_DEFAULTS, cameraRangeCorrection, cancelRadialTravel } from './camera-range.js';
import { resistRise, riseResistanceBand } from './rise-resistance.js';

export const PALM_SCENE_ID = 'palm-feather';
export const BASIC_2_ID = 'gJB_sBM_cAll_d08_mJB1_ch01';
export const PALM_DEFAULTS = Object.freeze({
  captureRadius: .32, catchTolerance: .24, palmUp: .55, holdTiltTolerance: .35, followTime: .055,
  tossThreshold: 1.8, tossLiftDistance: .12, tossBrake: 6, tossGain: 1.15, maxLaunch: 4,
  dropSpeed: .65, dropAcceleration: 1.8, gravity: 2.7,
  fallSpeed: .72, landingSoftness: .65, releaseGrace: .45,
  airDrag: 0, windBend: 2,
  ...CAMERA_RANGE_DEFAULTS,
  ...ARM_DEFAULTS,
  ...BODY_DEFAULTS,
});

// Cross-palm and wrist-to-knuckle vectors describe the palm independently of
// finger articulation. Right and left hands have opposite winding.
export function palmNormal(wrist, middle, index, pinky, handedness) {
  if (![wrist, middle, index, pinky].every(Boolean) || !['left', 'right'].includes(handedness)) return null;
  // Device testing identified the previous winding as the back of the hand.
  // Both native tracking and webcam orientation use this corrected palm side.
  const normal = index.clone().sub(pinky).cross(middle.clone().sub(wrist));
  if (normal.lengthSq() < 1e-10) return null;
  return normal.normalize().multiplyScalar(handedness === 'left' ? -1 : 1);
}

export function webcamPalmUp(world, category) {
  if (world?.length !== 21) return null;
  // The worker receives unmirrored frames. MediaPipe assumes mirrored input:
  // https://github.com/google-ai-edge/mediapipe/blob/master/docs/solutions/hands.md#multi_handedness
  const handedness = category === 'Left' ? 'right' : category === 'Right' ? 'left' : null;
  const point = j => new THREE.Vector3(world[j].x, world[j].y, world[j].z);
  const normal = palmNormal(point(0), point(9), point(5), point(17), handedness);
  // Camera Y runs down; mirrored display X does not change vertical upness.
  return normal ? -normal.y : null;
}

// Intersect the eye-to-palm ray with a vertical plane through the dancer.
// Keeping that plane vertical avoids turning a head tilt into a height change.
export function projectPalm(palm, eye, forward, stage) {
  const normal = forward.clone().setY(0).normalize();
  const ray = palm.clone().sub(eye);
  const denominator = ray.dot(normal), depth = stage.clone().sub(eye).dot(normal);
  if (denominator < .05 || depth < .1) return null;
  const ratio = depth / denominator;
  if (ratio > 25) return null;
  return ray.multiplyScalar(ratio).add(eye);
}

// Aim/carry still use the stage plane. Native hand depth motion supplies the
// missing forward/backward component of a throw at the same virtual scale.
export function projectPalmMotion(palm, previousPalm, eye, forward, stage) {
  const position = projectPalm(palm, eye, forward, stage);
  const previous = projectPalm(previousPalm, eye, forward, stage);
  if (!position || !previous) return null;
  const normal = forward.clone().setY(0).normalize();
  const scale = stage.clone().sub(eye).dot(normal) / palm.clone().sub(eye).dot(normal);
  return position.sub(previous).addScaledVector(normal, palm.clone().sub(previousPalm).dot(normal) * scale);
}

// One gate supplies both the actual catch decision and the debug readout.
export function palmContact(palm, target, height, parameters) {
  const projected = !!palm.position?.toArray().every(Number.isFinite);
  const upKnown = Number.isFinite(palm.up);
  const palmUp = upKnown && palm.up >= parameters.palmUp;
  const lateral = projected ? Math.hypot(palm.position.x - target.x, palm.position.z - target.z) : null;
  const heightGap = projected ? palm.position.y - height : null;
  const eligible = palm.tracked !== false && !!palm.open && palmUp && projected;
  const retainEligible = palm.tracked !== false && !!palm.open && projected && upKnown
    && palm.up >= parameters.palmUp - parameters.holdTiltTolerance;
  const inWidth = projected && lateral <= parameters.captureRadius;
  const inHeight = projected && Math.abs(heightGap) <= parameters.catchTolerance;
  const aboveFloor = projected && palm.position.y >= -.03;
  let reason = palm.tracked === false ? `Missing joints: ${palm.missingJoints?.join(', ') || 'hand pose'}`
    : !upKnown ? 'Palm orientation unavailable'
    : !palm.open ? 'Hand is not open'
    : !palmUp ? 'Palm is not facing up'
    : !projected ? 'Palm ray does not reach the dancer plane'
    : !aboveFloor ? 'Palm is below the floor'
    : !inWidth ? 'Move palm sideways under the dancer'
    : !inHeight ? heightGap > 0 ? 'Palm is above the catch height' : 'Raise palm to the catch height'
    : 'Ready to catch';
  return { projected, upKnown, palmUp, eligible, retainEligible, lateral, heightGap, inWidth, inHeight, aboveFloor,
    contact: eligible && inWidth && inHeight && aboveFloor, reason };
}

// Scene translation is separate from the clip. Supported X/Z cancel only root
// travel; recorded rotations, articulation, and vertical jumps remain intact.
export class PalmScene {
  constructor(parameters = {}) { this.parameters = { ...PALM_DEFAULTS, ...parameters }; this.reset(); }
  reset() {
    this.mode = 'floor'; this.offset = new THREE.Vector3(); this.height = 0;
    this.velocity = 0; this.support = null; this.anchor = new THREE.Vector3();
    this.horizontalVelocity = new THREE.Vector3(); this.liftMomentum = new THREE.Vector3();
    this.supportOffset = new THREE.Vector3();
    this.histories = new Map(); this.clock = 0; this.releaseUntil = 0;
    this.supportAge = 0; this.lostFor = 0; this.lastRoot = null;
    this.liftPeak = 0; this.liftTravel = 0; this.liftPeakTime = 0; this.releaseReason = null;
    this.palmCount = 0; this.tosses = 0;
    this.rangeActive = false; this.landingRange = { distance: null, target: null };
    this.debug = { input: {}, hands: [], target: [0, 0, 0], blocked: null };
  }

  update({ dt, root, palms = [], looped = false, input = {}, camera, flightParameters }) {
    const p = this.parameters;
    dt = Math.max(0, Math.min(Number.isFinite(dt) ? dt : 0, .05));
    this.clock += dt;
    // Avoid a clip-loop teleport after releasing the in-place dancer.
    if (looped && this.lastRoot && (this.mode === 'flight' || (this.rangeActive && p.cameraDistance > 0))) {
      this.offset.x += this.lastRoot.x - root.x;
      this.offset.z += this.lastRoot.z - root.z;
    }
    const rootDelta = this.lastRoot ? root.clone().sub(this.lastRoot).setY(0) : new THREE.Vector3();
    this.lastRoot = root.clone();
    const target = root.clone().add(this.offset).setY(this.height);
    const valid = [];
    const seen = new Set();
    for (const palm of palms) {
      const check = palmContact(palm, target, this.height, p);
      const retaining = this.mode === 'supported' && palm.id === this.support && check.retainEligible;
      if (!(check.eligible || retaining) || (input.blocked && !(input.blockCatchOnly && retaining))) continue;
      seen.add(palm.id);
      const previous = this.histories.get(palm.id);
      const continuous = previous && palm.time > previous.time && palm.time - previous.time < 150;
      let velocity = previous?.velocity || 0, rawVelocity = previous?.rawVelocity || 0, acceleration = 0, motionY = 0;
      const motionVelocity = previous?.motionVelocity?.clone() || new THREE.Vector3();
      if (continuous) {
        // Use physical palm motion projected with the CURRENT eye, so moving
        // the camera cannot manufacture an upward launch.
        const oldPosition = palm.previousPosition || previous.position;
        const seconds = (palm.time - previous.time) / 1000;
        motionY = palm.position.y - oldPosition.y;
        const rawMotion = (palm.motionDelta?.clone() || palm.position.clone().sub(oldPosition)).divideScalar(seconds)
          .clamp(new THREE.Vector3(-8, -8, -8), new THREE.Vector3(8, 8, 8));
        rawVelocity = rawMotion.y;
        motionVelocity.lerp(rawMotion, 1 - Math.exp(-(palm.time - previous.time) / 45));
        velocity = motionVelocity.y;
        acceleration = (velocity - previous.velocity) / seconds;
      } else if (!previous || palm.time < previous.time || palm.time - previous.time >= 150) {
        velocity = rawVelocity = 0; motionVelocity.set(0, 0, 0);
      }
      this.histories.set(palm.id, { time: palm.time, position: palm.position.clone(), velocity, rawVelocity, motionVelocity });
      valid.push({ ...palm, velocity, rawVelocity, acceleration, motionY, motionVelocity, continuous: !!continuous, fresh: !!continuous,
        reacquired: !previous || palm.time < previous.time || palm.time - previous.time >= 150 });
    }
    for (const id of this.histories.keys()) if (!seen.has(id)) this.histories.delete(id);
    this.palmCount = valid.length;
    let attached = valid.find(palm => palm.id === this.support);
    if (this.mode === 'supported') {
      this.supportAge += dt;
      if (attached) {
        this.lostFor = 0;
        if (attached.reacquired) {
          // Reconnect where the dancer waited, without snapping to the new pose
          // or converting a tracking correction into a throw.
          this.supportOffset.copy(this.anchor).sub(attached.position);
          this.velocity = 0; this.liftPeak = this.liftTravel = 0;
          this.horizontalVelocity.set(0, 0, 0); this.liftMomentum.set(0, 0, 0);
        }
        const carriedPosition = attached.position.clone().add(this.supportOffset);
        if (attached.fresh) {
          if (attached.velocity < p.tossThreshold * .35 && attached.acceleration > -p.tossBrake) this.liftTravel = 0;
          else this.liftTravel += Math.max(0, attached.motionY);
        }
        // Retain recent upward momentum through the braking sample. Speed alone
        // never releases support; a sustained fast lift still rides the palm.
        if (this.clock - this.liftPeakTime > .25) {
          this.liftPeak = Math.max(0, attached.velocity); this.liftMomentum.copy(attached.motionVelocity);
        }
        if (attached.velocity >= this.liftPeak) {
          this.liftPeak = Math.max(0, attached.velocity); this.liftPeakTime = this.clock;
          this.liftMomentum.copy(attached.motionVelocity);
        }
        const tossing = this.supportAge > .12 && attached.fresh && this.liftPeak >= p.tossThreshold
          && this.liftTravel >= p.tossLiftDistance
          && attached.acceleration <= -p.tossBrake && attached.rawVelocity < this.liftPeak * .75;
        // A palm can push upward, but cannot pull the dancer downward. Preserve
        // pre-release body momentum rather than inheriting the downward yank.
        const dropping = attached.fresh && attached.rawVelocity < -p.dropSpeed
          && (attached.acceleration < -Math.max(p.gravity, p.dropAcceleration)
            || attached.velocity < -p.fallSpeed - .05);
        if (tossing || dropping) {
          this.mode = 'flight';
          this.velocity = tossing ? Math.min(p.maxLaunch, this.liftPeak * p.tossGain)
            : THREE.MathUtils.clamp(this.velocity, -p.fallSpeed, p.maxLaunch);
          this.releaseReason = tossing ? 'Lift braked · toss' : 'Palm dropped away';
          this.releaseUntil = this.clock + .35; this.support = null;
          if (tossing) {
            // Keep the lift's full direction through its braking sample. The
            // launch cap applies to total speed, not to each axis separately.
            // Halve horizontal carry after capping, preserving upward strength.
            const launch = this.liftMomentum.clone().multiplyScalar(p.tossGain).clampLength(0, p.maxLaunch);
            this.velocity = launch.y;
            this.horizontalVelocity.copy(launch).setY(0).multiplyScalar(.5);
            if (this.horizontalVelocity.length() < .025) this.horizontalVelocity.set(0, 0, 0);
            // Release at the current palm height, never behind the upward lift.
            this.anchor.y = Math.max(this.height, carriedPosition.y); this.height = this.anchor.y;
            this.tosses++;
          }
          this.liftPeak = this.liftTravel = 0;
        } else {
          const blend = 1 - Math.exp(-dt / Math.max(.001, p.followTime));
          this.anchor.lerp(carriedPosition, blend);
          // Vertical contact has no follow lag, including during a fast lift.
          this.anchor.y = Math.max(0, carriedPosition.y); this.height = this.anchor.y;
          this.velocity = attached.velocity;
          this.horizontalVelocity.copy(attached.motionVelocity).setY(0).clampLength(0, p.maxLaunch);
        }
      } else {
        this.liftPeak = this.liftTravel = 0;
        this.lostFor += dt;
        if (this.lostFor > p.releaseGrace) {
          this.mode = 'flight'; this.velocity = 0; this.support = null;
          this.horizontalVelocity.set(0, 0, 0);
          this.releaseReason = 'Palm tracking lost';
        }
      }
      this.offset.x = this.anchor.x - root.x;
      this.offset.z = this.anchor.z - root.z;
    }
    const previousHeight = this.height;
    if (this.mode === 'flight') {
      const gravity = flightParameters?.gravity ?? p.gravity;
      const fallSpeed = flightParameters?.fallSpeed ?? p.fallSpeed;
      // Small substeps make apex, terminal drift, and soft landing independent
      // of render frequency. Near the floor, ease into a zero-speed arrival.
      let remaining = dt;
      while (remaining > 1e-7) {
        const step = Math.min(remaining, 1 / 120);
        // Flexibility affects the shape, independently of launch momentum.
        const drag = this.velocity < 0 ? p.airDrag : 0;
        const decay = Math.exp(-drag * step);
        this.velocity = Math.max(-fallSpeed, drag > 0
          ? this.velocity * decay - gravity / drag * (1 - decay)
          : this.velocity - gravity * step);
        if (flightParameters?.riseHeight > 0) this.velocity = resistRise(this.height, this.velocity,
          flightParameters.riseHeight, riseResistanceBand(flightParameters.riseHeight), step);
        if (this.velocity < 0) this.velocity = Math.max(this.velocity,
          -Math.max(.025, fallSpeed * Math.sqrt(Math.max(0, this.height) / p.landingSoftness)));
        this.height = Math.max(0, this.height + this.velocity * step);
        this.offset.addScaledVector(this.horizontalVelocity, step);
        remaining -= step;
      }
      if (this.height === 0) { this.mode = 'floor'; this.velocity = 0; this.horizontalVelocity.set(0, 0, 0); }
    }
    if (this.mode === 'flight' && this.velocity <= 0) this.rangeActive = true;
    if (this.rangeActive && this.mode !== 'supported' && camera && p.cameraDistance > 0) {
      if (!looped) this.offset.add(cancelRadialTravel(root.clone().add(this.offset), rootDelta, camera));
      const range = cameraRangeCorrection(root.clone().add(this.offset), camera, p, dt);
      this.offset.add(range.correction);
      this.landingRange = { distance: range.distance, target: range.target };
      // The landing guide gently brakes radial travel after the apex. Keep
      // tangential momentum so an angled toss can still travel around the ring.
      if (this.mode === 'flight') {
        const radial = root.clone().add(this.offset).sub(camera.getWorldPosition(new THREE.Vector3())).setY(0).normalize();
        this.horizontalVelocity.addScaledVector(radial, -this.horizontalVelocity.dot(radial) * -Math.expm1(-dt / .5));
      }
    }
    target.copy(root).add(this.offset).setY(this.height);
    if (this.mode !== 'supported' && !input.blocked && this.clock >= this.releaseUntil && this.velocity <= 0) {
      const candidates = valid.filter(palm => {
        const y = palm.position.y;
        return palmContact(palm, target, this.height, p).contact
          && palm.rawVelocity >= Math.min(0, this.velocity) - .1
          && (this.mode === 'floor' || y <= previousHeight + .04);
      }).sort((a, b) => a.position.distanceToSquared(target) - b.position.distanceToSquared(target));
      attached = candidates[0];
      if (attached) {
        this.mode = 'supported'; this.support = attached.id; this.supportAge = 0; this.lostFor = 0;
        this.rangeActive = false;
        this.liftPeak = this.liftTravel = 0; this.releaseReason = null;
        // Keep the full contact offset instead of converging to palm center.
        this.anchor.copy(target).setY(this.height); this.velocity = 0;
        this.horizontalVelocity.set(0, 0, 0); this.liftMomentum.set(0, 0, 0);
        this.supportOffset.copy(this.anchor).sub(attached.position);
      }
    }
    this.offset.y = this.height;
    const debugTarget = root.clone().add(this.offset).setY(this.height);
    this.debug = { input: { ...input }, target: debugTarget.toArray(),
      blocked: input.blocked || null, releaseCooldown: Math.max(0, this.releaseUntil - this.clock),
      lostFor: this.lostFor, supportAge: this.supportAge, liftPeak: this.liftPeak,
      tossArmed: this.liftPeak >= p.tossThreshold && this.liftTravel >= p.tossLiftDistance,
      liftTravel: this.liftTravel, releaseReason: this.releaseReason,
      hands: palms.map(palm => {
        const check = palmContact(palm, debugTarget, this.height, p);
        const held = this.mode === 'supported' && palm.id === this.support && check.retainEligible
          && (!input.blocked || input.blockCatchOnly);
        const sample = valid.find(hand => hand.id === palm.id);
        let reason = held ? 'Supporting dancer' : input.blocked || check.reason;
        if (held && !check.eligible) reason = 'Supporting dancer · tilt tolerance';
        if (this.mode === 'supported' && palm.id === this.support && !held && this.lostFor > 0)
          reason = 'Brief tracking/orientation gap · keeping support';
        if (!held && !input.blocked && check.contact) {
          if (this.mode === 'supported' && this.support !== palm.id) reason = 'Other hand is supporting dancer';
          else if (this.clock < this.releaseUntil) reason = 'Release cooldown';
          else if (this.velocity > 0) reason = 'Dancer is still rising';
          else if (sample?.rawVelocity < Math.min(0, this.velocity) - .1) reason = 'Palm is dropping faster than dancer';
          else if (this.mode === 'flight' && palm.position.y > previousHeight + .04) reason = 'Palm is above the descending dancer';
        }
        return { id: palm.id, tracked: palm.tracked !== false, open: !!palm.open,
          up: Number.isFinite(palm.up) ? palm.up : null, ...check, held, reason,
          velocity: sample?.velocity ?? 0, fresh: !!sample?.fresh,
          acceleration: sample?.acceleration ?? 0,
          point: palm.point?.toArray() || null, normal: palm.normal?.toArray() || null,
          position: check.projected ? palm.position.toArray() : null,
          missingJoints: palm.missingJoints || [] };
      }),
    };
    return this.offset;
  }

  getState() {
    return { mode: this.mode, height: this.height, velocity: this.velocity, support: this.support,
      horizontalVelocity: this.horizontalVelocity.toArray(),
      offset: this.offset.toArray(), supportOffset: this.supportOffset.toArray(), palms: this.palmCount,
      tosses: this.tosses, landingRange: { active: this.rangeActive, ...this.landingRange }, parameters: { ...this.parameters }, debug: this.debug };
  }
}
