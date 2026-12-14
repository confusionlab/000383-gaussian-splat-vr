import * as THREE from 'three';

// Sample recorded poses, then apply reversible world-space scene offsets.
// Restore each override before mixing again, including while playback is paused.
export class MocapDance {
  constructor(model, skeleton, capture) {
    this.model = model;
    this.bones = Object.fromEntries(skeleton.bones.map(bone => [bone.name.replace(/^mixamorig:?/, ''), bone]));
    this.recordedRotations = new Map();
    this.setCapture(capture);
  }

  setCapture(capture) {
    this.restoreRoot();
    this.restoreRotations();
    const clip = THREE.AnimationClip.parse(capture.clip);
    if (!Number.isFinite(clip.duration) || clip.duration <= 0) throw new Error('Invalid motion duration.');
    // Release the old action and its bindings, restoring the model rest pose
    // before the new recording starts. Keep the same rig and particle surface.
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer.uncacheRoot(this.model);
    }
    this.source = capture.source;
    this.clip = clip;
    this.duration = this.clip.duration;
    this.mixer = new THREE.AnimationMixer(this.model);
    this.action = this.mixer.clipAction(this.clip);
    this.action.setLoop(THREE.LoopRepeat, Infinity).play();
    this.update(0);
  }

  update(time) {
    this.restoreRoot();
    this.restoreRotations();
    this.mixer.setTime(time % this.duration);
    this.model.updateMatrixWorld(true);
  }

  restoreRoot() {
    if (this.recordedRoot) this.bones.Hips.position.copy(this.recordedRoot);
    this.recordedRoot = null;
  }

  restoreRotations() {
    for (const [bone, quaternion] of this.recordedRotations) bone.quaternion.copy(quaternion);
    this.recordedRotations.clear();
  }

  applyWorldRotation(bone, rotation) {
    const recorded = this.recordedRotations.get(bone);
    if (recorded) bone.quaternion.copy(recorded);
    else this.recordedRotations.set(bone, bone.quaternion.clone());
    const parent = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    const local = parent.clone().invert().multiply(rotation).multiply(parent);
    bone.quaternion.premultiply(local).normalize();
  }

  applyWorldOffset(offset) {
    this.restoreRoot();
    const hips = this.bones.Hips;
    this.recordedRoot = hips.position.clone();
    const translated = hips.getWorldPosition(new THREE.Vector3()).add(offset);
    hips.position.copy(hips.parent.worldToLocal(translated));
    this.model.updateMatrixWorld(true);
  }
}
