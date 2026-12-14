import * as THREE from 'three';
import { palmNormal } from './palm-scene.js';

// Triple the hand brush's cross-sectional area without increasing force gain.
const HAND_RADIUS_SCALE = Math.sqrt(3);
// Convert view-relative movement to force at a fixed reference depth. Actual
// hand reach and dancer depth must not scale an otherwise identical swipe.
const HAND_FORCE_DEPTH = 2.3;

// Native WebXR joints drive a depth-independent screen-space brush.
export class XRHandInput {
  constructor() { this.history = new Map(); this.palmHistory = new Map(); this.count = 0; }
  clear() { this.history.clear(); this.palmHistory.clear(); this.count = 0; }

  readPalms(frame, referenceSpace, dolly, now) {
    const palms = [], seen = new Set();
    if (!frame || !referenceSpace) { this.palmHistory.clear(); return palms; }
    dolly.updateMatrixWorld(true);
    for (const source of frame.session.inputSources) {
      if (!source.hand) continue;
      const missingJoints = [];
      const joint = name => {
        const space = source.hand.get(name), pose = space && frame.getJointPose(space, referenceSpace);
        if (!pose) missingJoints.push(name);
        return pose ? new THREE.Vector3().copy(pose.transform.position).applyMatrix4(dolly.matrixWorld) : null;
      };
      const wrist = joint('wrist'), middle = joint('middle-finger-phalanx-proximal');
      const index = joint('index-finger-phalanx-proximal'), pinky = joint('pinky-finger-phalanx-proximal');
      const tip = joint('middle-finger-tip');
      const normal = palmNormal(wrist, middle, index, pinky, source.handedness);
      if (!normal || !tip) {
        palms.push({ id: source.handedness || 'unknown', tracked: false, missingJoints,
          time: now, open: false, up: null, point: null });
        continue;
      }
      const point = wrist.clone().lerp(middle, .65);
      const previous = this.palmHistory.get(source);
      const id = source.handedness;
      palms.push({ id, point, previousPoint: previous?.point, time: now, normal, tracked: true, missingJoints,
        up: normal.y, open: tip.distanceTo(wrist) > middle.distanceTo(wrist) * 1.35 });
      this.palmHistory.set(source, { point }); seen.add(source);
    }
    for (const source of this.palmHistory.keys()) if (!seen.has(source)) this.palmHistory.delete(source);
    return palms;
  }

  update(frame, referenceSpace, dolly, brushes, now) {
    this.count = 0;
    brushes.forEach(brush => { brush.active = false; brush.velocity.set(0, 0, 0); });
    const seen = new Set();
    if (!frame || !referenceSpace) { this.clear(); return; }
    dolly.updateMatrixWorld(true);
    const viewer = frame.getViewerPose(referenceSpace);
    if (!viewer) { this.clear(); return; }
    const matrix = new THREE.Matrix4().fromArray(viewer.transform.matrix).premultiply(dolly.matrixWorld);
    const eye = new THREE.Vector3().setFromMatrixPosition(matrix);
    const direction = new THREE.Vector3(0, 0, -1).transformDirection(matrix);
    const depth = HAND_FORCE_DEPTH;
    for (const brush of brushes) {
      brush.projection.set(eye.x, eye.y, eye.z, depth);
      brush.direction.copy(direction);
      brush.data.w = 2; // Perspective screen-space influence in the GPU shader.
    }
    const project = point => {
      const ray = point.clone().sub(eye);
      const handDepth = ray.dot(direction);
      if (handDepth < .05 || depth < .05) return null;
      const position = ray.multiplyScalar(depth / handDepth).add(eye);
      return position.distanceTo(eye) < 20 ? position : null;
    };
    for (const source of frame.session.inputSources) {
      if (!source.hand || this.count >= Math.min(2, brushes.length)) continue;
      const joint = name => {
        const space = source.hand.get(name);
        const pose = space && frame.getJointPose(space, referenceSpace);
        return pose ? new THREE.Vector3().copy(pose.transform.position).applyMatrix4(dolly.matrixWorld) : null;
      };
      const wrist = joint('wrist'), palm = joint('middle-finger-metacarpal');
      const knuckle = joint('middle-finger-phalanx-proximal');
      const thumb = joint('thumb-tip'), index = joint('index-finger-tip'), middle = joint('middle-finger-tip');
      if (!wrist || !palm || !thumb || !index || !middle) continue;
      const previous = this.history.get(source);
      const pinch = thumb.distanceTo(index) < (previous?.pinch ? 0.035 : 0.025);
      const open = middle.distanceTo(wrist) > palm.distanceTo(wrist) * 1.4;
      if (!open && !pinch) continue;
      // Perspective projection preserves the eye-to-hand screen direction.
      // Reproject both samples with the CURRENT view so head movement alone
      // cannot create hand velocity or a false swept stroke.
      // Extend the wrist-to-knuckle direction toward the end of the hand.
      // Finger articulation must not move the brush point on its own.
      const point = wrist.clone().lerp(knuckle || palm, 1.8);
      const position = project(point);
      if (!position) continue;
      const dt = previous ? (now - previous.time) / 1000 : 0;
      const brush = brushes[this.count++];
      brush.handId = source.handedness;
      const start = dt > 0 && dt < 0.15 ? project(previous.point) : null;
      const continuous = !!start;
      brush.start.copy(start || position);
      brush.end.copy(position);
      // Use the same visible swipe for the same force. Physical speed alone
      // makes a farther hand stronger because it must travel farther to cover
      // the same view angle. Normalize both samples at a fixed reference depth.
      brush.velocity.set(0, 0, 0);
      if (continuous) {
        const lateralMotion = point.clone().sub(previous.point);
        lateralMotion.addScaledVector(direction, -lateralMotion.dot(direction));
        // Changing reach alone may change aim, but must not inject a push.
        if (lateralMotion.lengthSq() > 1e-12) {
          brush.velocity.copy(position).sub(brush.start)
            .divideScalar(Math.max(dt, 0.004)).clampLength(0, 6);
        }
      }
      brush.active = continuous && brush.velocity.length() > 0.025;
      brush.direction.copy(direction);
      brush.data.set(HAND_RADIUS_SCALE * (pinch ? 0.55 : 1), pinch ? 1.8 : 1, 0, 2);
      seen.add(source);
      this.history.set(source, { point, time: now, pinch });
    }
    for (const source of this.history.keys()) if (!seen.has(source)) this.history.delete(source);
  }

}
