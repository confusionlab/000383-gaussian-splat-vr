# Body / Field — Demo 01

A Three.js + WebXR experiment: a life-size human performs a looping modern groove in a completely black world. The human's surface is rendered as soft Gaussian-shaped particle dots.

## Run locally

Requires Node.js 20.19+ or 22.12+.

```sh
cd demo-1
npm install
npm run dev
```

Open **http://localhost:3831**. All project code, assets, and dependencies are contained in this folder.

```sh
npm run build    # production bundle in dist/
npm run preview  # serve the production build
```

## Controls

- Drag / touch to orbit; scroll / pinch to zoom.
- Pause / Play, or Space when no control is focused.
- Change dance speed, dot size, point density (8,000–80,000), and color.
- Reset view restores the initial camera.
- On a compatible headset, select **Enter VR**. Controller triggers pause / resume the dance. The dancer is life size, about 2.3 meters in front of the viewer, with feet at floor level.

## WebXR over the network

WebXR requires a secure context. Desktop `localhost` works for development. For a headset connecting over Wi-Fi, run:

```sh
npm run dev -- --mode https
```

Open the printed **HTTPS network URL** in the headset's WebXR-capable browser. This uses a development certificate; the browser must trust/accept it before WebXR can be available. Use a trusted HTTPS host or certificate if the headset does not accept development certificates. Connect the headset and computer to a reachable network. The app checks immersive VR support and explains when VR is unavailable.

## How it works

- A bundled, rigged glTF human model supplies the body and skin texture. No runtime model CDN or account is needed.
- `src/dance.js` authors a repeating 16-beat, 108 BPM modern groove: body isolations, alternating side steps, heel lifts, arm sweeps, and wrist motion. Two-bone inverse kinematics preserve limb lengths. The model's bundled Samba animation is not used.
- `src/particles.js` samples triangles in proportion to their area, interpolates UVs and skeletal weights, and skins the sampled surface points on the GPU. Seeded sampling keeps dots attached to the same part of the body as it dances.
- Each dot uses a soft Gaussian opacity profile. Size, density, color, and camera position all affect the actual 3D rendering.
- `src/main.js` uses the Three.js XR animation loop, stereo cameras, a floor-relative reference space, and a separate viewer origin. No floor, sky, lights, or surrounding geometry are rendered.

This is a **Gaussian-splat-inspired particle renderer**, not a trained 3D Gaussian Splatting reconstruction: dots are camera-facing point sprites, not anisotropic captured splats. The model remains fully animated and inspectable from all sides.

## Asset credits

`public/models/dancer.glb` is the Michelle model from the [Three.js examples](https://github.com/mrdoob/three.js/blob/dev/examples/models/gltf/Michelle.glb), credited by the [official skinning example](https://threejs.org/examples/webgpu_skinning.html) to Mixamo. The original asset is included with its embedded textures and animations; only the rig and texture are used here. Original asset rights belong to their respective creators; the Three.js package license does not grant separate asset rights.

Three.js is MIT-licensed. The interface uses Google Fonts (DM Sans and IBM Plex Mono); sans-serif and monospace fallbacks keep the app usable offline after installation. The dancer and all rendering code are local.

## Verification

The production build and desktop/mobile browser rendering were checked, including skeletal motion, pause/resume, speed, particle size/density/color, camera reset, model loading, and browser errors. An immersive session requires a physical WebXR headset and has not been tested on hardware.
