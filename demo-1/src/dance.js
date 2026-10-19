import * as THREE from 'three';

// A 16-beat, 108 BPM modern groove. Targets are in world meters so limbs keep
// their real lengths regardless of the source rig's local bone axes or scale.
export class ModernDance {
  constructor(model, skeleton) {
    this.model = model;
    this.bones = Object.fromEntries(skeleton.bones.map(b => [b.name.replace(/^mixamorig:?/, ''), b]));
    this.rest = skeleton.bones.map(b => ({ bone: b, position: b.position.clone(), quaternion: b.quaternion.clone() }));
    model.updateMatrixWorld(true);
    this.hipOrigin = this.bones.Hips.getWorldPosition(new THREE.Vector3());
    this.leftFoot = this.bones.LeftFoot.getWorldPosition(new THREE.Vector3());
    this.rightFoot = this.bones.RightFoot.getWorldPosition(new THREE.Vector3());
    this.duration = 16 * 60 / 108;
    this.v = Array.from({ length: 12 }, () => new THREE.Vector3());
    this.q = new THREE.Quaternion();
    this.parentQ = new THREE.Quaternion();
    this.euler = new THREE.Euler();
  }

  rotate(name, x, y, z) {
    this.euler.set(x, y, z, 'XYZ');
    this.q.setFromEuler(this.euler);
    this.bones[name].quaternion.multiply(this.q);
  }

  aim(bone, child, target) {
    const [origin, current, desired] = this.v;
    bone.getWorldPosition(origin);
    child.getWorldPosition(current);
    current.sub(origin).normalize();
    desired.subVectors(target, origin).normalize();
    this.q.setFromUnitVectors(current, desired);
    bone.getWorldQuaternion(this.parentQ);
    this.q.multiply(this.parentQ);
    bone.parent.getWorldQuaternion(this.parentQ).invert();
    bone.quaternion.copy(this.parentQ.multiply(this.q));
    bone.updateWorldMatrix(false, true);
  }

  solve(upper, lower, end, target, pole) {
    const [,,,, root, joint, tip, direction, bend, elbow] = this.v;
    upper.getWorldPosition(root);
    lower.getWorldPosition(joint);
    end.getWorldPosition(tip);
    const l1 = root.distanceTo(joint), l2 = joint.distanceTo(tip);
    direction.subVectors(target, root);
    const distance = THREE.MathUtils.clamp(direction.length(), Math.abs(l1 - l2) + 0.002, l1 + l2 - 0.002);
    direction.normalize();
    bend.subVectors(pole, root).addScaledVector(direction, -bend.dot(direction)).normalize();
    const along = (l1 * l1 - l2 * l2 + distance * distance) / (2 * distance);
    const height = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    elbow.copy(root).addScaledVector(direction, along).addScaledVector(bend, height);
    this.aim(upper, lower, elbow);
    // Aim uses independent scratch vectors, preserving the IK target.
    this.aim(lower, end, target);
  }

  update(time) {
    this.rest.forEach(({ bone, position, quaternion }) => { bone.position.copy(position); bone.quaternion.copy(quaternion); });
    const beat = (time % this.duration) * 108 / 60;
    const phase = beat * Math.PI;
    const groove = Math.sin(phase), sway = Math.sin(phase / 2);
    const phrase = beat / 16 * Math.PI * 2;
    const roll = Math.sin(phrase * 2);
    const hip = this.hipOrigin.clone();
    hip.x += 0.095 * sway;
    hip.y -= 0.055 + 0.045 * Math.cos(phase * 2);
    hip.z += 0.035 * Math.sin(phase);
    this.bones.Hips.position.copy(this.bones.Hips.parent.worldToLocal(hip));
    this.rotate('Hips', 0, 0.13 * sway, 0.06 * groove);
    this.rotate('Spine', 0.09 * Math.sin(phase - 0.5) + 0.08 * roll, 0.12 * sway, -0.10 * sway);
    this.rotate('Spine1', 0.08 * Math.sin(phase - 1), 0.08 * roll, -0.06 * sway);
    this.rotate('Spine2', 0.07 * Math.sin(phase - 1.5), 0.12 * Math.sin(phrase), 0.07 * groove);
    this.rotate('Neck', 0.04 * groove, -0.08 * sway, 0);
    this.rotate('Head', 0.06 * Math.sin(phase - 0.7), 0.13 * Math.sin(phrase), -0.06 * groove);
    this.model.updateMatrixWorld(true);

    // Alternating side steps, heel lifts, and a low bounce.
    for (const [side, sign, origin] of [['Left', 1, this.leftFoot], ['Right', -1, this.rightFoot]]) {
      const step = Math.max(0, sign * groove);
      const foot = origin.clone();
      foot.x += sign * (0.055 + 0.09 * step) + 0.025 * sway;
      foot.y += 0.075 * Math.pow(step, 2);
      foot.z += 0.075 * Math.sin(phase + sign * Math.PI / 2);
      this.solve(this.bones[`${side}UpLeg`], this.bones[`${side}Leg`], this.bones[`${side}Foot`], foot, new THREE.Vector3(sign * 0.18, 0.5, 1));
      this.rotate(`${side}Foot`, 0.13 * step, 0.07 * sign * sway, 0);
    }

    // Broad reaches contract into close chest-level isolations over the phrase.
    for (const [side, sign] of [['Left', 1], ['Right', -1]]) {
      const wave = Math.sin(phrase + sign * 0.8);
      const reach = 0.5 + 0.5 * Math.sin(phrase * 2 + sign * 0.9);
      const target = new THREE.Vector3(
        sign * (0.30 + 0.30 * reach) + 0.10 * sway,
        1.04 + 0.54 * (0.5 + 0.5 * wave) + 0.09 * Math.sin(phase + sign),
        0.16 + 0.23 * (1 - reach) + 0.08 * Math.sin(phrase * 2),
      );
      this.solve(this.bones[`${side}Arm`], this.bones[`${side}ForeArm`], this.bones[`${side}Hand`], target, new THREE.Vector3(sign * 0.75, 0.9 + 0.4 * reach, 0.25));
      this.rotate(`${side}Hand`, 0.18 * Math.sin(phase / 2 + sign), 0.15 * wave, 0.12 * Math.sin(phrase * 2));
    }
    this.model.updateMatrixWorld(true);
  }
}
