// Retarget the selected, recorded SMPL motion to the project's ballerina rig.
// No SMPL body mesh or separately licensed SMPL model files are needed.
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { loadRig } from './load-rig.mjs';
import { stabilizeMotion } from './stabilize-motion.mjs';
import { groundMotion } from './ground-motion.mjs';

const root = new URL('../', import.meta.url);
const targetModelPath = 'models/ballerina.glb';
const targetModelSha256 = createHash('sha256').update(await fs.readFile(new URL(`public/${targetModelPath}`, root))).digest('hex');
const inputPath = process.argv[2] || '.cache/aist/selected.json';
const outputPath = process.argv[3] || 'animations/ballet-jazz.json';
const input = JSON.parse(await fs.readFile(new URL(inputPath, root), 'utf8'));
const fps = 60;
const { selection, scale, provenance } = input;
const { poses, translations, validation: stabilization } = stabilizeMotion(input, { fps });
const duration = poses.length / fps;
const parents = [-1, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 9, 12, 13, 14, 16, 17, 18, 19, 20, 21];
// Canonical SMPL joint directions, from the EDGE authors' SMPLSkeleton.
// Only directions and leg-length scale are used; the target keeps its bones.
const offsets = [
  [0, 0, 0], [0.05858135, -0.08228004, -0.01766408], [-0.06030973, -0.09051332, -0.01354254],
  [0.00443945, 0.12440352, -0.03838522], [0.04345142, -0.38646945, 0.008037],
  [-0.04325663, -0.38368791, -0.00484304], [0.00448844, 0.1379564, 0.02682033],
  [-0.01479032, -0.42687458, -0.037428], [0.01905555, -0.4200455, -0.03456167],
  [-0.00226458, 0.05603239, 0.00285505], [0.04105436, -0.06028581, 0.12204243],
  [-0.03483987, -0.06210566, 0.13032329], [-0.0133902, 0.21163553, -0.03346758],
  [0.07170245, 0.11399969, -0.01889817], [-0.08295366, 0.11247234, -0.02370739],
  [0.01011321, 0.08893734, 0.05040987], [0.12292141, 0.04520509, -0.019046],
  [-0.11322832, 0.04685326, -0.00847207], [0.2553319, -0.01564902, -0.02294649],
  [-0.26012748, -0.01436928, -0.03126873], [0.26570925, 0.01269811, -0.00737473],
  [-0.26910836, 0.00679372, -0.00602676], [0.08669055, -0.01063603, -0.01559429],
  [-0.0887537, -0.00865157, -0.01010708],
].map(value => new THREE.Vector3(...value));
const mappings = [
  ['Hips', 0, 'Spine', 3], ['Spine', 3, 'Spine1', 6], ['Spine1', 6, 'Spine2', 9],
  ['Spine2', 9, 'Neck', 12], ['Neck', 12, 'Head', 15], ['Head', 15, null, null],
  ['LeftShoulder', 13, 'LeftArm', 16], ['LeftArm', 16, 'LeftForeArm', 18],
  ['LeftForeArm', 18, 'LeftHand', 20], ['LeftHand', 20, 'LeftHandMiddle1', 22],
  ['RightShoulder', 14, 'RightArm', 17], ['RightArm', 17, 'RightForeArm', 19],
  ['RightForeArm', 19, 'RightHand', 21], ['RightHand', 21, 'RightHandMiddle1', 23],
  ['LeftUpLeg', 1, 'LeftLeg', 4], ['LeftLeg', 4, 'LeftFoot', 7],
  ['LeftFoot', 7, 'LeftToeBase', 10], ['LeftToeBase', 10, 'LeftToe_End', null],
  ['RightUpLeg', 2, 'RightLeg', 5], ['RightLeg', 5, 'RightFoot', 8],
  ['RightFoot', 8, 'RightToeBase', 11], ['RightToeBase', 11, 'RightToe_End', null],
];
const { scene: model } = await loadRig(new URL(`public/${targetModelPath}`, root));
model.updateMatrixWorld(true);
let mesh;
model.traverse(object => { if (object.isSkinnedMesh) mesh = object; });
const bones = Object.fromEntries(mesh.skeleton.bones.map(bone => [bone.name.replace(/^mixamorig:?/, ''), bone]));
// The MakeHuman rig retains intermediate twist, facial, and finger bones.
// Use their actual descendants for calibration without animating those extras.
for (const [alias, name] of Object.entries({
  LeftHandMiddle1: 'finger3-1L', RightHandMiddle1: 'finger3-1R',
  LeftToe_End: 'toe2-3L', RightToe_End: 'toe2-3R',
})) bones[alias] ||= bones[name];
const worldPosition = bone => bone.getWorldPosition(new THREE.Vector3());
const hipRest = worldPosition(bones.Hips);
const restFloor = new THREE.Box3().setFromObject(model).min.y;
const floorBones = ['LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase', 'LeftToe_End', 'RightToe_End'];
const clearance = Math.min(...floorBones.map(name => worldPosition(bones[name]).y)) - restFloor;
const legLength = (hipRest.y - (worldPosition(bones.LeftFoot).y + worldPosition(bones.RightFoot).y) / 2);
const sourceLegLength = -[1, 4, 7, 2, 5, 8].reduce((sum, i) => sum + offsets[i].y, 0) / 2;
const translationScale = legLength / sourceLegLength / scale;
const entries = mappings.map(([name, joint, child, sourceChild]) => {
  const bone = bones[name];
  if (!bone || (child && !bones[child])) throw new Error(`Missing rig bone: ${name} / ${child}`);
  const restDirection = child ? worldPosition(bones[child]).sub(worldPosition(bone)).normalize() : new THREE.Vector3(0, 1, 0);
  const sourceDirection = sourceChild === null
    ? new THREE.Vector3(0, name === 'Head' ? 1 : 0, name === 'Head' ? 0 : 1)
    : offsets[sourceChild].clone().normalize();
  // Calibrate the imported A-pose to SMPL's T-pose, retaining the rig's roll.
  const correction = child ? new THREE.Quaternion().setFromUnitVectors(restDirection, sourceDirection) : new THREE.Quaternion();
  const basis = correction.multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
  return { bone, joint, child: bones[child], sourceDirection, basis, values: [] };
});
const sourceWorld = parents.map(() => new THREE.Quaternion());
const sourcePositions = parents.map(() => new THREE.Vector3());
const sourceFootHeights = [];
const localRotation = new THREE.Quaternion();
const axis = new THREE.Vector3();
function readSource(frame) {
  for (let joint = 0; joint < parents.length; joint++) {
    axis.fromArray(poses[frame][joint]);
    const angle = axis.length();
    localRotation.setFromAxisAngle(angle ? axis.divideScalar(angle) : axis.set(1, 0, 0), angle);
    if (parents[joint] < 0) sourceWorld[joint].copy(localRotation);
    else sourceWorld[joint].copy(sourceWorld[parents[joint]]).multiply(localRotation);
  }
}
readSource(0);
const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(sourceWorld[0]);
const stageRotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.atan2(forward.x, forward.z));
// Traverse in the target hierarchy's order, so the parent world transform is
// current before converting each desired world rotation into a local track.
const byBone = new Map(entries.map(entry => [entry.bone, entry]));
const ordered = [];
model.traverse(object => { if (byBone.has(object)) ordered.push(byBone.get(object)); });
const positions = [];
const firstTranslation = new THREE.Vector3(...translations[0]);
const desiredPosition = new THREE.Vector3();
const desiredRotation = new THREE.Quaternion();
const parentRotation = new THREE.Quaternion();
let minFloor = Infinity;
let maxDirectionError = 0;
const sampleFrames = new Set([0, .14, .28, .55, .8, 1].map(fraction => Math.round(fraction * (poses.length - 1))));
const samples = [];
for (let frame = 0; frame < poses.length; frame++) {
  readSource(frame);
  for (let joint = 0; joint < parents.length; joint++) {
    if (parents[joint] < 0) sourcePositions[joint].fromArray(translations[frame]).divideScalar(scale);
    else sourcePositions[joint].copy(offsets[joint]).applyQuaternion(sourceWorld[parents[joint]]).add(sourcePositions[parents[joint]]);
  }
  sourceFootHeights.push(Math.min(...[7, 8, 10, 11].map(joint => sourcePositions[joint].y)) * legLength / sourceLegLength);
  for (const entry of ordered) {
    const { bone, joint, basis } = entry;
    desiredRotation.copy(stageRotation).multiply(sourceWorld[joint]).multiply(basis);
    bone.parent.getWorldQuaternion(parentRotation);
    bone.quaternion.copy(parentRotation.invert().multiply(desiredRotation)).normalize();
    if (joint === 0) {
      desiredPosition.fromArray(translations[frame]).sub(firstTranslation)
        .multiplyScalar(translationScale).applyQuaternion(stageRotation).add(hipRest);
      bone.position.copy(bone.parent.worldToLocal(desiredPosition.clone()));
      positions.push(...bone.position.toArray());
    }
    bone.updateMatrixWorld(true);
    const q = bone.quaternion.toArray();
    // Keep adjacent quaternion signs consistent, including across 180° turns.
    const previous = entry.values.slice(-4);
    if (previous.length && q.reduce((dot, value, i) => dot + value * previous[i], 0) < 0) {
      for (let i = 0; i < q.length; i++) q[i] *= -1;
    }
    entry.values.push(...q);
  }
  for (const name of floorBones) minFloor = Math.min(minFloor, worldPosition(bones[name]).y);
  if (sampleFrames.has(frame)) samples.push({ frame, positions: Object.fromEntries(
    ['Hips', 'LeftHand', 'LeftFoot'].map(name => [name, worldPosition(bones[name]).toArray()])) });
  for (const entry of entries) {
    if (!entry.child) continue;
    const expected = entry.sourceDirection.clone().applyQuaternion(sourceWorld[entry.joint]).applyQuaternion(stageRotation);
    const actual = worldPosition(entry.child).sub(worldPosition(entry.bone)).normalize();
    maxDirectionError = Math.max(maxDirectionError, expected.angleTo(actual));
  }
}
if (maxDirectionError > 0.001) throw new Error(`Retargeted limb directions differ: ${maxDirectionError}`);
// Initial take-wide alignment. The shoe-contact pass below resolves the
// remaining pose-dependent clearance without changing joint rotations or IK.
const lift = restFloor + clearance - minFloor;
const inverseParent = bones.Hips.parent.matrixWorld.clone().invert();
const upInParent = new THREE.Vector3(0, lift, 0).applyMatrix4(inverseParent)
  .sub(new THREE.Vector3().applyMatrix4(inverseParent));
