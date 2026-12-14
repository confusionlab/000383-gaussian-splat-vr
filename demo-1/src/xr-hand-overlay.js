import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HandParticleField, normalizeHandParameters } from './hand-particles.js';

// The bundled generic-hand skeleton has 25 independent, reference-space bones,
// matching XRHand. Keep rendering independent of the gesture/force classifier:
// a stationary hand, pinch, or closed fist must still have a visible model.
export class XRHandOverlay {
  constructor(parent, path = `${import.meta.env.BASE_URL}models/xr-hands/`) {
    this.path = path;
    this.root = new THREE.Group();
    this.root.name = 'Tracked hand overlays';
    parent.add(this.root);
    this.models = new Map();
    this.parameters = normalizeHandParameters();
    this.particles = new HandParticleField(parent, this.parameters);
    this.material = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: this.parameters.meshOpacity / 100,
      depthWrite: false, depthTest: false, toneMapped: false,
      // Both hands share one stencil bit. Blend the white overlay once per
      // pixel, regardless of overlapping fingers, surfaces, or crossed hands.
      stencilWrite: true, stencilRef: 1, stencilWriteMask: 1, stencilFuncMask: 1,
      stencilFunc: THREE.NotEqualStencilFunc, stencilFail: THREE.KeepStencilOp,
      stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.ReplaceStencilOp,
    });
    this.loading = null;
    this.error = null;
    this.matrix = new THREE.Matrix4();
  }

  load() {
    if (this.loading) return this.loading;
    const loader = new GLTFLoader().setPath(this.path);
    this.error = null;
    this.loading = Promise.all(['left', 'right'].map(async handedness => {
      if (this.models.has(handedness)) return;
      const { scene } = await loader.loadAsync(`${handedness}.glb`);
      const bones = [], meshes = [];
      const originalMaterials = new Set();
      scene.traverse(object => {
        if (object.isBone) bones.push(object);
        if (!object.isMesh) return;
        meshes.push(object);
        originalMaterials.add(object.material);
        object.material = this.material;
        object.frustumCulled = false;
        object.castShadow = object.receiveShadow = false;
        object.renderOrder = 1000;
      });
      originalMaterials.forEach(material => material.dispose());
      scene.name = `${handedness} hand overlay`;
      scene.visible = false;
      this.root.add(scene);
      scene.updateWorldMatrix(true, true);
      this.models.set(handedness, { scene, bones, meshes });
      const skin = meshes.find(mesh => mesh.isSkinnedMesh);
      if (skin) this.particles.addHand(handedness, skin);
    })).catch(error => {
      this.error = error.message;
      this.loading = null;
      console.warn('XR hand overlay:', error);
    });
    return this.loading;
  }

  clear() {
    for (const { scene } of this.models.values()) scene.visible = false;
    this.particles.clear();
    this.lastTime = undefined;
  }

  setParameters(parameters) {
    this.parameters = normalizeHandParameters({ ...this.parameters, ...parameters });
    this.material.opacity = this.parameters.meshOpacity / 100;
    this.material.visible = this.parameters.meshOpacity > 0;
    this.particles.setParameters(this.parameters);
  }

  update(frame, referenceSpace, now = performance.now()) {
    for (const { scene } of this.models.values()) scene.visible = false;
    if (!frame || !referenceSpace || frame.session.visibilityState !== 'visible'
      || !frame.getViewerPose(referenceSpace)) { this.clear(); return; }
    const dt = this.lastTime === undefined ? 0 : Math.max(0, (now - this.lastTime) / 1000);
    this.lastTime = now;
    const seen = new Set(), trackedSides = new Set();
    for (const source of frame.session.inputSources) {
      const model = this.models.get(source.handedness);
      if (!source.hand || !model || seen.has(source.handedness)) continue;
      seen.add(source.handedness);
      let tracked = true;
      for (const bone of model.bones) {
        const space = source.hand.get(bone.name);
        const pose = space && frame.getJointPose(space, referenceSpace);
        if (!pose) { tracked = false; break; }
        this.matrix.fromArray(pose.transform.matrix).decompose(bone.position, bone.quaternion, bone.scale);
      }
      // Never leave stale fingers floating when a joint or hand loses tracking.
      model.scene.visible = tracked;
      model.meshes.forEach(mesh => { mesh.visible = this.parameters.style === 'mesh'; });
      if (tracked) {
        model.scene.updateWorldMatrix(true, true);
        // Refresh SkinnedMesh bindMatrixInverse even when particle generation
        // is off, so mesh hands stay aligned with the viewer dolly.
        model.meshes.forEach(mesh => mesh.updateMatrixWorld(true));
        trackedSides.add(source.handedness);
      }
    }
    this.particles.update(trackedSides, now / 1000, dt);
  }

  getState() {
    return {
      loaded: this.models.size === 2, opacity: this.material.opacity,
      color: `#${this.material.color.getHexString()}`, error: this.error,
      style: this.parameters.style, parameters: { ...this.parameters }, particles: this.particles.getState(),
      hands: [...this.models].map(([handedness, { scene, bones }]) => ({
        handedness, visible: scene.visible, joints: bones.length,
      })),
    };
  }
}
