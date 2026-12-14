import * as THREE from 'three';

export const ARM_DEFAULTS = Object.freeze({ armInertia: 2, armSpring: .9, armDamping: 1.4, armLimit: 42 });

// A world-space angular spring around each animated shoulder. Shoulder motion
// applies the opposite inertial/airflow load along the animated arm's
// lever. Keeping the rotation vector in world space avoids left/right sign
// errors and axis flips as the mocap turns or raises an arm through vertical.
export class ArmSecondaryMotion {
  constructor(dance, parameters) {
    this.dance = dance; this.parameters = parameters;
    this.arms = ['Left', 'Right'].flatMap(side => {
      const bone = dance.bones[`${side}Arm`], elbow = dance.bones[`${side}ForeArm`];
      return bone && elbow ? [{ side, bone, elbow, offset: new THREE.Vector3(), velocity: new THREE.Vector3() }] : [];
    });
    this.reset();
  }

  resetInput() {
    for (const arm of this.arms) {
      arm.samples = 0; arm.height = null; arm.linearVelocity = 0; arm.acceleration = 0;
      arm.position = new THREE.Vector3(); arm.motionVelocity = new THREE.Vector3(); arm.motionAcceleration = new THREE.Vector3();
    }
  }

  reset() {
    this.resetInput();
    for (const arm of this.arms) { arm.offset.set(0, 0, 0); arm.velocity.set(0, 0, 0); }
  }

  // Seed a deliberately positioned preview pose at rest, before its launch.
  rebase() {
    this.reset();
    for (const arm of this.arms) {
      arm.bone.getWorldPosition(arm.position); arm.height = arm.position.y; arm.samples = 2;
    }
  }

  update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (dt > .5) { this.reset(); return; }
    const p = this.parameters;
    const inertia = THREE.MathUtils.clamp(p.armInertia ?? ARM_DEFAULTS.armInertia, 0, 3);
    const omega = 2 * Math.PI * THREE.MathUtils.clamp(p.armSpring ?? ARM_DEFAULTS.armSpring, .5, 4);
    const damping = 2 * omega * THREE.MathUtils.clamp(p.armDamping ?? ARM_DEFAULTS.armDamping, .1, 1.5);
    const limit = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(p.armLimit ?? ARM_DEFAULTS.armLimit, 0, 60));
    for (const arm of this.arms) {
      const shoulder = arm.bone.getWorldPosition(new THREE.Vector3());
      const direction = arm.elbow.getWorldPosition(new THREE.Vector3()).sub(shoulder).normalize();
      if (arm.samples === 0) {
        arm.position.copy(shoulder); arm.height = shoulder.y; arm.samples = 1;
      } else {
        const measuredVelocity = shoulder.clone().sub(arm.position).divideScalar(dt).clampLength(0, 8);
        if (arm.samples === 1) {
          // A recovered track seeds velocity without inventing an impulse.
          arm.motionVelocity.copy(measuredVelocity); arm.samples = 2;
        } else {
          const velocity = arm.motionVelocity.clone().lerp(measuredVelocity, 1 - Math.exp(-dt / .065));
          const acceleration = velocity.clone().sub(arm.motionVelocity).divideScalar(dt).clampLength(0, 24);
          arm.motionAcceleration.lerp(acceleration, 1 - Math.exp(-dt / .045));
          arm.motionVelocity.copy(velocity);
        }
        arm.position.copy(shoulder); arm.height = shoulder.y;
        arm.linearVelocity = arm.motionVelocity.y; arm.acceleration = arm.motionAcceleration.y;
      }
      if (!inertia || !limit) {
        arm.offset.set(0, 0, 0); arm.velocity.set(0, 0, 0); continue;
      }
      const flexibility = THREE.MathUtils.clamp(p.windBend ?? 0, 0, 5);
      const load = arm.motionAcceleration.clone().divideScalar(1 + flexibility)
        .addScaledVector(arm.motionVelocity, flexibility * 2);
      const torque = direction.cross(load).multiplyScalar(-inertia * 6);
      const angularAcceleration = new THREE.Vector3();
      // Input derivatives use elapsed time; cap spring catch-up like the palm
      // simulation so a slow frame stays stable without disabling the effect.
      let remaining = Math.min(dt, .05);
      while (remaining > 1e-7) {
        const step = Math.min(remaining, 1 / 240);
        angularAcceleration.copy(torque).addScaledVector(arm.offset, -omega * omega).addScaledVector(arm.velocity, -damping);
        arm.velocity.addScaledVector(angularAcceleration, step).clampLength(0, 12);
        arm.offset.addScaledVector(arm.velocity, step);
        if (arm.offset.length() > limit) {
          arm.offset.setLength(limit);
          const outward = arm.velocity.dot(arm.offset) / (limit * limit);
          if (outward > 0) arm.velocity.addScaledVector(arm.offset, -outward);
        }
        remaining -= step;
      }
      const angle = arm.offset.length();
      if (angle > 1e-9) this.dance.applyWorldRotation(arm.bone,
        new THREE.Quaternion().setFromAxisAngle(arm.offset.clone().divideScalar(angle), angle));
    }
    this.dance.model.updateMatrixWorld(true);
  }

  getState() {
    return { arms: this.arms.map(arm => ({ side: arm.side,
      angle: THREE.MathUtils.radToDeg(arm.offset.length()), rotation: arm.offset.toArray(),
      angularVelocity: arm.velocity.toArray(), acceleration: arm.acceleration, shoulderY: arm.height,
      quaternion: arm.bone.quaternion.toArray(),
      recordedQuaternion: (this.dance.recordedRotations?.get(arm.bone) || arm.bone.quaternion).toArray(),
    })) };
  }
}
