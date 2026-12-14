import * as THREE from 'three';

// Actual skinned shoe vertices, including toes and heel. Cache bind positions
// and influences, then evaluate only the world-Y component during baking/QA.
export class FootSoles {
  constructor(mesh) {
    this.mesh = mesh;
    const footBones = new Set();
    for (const bone of mesh.skeleton.bones) if (/^(Left|Right)Foot$/.test(bone.name.replace(/^mixamorig:?/, ''))) {
      bone.traverse(child => { if (child.isBone) footBones.add(mesh.skeleton.bones.indexOf(child)); });
    }
    const a = mesh.geometry.attributes;
    this.vertices = [];
    this.matrices = new Map();
    const p = new THREE.Vector3();
    for (let i = 0; i < a.position.count; i++) {
      let footWeight = 0;
      for (let j = 0; j < 4; j++) if (footBones.has(a.skinIndex.getComponent(i, j))) footWeight += a.skinWeight.getComponent(i, j);
      if (footWeight < 0.5) continue;
      p.fromBufferAttribute(a.position, i).applyMatrix4(mesh.bindMatrix);
      const influences = [];
      for (let j = 0; j < 4; j++) {
        const bone = a.skinIndex.getComponent(i, j), weight = a.skinWeight.getComponent(i, j);
        if (!weight) continue;
        if (!this.matrices.has(bone)) this.matrices.set(bone, new THREE.Matrix4());
        influences.push([bone, weight]);
      }
      this.vertices.push({ index: i, x: p.x, y: p.y, z: p.z, influences });
    }
    if (!this.vertices.length) throw new Error('The rig has no weighted shoe vertices');
    this.world = new THREE.Matrix4();
  }

  minimumY() {
    const { mesh } = this;
    this.world.multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse);
    for (const [bone, matrix] of this.matrices) matrix.copy(this.world).multiply(mesh.skeleton.bones[bone].matrixWorld).multiply(mesh.skeleton.boneInverses[bone]);
    let minimum = Infinity;
    for (const { x, y, z, influences } of this.vertices) {
      let height = 0;
      for (const [bone, weight] of influences) {
        const e = this.matrices.get(bone).elements;
        height += weight * (e[1] * x + e[5] * y + e[9] * z + e[13]);
      }
      minimum = Math.min(minimum, height);
    }
    return minimum;
  }
}

