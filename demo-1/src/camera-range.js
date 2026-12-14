import * as THREE from 'three';

export const CAMERA_RANGE_DEFAULTS = Object.freeze({ cameraDistance: 4, cameraRangeTolerance: .15, cameraRangeSpeed: 1.2 });
export const CAMERA_RANGE_FIELDS = [
  ['cameraDistance', 'Preferred camera distance', 0, 5, .05, ' m'],
  ['cameraRangeTolerance', 'Camera distance tolerance', .05, 1, .05, ' m'],
  ['cameraRangeSpeed', 'Landing range drift speed', .1, 3, .05, ' m/s'],
];

function fitsFloorView(point, camera) {
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
  for (const y of [.02, 1.75]) for (const side of [-1, 1]) {
    const p = point.clone().addScaledVector(right, side * .3).setY(y).project(camera);
    if (p.z < -1 || p.z > 1 || Math.abs(p.y) > .91 || p.x < -.88 || p.x > (camera.userData.portalRightLimit ?? .88)) return false;
  }
  return true;
}

// A life-size dancer cannot fit a narrow desktop camera at one metre. Keep
// the preferred physical range in XR; reserve floor-to-head framing on desktop.
function framedDistance(preferred, current, eye, direction, camera) {
  if (!camera.userData.keepLandingVisible) return preferred;
  const at = distance => eye.clone().addScaledVector(direction, distance).setY(0);
  if (fitsFloorView(at(preferred), camera)) return preferred;
  let low = preferred, high = Math.max(preferred + .25, current);
  while (high < 12 && !fitsFloorView(at(high), camera)) high += .5;
  if (!fitsFloorView(at(high), camera)) return Math.max(preferred, current);
  for (let i = 0; i < 12; i++) {
    const mid = (low + high) / 2;
    if (fitsFloorView(at(mid), camera)) high = mid; else low = mid;
  }
  return high;
}

export function cameraRangeCorrection(position, camera, parameters, dt) {
  const correction = new THREE.Vector3();
  if (!camera || !Number.isFinite(parameters.cameraDistance) || parameters.cameraDistance <= 0 || dt <= 0)
    return { correction, distance: null, target: null };
  const eye = camera.getWorldPosition(new THREE.Vector3());
  const radial = position.clone().sub(eye).setY(0);
  const distance = radial.length();
  if (distance > 1e-6) radial.divideScalar(distance);
  else {
    camera.getWorldDirection(radial).setY(0);
    if (radial.lengthSq() < 1e-6) radial.set(0, 0, -1); else radial.normalize();
  }
  const target = framedDistance(parameters.cameraDistance, distance, eye, radial, camera);
  const tolerance = parameters.cameraRangeTolerance ?? CAMERA_RANGE_DEFAULTS.cameraRangeTolerance;
  const nearest = THREE.MathUtils.clamp(distance, Math.max(.1, target - tolerance), target + tolerance);
  const difference = nearest - distance;
  const travel = Math.min(Math.abs(difference) * -Math.expm1(-dt / .35),
    (parameters.cameraRangeSpeed ?? CAMERA_RANGE_DEFAULTS.cameraRangeSpeed) * dt);
  correction.copy(radial).multiplyScalar(Math.sign(difference) * travel).setY(0);
  return { correction, distance: distance + Math.sign(difference) * travel, target };
}

// Keep mocap's sideways travel, but prevent its radial root movement from
// overpowering a landing correction once descent has started.
export function cancelRadialTravel(position, rootDelta, camera) {
  if (!camera) return new THREE.Vector3();
  const direction = position.clone().sub(camera.getWorldPosition(new THREE.Vector3())).setY(0).normalize();
  return direction.multiplyScalar(-rootDelta.dot(direction));
}
