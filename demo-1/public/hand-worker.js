/* MediaPipe runs off the render thread. All scripts, WASM and model are local. */
let detector;
self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      importScripts(`${data.base}vendor/mediapipe/vision_bundle.js`);
      const files = await Vision.FilesetResolver.forVisionTasks(`${data.base}vendor/mediapipe/wasm`);
      detector = await Vision.HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: `${data.base}models/hand_landmarker.task`, delegate: 'CPU' },
        runningMode: 'VIDEO', numHands: 2,
        minHandDetectionConfidence: 0.6, minHandPresenceConfidence: 0.6, minTrackingConfidence: 0.6,
      });
      self.postMessage({ type: 'ready' });
    } else if (data.type === 'frame') {
      try {
        const result = detector.detectForVideo(data.frame, data.time);
        self.postMessage({ type: 'hands', landmarks: result.landmarks, worldLandmarks: result.worldLandmarks,
          handedness: result.handedness, time: data.time });
      } finally { data.frame.close(); }
    }
  } catch (error) {
    self.postMessage({ type: 'error', message: error.message || String(error) });
  }
};