for (let i = 0; i < positions.length; i += 3) {
  positions[i] += upInParent.x;
  positions[i + 1] += upInParent.y;
  positions[i + 2] += upInParent.z;
}
const times = poses.map((_, frame) => frame / fps);
const tracks = entries.map(entry => new THREE.QuaternionKeyframeTrack(`${entry.bone.name}.quaternion`, times, entry.values));
tracks.push(new THREE.VectorKeyframeTrack(`${bones.Hips.name}.position`, times, positions));
const clip = new THREE.AnimationClip(`Ballet jazz — AIST++ ${selection.id}`, duration, tracks);
const grounding = groundMotion(model, mesh, clip, bones.Hips, sourceFootHeights, fps, restFloor);
const serialized = THREE.AnimationClip.toJSON(clip);
const clipHash = createHash('sha256').update(selection.id).digest('hex');
serialized.uuid = [clipHash.slice(0, 8), clipHash.slice(8, 12), clipHash.slice(12, 16), clipHash.slice(16, 20), clipHash.slice(20, 32)].join('-');
for (const track of serialized.tracks) {
  track.times = track.times.map(value => Number(value.toFixed(6)));
  track.values = track.values.map(value => Number(value.toFixed(7)));
  if (!track.values.every(Number.isFinite)) throw new Error(`Invalid track: ${track.name}`);
}
// Replay the delivered JSON on the actual imported rig, catching serialization,
// local/world-axis, unit, and bone-binding errors at six points in the take.
const mixer = new THREE.AnimationMixer(model);
mixer.clipAction(THREE.AnimationClip.parse(serialized)).play();
let maxReplayError = 0;
for (const sample of samples) {
  mixer.setTime(sample.frame / fps);
  model.updateMatrixWorld(true);
  for (const [name, position] of Object.entries(sample.positions)) {
    const expected = new THREE.Vector3(...position).add(new THREE.Vector3(0, lift + grounding.offsets[sample.frame], 0));
    maxReplayError = Math.max(maxReplayError, expected.distanceTo(worldPosition(bones[name])));
  }
}
if (maxReplayError > 0.00001) throw new Error(`Exported animation differs on replay: ${maxReplayError}`);
const output = {
  source: {
    provider: 'AIST++ / AIST Dance DB', title: 'Ballet jazz', type: 'multi-view-reconstructed-motion',
    url: 'https://google.github.io/aistplusplus_dataset/', id: selection.id,
    captureDuration: duration, fps, frames: poses.length,
    selection: { candidatesScanned: input.ranking.length,
      tiedLongest: input.ranking.filter(row => row.frames === input.ranking[0].frames).map(row => row.id),
      release: provenance.archiveUrl, scope: 'All ballet jazz motion files in the current official v1.0 release; excluded ignore_list.txt.' },
    ...provenance,
    audio: { path: provenance.audioPath, offsetSeconds: 0, duration, musicId: selection.id.split('_')[4] },
    validation: { maxLimbDirectionErrorRadians: maxDirectionError, maxReplayErrorMeters: maxReplayError,
      replaySampleFrames: [...sampleFrames], translationScale, floorLift: lift, stabilization, grounding: grounding.validation },
    targetModel: targetModelPath, targetModelSha256,
    notes: 'One continuous captured performance reconstructed at 60 Hz. Short reconstruction rotation glitches are repaired and rotations and root travel receive centered offline smoothing (35 ms sigma, no playback delay). SMPL rotations are calibrated to the project ballerina rig; captured lateral travel, turns and timing are retained. Root height is aligned using skinned shoe soles for planted frames, with source-foot airborne intervals preserving jumps. No foot IK or camera/floor following is used. Finger joints retain the model rest pose. No seam blend is added; the audio and motion restart together.',
    license: { motion: 'CC BY 4.0, Google LLC. Adapted/retargeted to the project ballerina.',
      musicAndVideo: 'AIST Dance DB: academic research only; prior permission required for other uses or redistribution.',
      termsUrl: 'https://aistdancedb.ongaaccel.jp/terms_of_use/' },
  },
  clip: serialized,
};
await fs.writeFile(new URL(`public/${outputPath}`, root), `${JSON.stringify(output)}\n`);
const creditPath = outputPath === 'animations/ballet-jazz.json' ? 'AIST-selection' : `AIST-${selection.id}`;
await fs.writeFile(new URL(`credits/${creditPath}.json`, root), `${JSON.stringify({ selection: output.source.selection,
  selected: selection, provenance, validation: output.source.validation, ranking: input.ranking }, null, 2)}\n`);
console.log(`Saved ${selection.id}: ${duration.toFixed(3)} seconds; ${tracks.length} tracks; max limb error ${maxDirectionError.toExponential(2)} radians.`);
