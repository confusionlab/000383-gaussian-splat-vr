// Retarget recorded ballet movements from CMU to the ballerina before shipping.
// Six distinct takes play at their recorded speed; only their seams are blended.
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { BVHLoader } from 'three/addons/loaders/BVHLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { retargetClip } from 'three/addons/utils/SkeletonUtils.js';

const root = new URL('../', import.meta.url);
const revision = '09a07f54f3bbb58797325f009282d0b2048a2871';
const takes = [
  { id: '05_02', title: 'Expressive arms & pirouette' },
  { id: '05_04', title: 'Arabesque & back bend' },
  { id: '05_07', title: 'Petits jetés & pirouette' },
  { id: '05_09', title: 'Glissades & arabesque' },
  { id: '05_12', title: 'Port de bras & tendu' },
  { id: '05_18', title: 'Arabesque & jeté en tournant' },
];
const downloads = await Promise.all(takes.map(async take => {
  const url = `https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/${revision}/data/005/${take.id}.bvh`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Motion capture ${take.id} download failed: ${response.status}`);
  const text = await response.text();
  return { ...take, url, text, sha256: createHash('sha256').update(text).digest('hex') };
}));

// Strip only the in-memory material references so GLTFLoader can read the rig
// in Node without browser image APIs. The actual GLB file is never changed.
const original = await fs.readFile(new URL('public/models/ballerina.glb', root));
const jsonLength = original.readUInt32LE(12);
const json = JSON.parse(original.subarray(20, 20 + jsonLength));
for (const mesh of json.meshes) for (const primitive of mesh.primitives) delete primitive.material;
delete json.materials;
delete json.textures;
delete json.images;
const encoded = Buffer.from(JSON.stringify(json));
const padded = Buffer.alloc(Math.ceil(encoded.length / 4) * 4, 32);
encoded.copy(padded);
const binary = original.subarray(20 + jsonLength);
const rigGlb = Buffer.alloc(20 + padded.length + binary.length);
original.copy(rigGlb, 0, 0, 12);
rigGlb.writeUInt32LE(rigGlb.length, 8);
rigGlb.writeUInt32LE(padded.length, 12);
rigGlb.writeUInt32LE(0x4e4f534a, 16);
padded.copy(rigGlb, 20);
binary.copy(rigGlb, 20 + padded.length);
const gltf = await new GLTFLoader().parseAsync(rigGlb.buffer.slice(rigGlb.byteOffset, rigGlb.byteOffset + rigGlb.byteLength), '');
const model = gltf.scene;
model.updateMatrixWorld(true);
let mesh;
model.traverse(object => { if (object.isSkinnedMesh) mesh = object; });
const targetBones = mesh.skeleton.bones;
const targetRest = targetBones.map(bone => ({
  bone, position: bone.position.clone(), quaternion: bone.quaternion.clone(), scale: bone.scale.clone(),
}));
const byName = Object.fromEntries(targetBones.map(bone => [bone.name, bone]));
const worldPosition = bone => bone.getWorldPosition(new THREE.Vector3());
const names = {
  Hips: 'Hips', Spine: 'LowerBack', Spine1: 'Spine', Spine2: 'Spine1',
  Neck: 'Neck1', Head: 'Head',
  LeftShoulder: 'LeftShoulder', LeftArm: 'LeftArm', LeftForeArm: 'LeftForeArm', LeftHand: 'LeftHand',
  RightShoulder: 'RightShoulder', RightArm: 'RightArm', RightForeArm: 'RightForeArm', RightHand: 'RightHand',
  LeftUpLeg: 'LeftUpLeg', LeftLeg: 'LeftLeg', LeftFoot: 'LeftFoot', LeftToeBase: 'LeftToeBase',
  RightUpLeg: 'RightUpLeg', RightLeg: 'RightLeg', RightFoot: 'RightFoot', RightToeBase: 'RightToeBase',
};
const mapBone = bone => names[bone.name.replace(/^mixamorig:?/, '')];
const clips = [];
const sources = [];
const transitionDuration = 0.6;
let timeline = 0;

for (const take of downloads) {
  // Preserve the imported glTF pose, including its Blender axis/unit transform.
  // Skeleton.pose() reconstructs a different local pose for this particular rig.
  for (const rest of targetRest) {
    rest.bone.position.copy(rest.position);
    rest.bone.quaternion.copy(rest.quaternion);
    rest.bone.scale.copy(rest.scale);
  }
  model.updateMatrixWorld(true);
  const parsed = new BVHLoader().parse(take.text);
  const source = new THREE.Group();
  source.add(parsed.skeleton.bones[0]);
  source.skeleton = parsed.skeleton;
  const calibrationMixer = new THREE.AnimationMixer(source);
  calibrationMixer.clipAction(parsed.clip).play();
  calibrationMixer.setTime(0);
  source.updateMatrixWorld(true);

  // The conversion's frame 0 is an added calibration T-pose, not mocap.
  // Use it for axis calibration, then exclude it from the delivered performance.
  const sourceHip = worldPosition(source.getObjectByName('Hips'));
  const targetHip = worldPosition(byName.mixamorigHips);
  const scale = (targetHip.y - worldPosition(byName.mixamorigLeftFoot).y)
    / (sourceHip.y - worldPosition(source.getObjectByName('LeftFoot')).y);
  const localOffsets = {};
  for (const bone of targetBones) {
    const sourceBone = source.getObjectByName(mapBone(bone));
    if (!sourceBone) continue;
    const offset = sourceBone.getWorldQuaternion(new THREE.Quaternion()).invert()
      .multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
    localOffsets[bone.name] = new THREE.Matrix4().makeRotationFromQuaternion(offset);
  }
  const firstTime = parsed.clip.tracks[0].times[1];
  const captured = new THREE.AnimationClip(take.id, -1, parsed.clip.tracks.map(track => {
    const size = track.getValueSize();
    return new track.constructor(track.name,
      Array.from(track.times.slice(1), time => time - firstTime), track.values.slice(size));
  }));
  calibrationMixer.stopAllAction();
  calibrationMixer.uncacheRoot(source);

  // Orient each take's initial heading toward the viewer and place its initial
  // horizontal root at the same stage origin. Keep all captured travel and jumps.
  const headingMixer = new THREE.AnimationMixer(source);
  headingMixer.clipAction(captured).play();
  headingMixer.setTime(0);
  source.updateMatrixWorld(true);
  const initialHip = worldPosition(source.getObjectByName('Hips'));
  const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(source.getObjectByName('Hips').getWorldQuaternion(new THREE.Quaternion()));
  const yaw = -Math.atan2(forward.x, forward.z);
  headingMixer.stopAllAction();
  headingMixer.uncacheRoot(source);
  source.rotation.y = yaw;
  source.updateMatrixWorld(true);
  initialHip.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  const hipOrigin = sourceHip.clone();
  hipOrigin.x = initialHip.x;
  hipOrigin.z = initialHip.z;
  const clip = retargetClip(mesh, source, captured, {
    fps: 60,
    hip: 'Hips', getBoneName: mapBone,
    preserveBoneMatrix: false, preserveBonePositions: true, useTargetMatrix: true,
    scale, hipPosition: targetHip.clone().divideScalar(scale).sub(hipOrigin), localOffsets,
  });
  clip.name = take.title;
  // Unmapped finger joints retain the model's rest pose: CMU has no finger capture.
  for (const track of clip.tracks) track.name = track.name.replace(/^\.bones\[([^\]]+)\]/, '$1');
  // Check the delivered tracks on the original imported rig, as the browser
  // will play them. This catches unit/axis errors and damaged root motion.
  for (const rest of targetRest) {
    rest.bone.position.copy(rest.position);
    rest.bone.quaternion.copy(rest.quaternion);
    rest.bone.scale.copy(rest.scale);
  }
  const targetMixer = new THREE.AnimationMixer(model);
  targetMixer.clipAction(clip).play();
  const sourceMixer = new THREE.AnimationMixer(source);
  sourceMixer.clipAction(captured).play();
  let maxRotationError = 0;
  let maxRootError = 0;
  for (const fraction of [0, 0.2, 0.4, 0.6, 0.8, 0.99]) {
    const time = clip.duration * fraction;
    sourceMixer.setTime(time);
    targetMixer.setTime(time);
    source.updateMatrixWorld(true);
    model.updateMatrixWorld(true);
    for (const bone of targetBones) {
      if (!localOffsets[bone.name]) continue;
      const expected = source.getObjectByName(mapBone(bone)).getWorldQuaternion(new THREE.Quaternion())
        .multiply(new THREE.Quaternion().setFromRotationMatrix(localOffsets[bone.name])).normalize();
      maxRotationError = Math.max(maxRotationError, expected.angleTo(bone.getWorldQuaternion(new THREE.Quaternion()).normalize()));
    }
    const expectedHip = worldPosition(source.getObjectByName('Hips')).sub(hipOrigin).multiplyScalar(scale).add(targetHip);
    maxRootError = Math.max(maxRootError, expectedHip.distanceTo(worldPosition(byName.mixamorigHips)));
  }
  if (maxRotationError > 0.15 || maxRootError > 0.01) {
    throw new Error(`${take.id}: retarget validation failed (${maxRotationError} rad, ${maxRootError} m)`);
  }
  targetMixer.stopAllAction();
  targetMixer.uncacheRoot(model);
  sourceMixer.stopAllAction();
  sourceMixer.uncacheRoot(source);
  const entry = {
    id: take.id, title: take.title, start: timeline, duration: clip.duration,
    url: take.url, sha256: take.sha256, nativeFps: 1 / firstTime,
  };
  clips.push(clip);
  sources.push(entry);
  timeline += clip.duration + transitionDuration;
  console.log(`${take.id}: ${clip.duration.toFixed(2)}s, ${clip.tracks.length} tracks; pose/root checks passed`);
}

// Concatenate all distinct recorded takes with explicit transition intervals.
// Interpolation between the end and start keyframes is a pose blend, not capture.
const combined = new Map();
for (let i = 0; i < clips.length; i++) {
  for (const track of clips[i].tracks) {
    let result = combined.get(track.name);
    if (!result) {
      result = { Track: track.constructor, times: [], values: [] };
      combined.set(track.name, result);
    }
    for (const time of track.times) result.times.push(time + sources[i].start);
    result.values.push(...track.values);
  }
}
const tracks = [];
for (const [name, { Track, times, values }] of combined) {
  const size = name.endsWith('.quaternion') ? 4 : 3;
  times.push(timeline);
  values.push(...values.slice(0, size));
  tracks.push(new Track(name, times, values));
}
const clip = new THREE.AnimationClip('Ballet — CMU motion capture suite', -1, tracks);
clip.optimize();
const data = THREE.AnimationClip.toJSON(clip);
data.uuid = '2d0f2e60-90bb-4a82-9010-616f8f2dd03e';
for (const track of data.tracks) {
  track.times = track.times.map(value => Number(value.toFixed(6)));
  track.values = track.values.map(value => Number(value.toFixed(7)));
  if (!track.values.every(Number.isFinite)) throw new Error(`Invalid retargeted track: ${track.name}`);
  if (track.times.some((time, i) => i > 0 && time <= track.times[i - 1])) throw new Error(`Non-increasing times: ${track.name}`);
}
const output = {
  source: {
    provider: 'CMU Graphics Lab', title: 'Ballet movement suite', type: 'motion-capture',
    url: 'http://mocap.cs.cmu.edu/',
    captureDuration: sources.reduce((sum, take) => sum + take.duration, 0),
    loopTransitionSeconds: transitionDuration, transitionCount: sources.length,
    fps: 60, takes: sources,
    notes: 'Six distinct Subject 05 recordings, classified by CMU as modern dance and containing named ballet movements. BVH conversion by Bruce Hahne. Added calibration T-poses removed. Only the 0.6-second seams are pose interpolation. Finger joints have no captured data and retain their rest pose.',
  },
  clip: data,
};
const outputUrl = new URL('public/animations/ballet.json', root);
await fs.writeFile(outputUrl, `${JSON.stringify(output)}\n`);
console.log(`Saved ${fileURLToPath(outputUrl)}: ${clip.duration.toFixed(2)} seconds, ${sources.length} distinct takes.`);
