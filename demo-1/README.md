# Body / Field — Demo 01

A Three.js + WebXR experiment: a life-size human performs captured ballet jazz with matching music on a dark reflective floor in a black world. Choose from **five takes**, including three 29.52-second solos and two shorter performances. The human's surface is rendered as soft Gaussian-shaped particle dots.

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

### Palm / Combined scene

Choose **Scene demo → Palm / Combined · Force, lift & portal**, or open [the combined demo](http://localhost:3831/?scene=palm-combined). This adds all three interactions to the same **Ballet jazz · Basic 2** dancer:

- Wave a free hand to push the particles with the original motion-driven force.
- Put an upturned palm beneath her feet to carry her. Lift quickly and brake to throw her upward and sideways, with 2× wind flexibility and half-strength horizontal launch momentum.
- Put a face-down palm at her head and press down to squash her through the solid floor while the same particles rise at a visible exit to the side. Catch and throw her again after the transfer.

Native XR and webcam hands switch automatically by orientation and contact. A carrying hand is reserved for its gesture while a second free hand can still push particles; force stops during an active portal transfer. Portal handoff preserves the exit position and launch velocity. Tracking gaps cannot leave a stale head contact armed.

For mouse testing, choose **Mouse gesture**: **Wave · Push particles**, **Palm up · Lift & throw**, or **Palm down · Squash & portal**. For palm gestures, hold the left button at the dashed feet/head marker and drag. Both parameter panels and previews remain available, using the current Feather and Portal settings. The combined scene and mouse gesture are included in presets; the VR floor scene switch includes the combined demo. Trails continue during gestures even while the recorded pose is paused. `npm run test:combined` and `npm test -- tests/combined-scene.spec.js` cover ownership, throws, transfer handoff, automatic native input, GPU floor collisions and presets.

### Palm / Feather scene

Choose **Scene demo → Palm / Feather · Basic 2**, or open [the scene directly](http://localhost:3831/?scene=palm-feather). This scene uses the spinning **Ballet jazz · Basic 2** recording. The VR floor strip also has a scene switch.

Hold an open palm facing upward and line it up just under the dancer's feet from your viewpoint. The dancer remains at stage depth: the eye-to-palm ray sets her virtual support position. Connecting preserves her current position and full offset from your palm; she follows hand movement without recentering. Lift slowly to carry her. While supported, both horizontal root-motion axes are canceled, while the original poses, rotations, and vertical dance motion continue. Lift quickly and brake your hand to toss her upward: she stays in vertical contact during the lift, then launches along the recent upward-and-sideways lift direction when the palm decelerates sharply. Horizontal launch velocity is reduced to half strength after the speed cap, preserving upward launch strength, and continues through ascent. Native XR also includes forward/backward hand motion, while mouse and webcam throws follow their view plane. During descent the landing guide smoothly brakes radial travel while preserving tangential movement around the camera. Pulling the palm downward abruptly releases her with her own momentum instead of dragging her down. A dropping palm cannot recatch her while moving away faster than she falls. She resumes the recording's sideways movement in flight, while normal flight physics govern her travel. During descent, a gentle radial correction guides her toward the preferred camera range, then she eases onto the floor. An upturned palm can catch her on descent. Once connected, a wider tilt tolerance and 0.45-second tracking/pose grace prevent brief wobbles or finger-classifier flicker from dropping her. Recovering tracking keeps her where she waited and rebases the contact offset. Turning the palm away or losing tracking longer than that still releases her. Hovering VR floor controls blocks new catches while keeping an existing carry. Hand particle-pushing is disabled in this scene so carrying does not scatter the body.

On desktop, the existing mouse mode becomes **Mouse palm** in both hand scenes. **Hold the left mouse button** over the dashed **Hold + drag** marker to activate a simulated open palm; drag upward or sideways to carry and deform the dancer in Palm / Feather. A fast lift followed by a short pause tosses her, and a fast downward withdrawal releases her. In Palm / Portal, the marker starts above her head: hold there and drag down toward the floor to squash through the portal. The simulator supplies palm-up or palm-down automatically for the selected scene, using the same contact gates and physics as tracked hands. Releasing removes the simulated palm; the scene's normal grace period still applies. Choose **Orbit view** to adjust the camera. It never enables the webcam, and native XR takes over when entering VR. The mouse cursor labels its palm orientation; **Show palm debug** displays its contact and release decisions as Mouse input.

Native XR hands provide palm orientation and position. **Enable webcam hands** offers a desktop version using the mirrored image position and MediaPipe's estimated 3D palm orientation; webcam depth is projected at the dancer's depth rather than measured. Use HTTPS or localhost for camera access. Hardware tracking quality and gesture feel still need a physical Vision Pro/webcam trial.

**Palm / Feather parameters** contains catch width, catch height tolerance, palm-up threshold, carry tilt tolerance, horizontal follow smoothing, fast-lift threshold, minimum toss lift, toss braking threshold, toss strength, maximum launch speed, downward release threshold, minimum withdrawal speed, gravity, maximum descent speed, soft landing distance, and tracking/pose grace. Catch distances and speed thresholds are in virtual meters at stage depth. Toss strength defaults to 1.15× the recent peak lift velocity, including its horizontal direction, with combined 3D launch speed capped at 4 m/s, after at least 0.12 m of fast upward travel. Downward wobbles slower than 0.65 m/s do not release support. Gravity defaults to 2.7 m/s² and maximum descent speed to 0.72 m/s, with a soft approach near the floor. A higher braking threshold requires a sharper stop; a lower downward release threshold makes the palm release more readily (the acceleration must also exceed float gravity). These parameters are saved independently in this browser and included with named presets alongside the selected scene. Legacy presets open Body / Field. Switching back restores the previous field recording and its original interaction behavior.

**Preview toss** launches the dancer without hand tracking so you can tune the float. **Return dancer to floor** clears scene movement; **Reset scene parameters** restores its defaults. Scene physics continue while the recorded pose is paused. `npm run test:palm` checks anchoring, launch, catches, landing, projection, orientation, and paused-mixer behavior; `npm test -- tests/palm-scene.spec.js` checks controls, saved settings, and synthetic XR input through the renderer.

The arms add **secondary motion** over the mocap in this scene. A lightweight, flexible material bends behind movement through normal air. Wind flexibility drives a sustained opposing lag in any direction, while acceleration supplies a smaller transient response. This changes the pose without adding drag to the throw. Strong damping settles the arms without spring ringing. It responds to both the recorded body's movement and palm/toss motion, including while the pose is paused. The recorded articulation stays intact beneath this offset.

Tune **Arm inertia** (strength, with zero disabling the layer), **Arm spring speed** (recovery frequency), **Arm damping** (lower gives more bounce), and **Arm rotation limit** (maximum added angle). These controls save with the scene and presets. The shoulder rotations carry the elbows and hands with them; the mocap still supplies their articulation. The original rotations are restored before each mixer sample, and seeking, clip loops, tracking gaps, and scene changes rebase the motion so discontinuities cannot create false impulses. Both mesh and particle views use the same modified skeleton.

**Particle squash & sway** adds a separate spring deformation to surface and volume dots in Palm / Feather. Fast upward acceleration compresses the body and widens it slightly; sideways acceleration makes the upper body lag opposite the movement, with progressively less shear toward the feet. The world-space foot pivot and palm contact offset stay fixed. Softer springs and a larger bend range let the body curve behind its travel, while strong damping settles it without ringing when it stops. Trails emit from the deformed particle positions and continue their own free motion; the recorded skeleton and Mesh only view retain their normal shape.

Tune **Squash inertia**, **Sideways sway**, **Body spring speed**, **Body damping**, **Squash / stretch limit**, and **Top sway limit** in the scene parameters. Lower damping adds bounce; zero strength disables the corresponding effect. The body spring defaults to 1.4 Hz, damping to 1.4, and the squash/stretch limit to 12%, with a 0.38 m top bend limit and restrained squash. Arms use a 0.9 Hz spring, 1.4 damping and a 42° rotation limit. **Wind flexibility** defaults to 2× and adjusts how easily the body and arms bend through normal air. Zero removes the sustained wind response while preserving acceleration lag. The former extra air drag is disabled, including when loading old settings or presets, so flexibility does not change throw momentum or height; general main-dot Body drag uses the strongly damped response only in Feather. The live readout reports squash percentage and top sway in centimeters, and identifies when Mesh only is hiding the particle effect. These controls save with the scene and named presets independently of the existing general Body drag control. Seeking, changing scenes or clips, long frame gaps, and clip loops rebase the motion to avoid artificial impulses. The layer remains active when the recorded dance is paused, so palm movement still deforms the particles. `npm run test:palm` covers spring direction, rebound, limits and frame rates; browser tests check GPU surface/volume deformation, a fixed foot pivot, the paused toss preview, controls, and persistence.

The current defaults are **gravity 2.7 m/s²**, **maximum descent speed 0.72 m/s**, and **arm inertia 2×**. Browsers with cached original defaults adopt these values; explicitly tuned values and named presets keep their settings. **Reset scene parameters** applies the current defaults. Palm orientation uses the corrected winding from on-device testing, shared by native hands and webcam detection.

**Show palm debug** appears below the Palm / Feather scene selector. In VR, use **Debug off / Debug on** on the floor strip. The toggle is remembered in this browser and hides automatically outside the scene. The readout shows native-hand/camera status, each hand's tracked/open state, palm-up score and threshold, **Palm facing up**, **Palm up + contact**, whether it is carrying the dancer, horizontal/vertical gaps against the actual catch tolerances, upward speed, the captured carry offset, and the current rejection reason. Missing joints and unavailable orientation remain visible as failures rather than disappearing. Debugging never turns on the webcam automatically.

The blue ring marks the dancer's support target and catch width. A colored dot marks each palm projected to the dancer's depth, a line links it to the physical native palm, and an arrow shows its detected normal. **Red** means not ready, **amber** means palm up, and **green** means palm-up contact. Desktop has a text panel; VR has the same readout floating to the left of your view. A contact can still be blocked by an active floor control, toss cooldown, or a rising dancer; the reason explains which gate applies.

Both **Palm / Feather** and **Palm / Portal** include **Preferred camera distance** (4 m), **Camera distance tolerance** (±0.15 m), and **Landing range drift speed** (1.2 m/s). Range means horizontal floor distance from the current viewer. As the dancer descends, a bounded smooth correction guides her into that ring and maintains it on the floor. Sideways recorded movement remains; radial root travel cannot drive her out of range. Held palms and active squashing keep control of their positions. Native XR uses the physical 4 m preference. Desktop reserves enough floor-to-head space for the current camera and controls, so a narrow view may keep her farther away. Set preferred distance to zero to disable range correction. Settings save independently in each scene and in presets. `npm run test:range` verifies range convergence, bounded movement, camera changes, and framing.

## Shared controls

**Hand appearance · Global** defaults to **Mesh hands**, with a **Mesh opacity** slider from 0–100% starting at **10%**. **Particle hands** remains available from the same selector and the VR floor strip. **Hand particle generation** defaults to **0/s**, so moving hands leave no trails initially; increase the slider to emit trails with either mesh or particle hands. New trail dots retain 100% opacity and fade over 2.4 seconds. Cached appearance settings adopt mesh hands, 10% mesh opacity and zero generation once; later custom edits remain saved. These preferences save independently in this browser and remain in effect when switching scenes or applying dancer presets. They affect native XR hand visuals, including in the dancer's Mesh only view; webcam input still uses its screen-space cursors.

Particle hands use stable random samples over the actual skinned hand surface, so the palm and all five fingers articulate with the native joints. Dots default to **100% opacity**, with Gaussian edges and single-coverage blending. **Surface density**, **Dot size**, **Dot opacity**, and **Surface scatter** control the shape. Only the tracked hand surfaces are rendered: this input provides wrist and finger joints, with no elbow or shoulder skeleton.

With generation above zero, moving hands and fingers leave world-space afterimages. **Hand particle generation**, **Trail lifespan**, **Inherited motion**, **Trail dot size**, **Trail opacity**, and **Trail drag** tune them. Stationary hands do not emit, reacquisition does not create a burst, and old trails expire naturally after hand tracking loss. Switching rendering style or ending VR clears them. Generation is available in both styles. The pool is bounded at 24,000 particles for both hands together. **Reset hand appearance** restores mesh hands, 10% mesh opacity and zero generation along with the other global hand defaults. `npm run test:hands` verifies sampling, skinning, hand-only rendering, and trail behavior.

- **Motion capture**: choose one of five ballet jazz recordings from the dropdown at the top of the controls. On mobile, open **Adjust field** first. Each selection starts its matching music and motion at the beginning, preserving pause, speed, sound, and field settings. The current take continues while another loads; rapid selections use the last choice.
- **Push particles** (default): swipe the mouse through the dancer to carry particles in the movement direction. Faster movement transfers stronger force. Holding the cursor still, including with the mouse button down, applies no force. On touchscreens, drag a finger through the body.
- **Orbit view**: drag / touch to orbit; scroll / pinch to zoom. Camera input is enabled only in this mode. Orbit mode disables pointer forces.
- **Enable webcam hands** requests the front-facing camera. Move one or both open hands to stir the particles, pinch thumb and index finger for a smaller, stronger brush, or close a fist to release it. Stationary hands apply no force. The blue rings mirror your hands; a pinch turns its ring amber. **Disable webcam hands** stops the camera. Tracking also stops when the page is hidden or a VR session starts.
- The brush ring shows the force radius at the dancer's depth. On small screens, open **Adjust field** to reach the controls.
- Pause / Play, or Space when no control is focused. Pausing holds the recorded pose; water currents and particle inertia continue, so you can disturb and explore a stationary body.
- **Enable sound** starts the matching music. Pause and speed affect both music and motion. Open **Playback** for the position slider and **Restart dance & music**; on mobile, open **Adjust field** first. Sound starts muted to respect browser autoplay rules.
- **Surface & volume → Main dots placement** selects **Surface**, **Volume**, or **Surface + volume**. Each layer has its own **density**, from 0–80,000 dots (up to 160,000 together). Volume points are sampled inside the actual mesh and carry blended skeletal weights. Both layers share dot size, color, visibility, and Body drag. Placement and both densities save in presets; older presets retain their surface-only setup.
- **Surface & volume → Main dots visibility** fades the main body dots from 100% to 0%. At 0%, only the trailing particles appear; the animated body continues emitting them. Trail opacity is independent of this control.
- **Surface & volume → Body drag** adds inertia to the main dots, from 0–300%. Each dot has its own velocity, mass and spring to the animated body. Higher values resist changes in direction, carry momentum and overshoot slightly before settling; zero follows immediately. **Trail drag** separately slows emitted particles, and **Water drag** damps pushed main dots.
- **Particle trails → Particle body drag** adds a separate 0–100% lag for the particle trails behind the main dots. Both body drag controls can be used together and are saved in presets.
- **Particle trails → Particle size** adjusts the trailing dots from 0.1×–3×, independently of **Surface & volume → Dot size**. The default is 1×.
- **Particle trails → Opacity over life** shapes how particles dim over their lifespan. Click the graph to add any number of points, drag to change age/opacity, and double-click a point to remove it. Arrow keys edit a focused point; Delete removes it. The smooth curve supports fades, plateaus and rebrightening; the first/last values extend to birth/death if you move or remove endpoints. With no points, opacity stays at 100% until expiry. **Reset curve** restores the built-in Main-1 fade. Changes affect live particles immediately; **Lifespan** still controls expiry. Curves save/update in presets, and older presets use the default curve.
- **Settings preset** restores a saved setup. **New preset** lets you name and save the current settings; **Update preset** replaces the selected saved setup with your current settings. Presets include all particle/body/water/pointer sliders, color, motion capture, speed, interaction mode, and grid visibility. They stay in this browser's local storage across reloads; select one to apply it. **Set as default** makes the selected saved preset load automatically on startup. To restore the original startup setup, select **Default settings** and set it as default. The startup default is marked in the dropdown. Playback position, play/pause, sound, camera position, and permission-based hand tracking are session controls. **Default settings** restores the initial setup.
- **Re-form body** puts particles back on the current pose and clears their velocities, preserving the parameters. **Reset water** also restores the fluid parameters to their defaults.
- **Mesh only** toggles a debug view of the original animated ballerina with its materials and lighting. The dancer's particle renderers and GPU simulations are bypassed while active. Playback, motion selection, hand appearance, camera controls, and the reflective ground still work. Switching back re-forms particles at the current pose and clears old trails.
- **Grid · G** or the **G** key toggles the ground grid (off by default). Major squares are 1 meter, with quarter-meter subdivisions and colored X/Z axes at the world origin. The grid and floor stay fixed in world space. The shortcut ignores form input and modifier shortcuts.
- **Floor shading** adjusts **Floor brightness** (0–200%), **Reflection strength** (0–200%), **Reflection softness** (0–4 pixels), and **Edge fade** (0–200%). Higher edge fade makes the lit floor smaller; zero removes distance fading. Zero reflection strength skips the reflection render pass. **Reset floor** restores the original appearance. These controls save and update with presets; older presets use the built-in floor defaults.
- **Particle shading** provides independent **Main dots** and **Trail particles** controls for **Brightness** (0–300%), **Glow** (0–200%), **Glow spread** (1–6×), and **Edge softness** (0–100%). Glow adds a soft halo around the original dot core; spread controls its width. Softness ranges from crisp points to diffuse dots. Glow follows the layer's visibility and trail opacity curve, disappears at expiry, and appears in floor reflections. Main shading applies to both surface and volume dots. Glow defaults to zero to preserve Main-1's appearance. **Reset particle shading** restores both layers. All eight sliders save/update with presets; older presets use the built-in shading defaults. Halos are rendered in the point shaders without an extra bloom pass; large halos increase pixel fill work.
- Reset view restores the initial camera angle and distance. The desktop camera and orbit target stay fixed during playback, seeking, and take changes. Automatic following is disabled; enable **Orbit view** to move or zoom the camera. Headset pose tracking remains active in VR.
- Shoe soles are aligned with the fixed world floor on planted frames. The converter adjusts root height for the ballerina's proportions using the actual skinned shoes, while source-foot airborne intervals preserve jumps. Rotations, lateral travel, turns, music timing, and the camera remain unchanged. `npm run test:ground` checks all five takes, including frames between recorded samples.
- On a compatible headset, select **Enter VR**. Controller triggers pause / resume the dance. The dancer is life size, about 2.3 meters in front of the viewer, with feet at floor level.

## Fluid parameters

Surface particles follow the current dancer pose with persistent disturbance velocities. A separate pool emits free-moving particles from the moving surface. The controls update immediately; lifespan is assigned when a particle is born:

The built-in defaults match the saved **Main-1** preset, including **Ballet jazz · Basic 2**, the custom opacity curve, **34% main-dot visibility** and **8,000 body dots**. These apply in a fresh browser without saved presets.

The default trails linger at the dancer's previous positions, producing a short fading wake: **Lifespan 2.6 s**, **Emission rate 47,000/s**, **Inherited motion 0.35×**, **Particle body drag 4%**, and **Trail drag 2.4**. Trail dots are smaller and dimmer than the body, shrink and fade with age, and emit only where the surface moves faster than 0.08 m/s. Increasing **Inherited motion** adds drifting momentum when desired. Surface dynamics default to **Inertia 1.6×**, **Water drag 9**, **Return to body 8**, and **Current strength 0**. **Reset water** restores these defaults and clears the trails.

Trail performance adapts automatically. Only potentially live slots are drawn, including in the ground reflection. Settled particles skip motion calculations, and a fully settled trail updates only new births; paused settled trails use no simulation passes. Opacity and expiry use a separate clock, so sleeping particles retain their lifespan and editable fade curve. Brushes and currents wake them immediately. Motion sleeps below 0.5 mm/s only when the remaining drift is also below 0.1 mm; zero-drag coasting stays active.

| Parameter | Effect |
| --- | --- |
| Lifespan | Maximum time before an emitted particle disappears. Each birth gets 75–100% of this value; its opacity follows the editable curve over that life. |
| Emission rate | Potential births per second, up to 100,000/s, from moving surface locations. Zero stops new births while existing particles fade. |
| Inherited motion | Multiplier for the actual surface velocity captured at birth. Zero leaves particles at their birth locations until another force acts. |
| Trail drag | Resistance slowing emitted particles. Zero preserves their momentum when no other forces act. |
| Body drag | Main-dot inertia, from 0–300%. Higher values soften the body springs and retain momentum through direction changes and stops, with damped overshoot. Zero follows immediately. |
| Particle body drag | Additional lag of the trail source behind the main dots, from 0–100%. Zero emits directly from the dots; 100% uses a 0.5-second exponential response. |
| Inertia | Relative particle mass for mouse, hand, and current disturbances; also controls emitted momentum retention under drag. |
| Water drag | Resistance that dissipates velocity. Zero permits coasting without resistance. |
| Return to body | Spring strength returning disturbed surface particles to the current body pose. Zero releases the tether, including body-follow advection. |
| Current strength | Force from the swirling water flow. Zero removes ambient flow. |
| Eddy scale | Width of the eddies in world meters; larger values create broader currents. |
| Current speed | How quickly the flow pattern evolves. Zero makes the current steady. |
| Motion strength | Velocity-to-force gain shared by mouse, touch, webcam hands, and native XR hands. Defaults to 80, adjustable from 0–200. Zero disables their forces. |
| Brush radius | Radius in world meters. Pinching focuses a hand brush to 55% of this radius and increases its gain by 1.8 times. |

Mouse, touch, and webcam hand forces use swept cylinders through the view plane, so a fast stroke can affect particles along its entire path across the body depth. Input samples supply the force direction and velocity; camera motion does not create a force. A short velocity filter suppresses jitter, with a hard idle cutoff (90 ms for mouse/touch, 160 ms for webcam results). First contact and reacquisition establish a baseline without an impulse. Displaced particles retain velocity after the pointer leaves, then lose energy through water drag and spring back toward the body. Parameter ranges, speed limits, and a 2.5-meter displacement bound keep extreme settings finite.

This is a **fluid-inspired particle dynamics simulation** with damped springs and a smooth divergence-free current. It does not solve particle pressure, neighbor collisions, or incompressible Navier–Stokes flow.

## Hand tracking

The camera is requested only after pressing **Enable webcam hands**, with audio disabled. MediaPipe Hand Landmarker runs in a dedicated worker, capped at 25 submitted frames per second with at most one frame in flight. Video stays on the device: it is not recorded or uploaded. The pinned runtime, WebAssembly files, and trained model are bundled locally, so enabling hands does not fetch a model from a third-party CDN. Browser camera permission and a secure context (`localhost` or HTTPS) are required.

For **Apple Vision Pro**, open the HTTPS site in Safari, select **Enter VR**, and allow hand tracking when asked. **Move one or both open hands to push particles from a distance, like moving a mouse. No pinch is needed.** Hold a hand in front of you and move it across the dancer in your view. The line from your viewpoint through an extended hand point determines the brush location at the dancer's depth. Holding still applies no force; close a fist to release. Pinching remains an optional smaller, stronger brush. The webcam button is a separate desktop option.

A compact **Play/Pause + Animation** strip sits on the floor between you and the dancer in VR. Look down at a control and pinch to select it; a controller's pointing ray and trigger work too. The Animation menu offers the same five takes as the desktop selector. Selection keeps music and motion synchronized and preserves pause/speed/field settings. The current take continues while another loads; a failed load leaves it running and the floor strip offers a retry. Pinching floor controls temporarily suppresses particle brushes so a selection does not disturb the dancer. Controls stay fixed on the floor and hide when VR ends. Controller triggers outside the strip retain the playback shortcut.

The hand point extends the wrist-to-middle-knuckle direction toward the outer end of the hand. It follows the hand's position and orientation rather than an individual fingertip, so finger articulation alone does not shift the brush. White particle hands are the default, sampling the locally bundled hand surfaces and following the native 25-joint skeleton at **100% opacity**. **Hand appearance** or the VR hand-style button switches back to the original 5% mesh. Overlapping surfaces and crossed hands blend only once per pixel, so opacity does not accumulate, including in floor reflections. Hands remain visible for stationary hands, pinches, and closed fists, including in the dancer's Mesh only mode, and hide on tracking loss or leaving VR. No pointer circles, center dots, or hand-count text are displayed in VR.

XR hands use a radius multiplier of √3 for **3× the original circular coverage area**. This widens influence over both body dots and trails; the number of particles reached depends on their distribution. The Brush radius control still sets the base radius, and pinching retains its relative focus. Push strength uses movement across the headset view at a fixed reference depth: the same visible swipe over the same time supplies the same force whether the hand is close or farther away. Faster visible swipes still transfer more force. This replaces the physical-speed scaling, which made farther hands stronger for matching visible swipes. Moving a hand directly toward the headset changes aim without adding lateral push.

The session requests optional native hand tracking. The brush projects hand joints into a fixed screen reference plane. The GPU projects **each body/trail particle** into that same plane for brush coverage and falloff, then scales the applied world movement by particle depth so its visible movement stays uniform. Speed/displacement limits and trail coasting/sleep use the same screen measure. The model's position and depth do not determine the input plane. Both hand samples use the current headset view, so head movement alone cannot generate hand force. New/recovered hands start without an impulse. Neither joint-based pinches nor Vision Pro gaze-and-pinch inputs trigger the controller playback shortcut. Full hand-tracking permission is required for open-hand movement; gaze-and-pinch alone does not expose open hands. See [WebKit's input documentation](https://webkit.org/blog/15162/introducing-natural-input-for-webxr-in-apple-vision-pro/). `npm run test:xr` checks the input mapping; browser GPU readback tests compare visible particle movement, coverage, limits and trail coasting at multiple model depths. Physical headset hand tracking has not been tested on hardware.

To restore/update the checked-in hand runtime from the pinned npm package and the versioned model:

```sh
npm run prepare:hands
```

See [hand tracking sources](credits/HAND-TRACKING.md). Browser checks use a prerecorded two-hand image as a synthetic camera stream to exercise the actual local inference model; a live person's tracking quality still depends on their camera and lighting.

## WebXR over the network

WebXR requires a secure context. Desktop `localhost` works for development. For a headset connecting over Wi-Fi, run:

```sh
npm run dev -- --mode https
```

Open the printed **HTTPS network URL** in the headset's WebXR-capable browser. This uses a development certificate; the browser must trust/accept it before WebXR can be available. Use a trusted HTTPS host or certificate if the headset does not accept development certificates. Connect the headset and computer to a reachable network. The app shows the Enter VR button when immersive VR is supported.

## How it works

- A bundled, anatomically detailed ballerina supplies the body, realistic skin colors, ballet bun, fitted rose leotard, layered tutu, tights, and slippers. No runtime model CDN or account is needed.
- `src/dance.js` plays the **AIST++ ballet jazz take `gJB_sFM_cAll_d07_mJB5_ch06`** through `THREE.AnimationMixer`: 1,771 frames at 60 Hz, lasting **29.5167 seconds**. It ties for longest among all 41 ballet jazz takes in the current official release. These are recorded performances reconstructed from multiple camera views. Before retargeting, `scripts/stabilize-motion.mjs` repairs short rotation outliers and reconstruction flips, then applies centered quaternion/root-translation smoothing (35 ms Gaussian sigma). This removes high-frequency capture jitter without adding playback delay; timestamps and music alignment stay unchanged. Original source recordings remain in the cache. `src/playback.js` drives the pose from the matching `mJB5` audio clock, preserving synchronization through pause, speed, seeking, restart, and looping. There are no procedural dance layers or extra seam blends.
- `src/particles.js` samples triangles in proportion to their area, preserving UVs, interpolated skin/costume vertex colors, and skeletal weights. The sampled surface locations are moving targets for the fluid simulation, keeping each particle associated with the same part of the dancer.
- `src/volume.js` samples enclosed spans between mesh intersections, interpolates skeletal weights between their boundaries, and preserves boundary UVs/colors for interior dots. `npm run prepare:volume` bakes 80,000 samples into `public/models/ballerina-volume.bin`; `npm run test:volume` verifies actual interiors, gaps between disconnected shapes, bone weights, and binary round-tripping. Surface and volume share a GPU simulation and use separate draw ranges, so density changes preserve the point samples. Trails emit from the selected placement, with matching UVs/colors in each mode.
- `src/fluid.js` skins those targets into a floating-point texture, then updates four persistent GPU fields with `GPUComputationRenderer`: body-follow positions and velocities, visible positions, and disturbance velocities. Body drag uses a damped spring with per-dot mass and persistent momentum; at zero it follows the current pose immediately. Springs, water resistance, mouse/hand forces, and currents also act on disturbance offsets. Semi-implicit integration runs at a fixed 120 Hz, with at most six substeps per frame. Water resistance uses exponential decay. The visible points read simulated positions without CPU readback.
- `src/trails.js` maintains an independent pool of 400,000 particles, supporting 100,000 births per second at the maximum four-second lifespan. Births sample actual simulated surface positions and velocities, including dancer motion and interaction disturbances. Emitted particles inherit that velocity, drift without a body tether, respond to currents and motion brushes, and follow an editable opacity curve over their assigned lifespans. A 256-sample GPU texture applies the smooth curve to live particles without resetting their ages. Births are distributed across each frame to avoid bursts. The rate and lifetime limits keep the pool bounded. Pausing stops births while existing trails keep drifting and fading; re-forming, seeking, changing takes, and looping clear the pool to prevent jumps from creating false velocities. Trails share the surface color and appear in the ground reflection. GPU readback is only used by the optional `measureTrails()` diagnostics.
- `src/fluid-controls.js` defines the live controls, parameter ranges, resets, and mobile settings drawer. The simulation uses floating-point render targets; if unavailable, the app displays the original animated particle surface and disables the unsupported fluid sliders.
- The grid is evaluated from the ground fragment's world X/Z coordinates, with derivative-based antialiasing; it is not a screen overlay or attached to the dancer.
- `src/ground.js` creates the reflective floor with Three.js `Reflector`, a slightly softened reflection, grazing-angle reflectivity, and a subtle surface tint that fades into the black background. The reflection uses the current camera (including the individual XR eye), not a saved image. Physical headset reflection rendering still needs hardware verification.
- Each dot uses a soft Gaussian opacity profile. Size, density, color, and camera position all affect the actual 3D rendering.
- `src/main.js` uses the Three.js XR animation loop, stereo cameras, a floor-relative reference space, and a separate viewer origin. A polished charcoal ground plane sits at world floor level, with a live planar reflection of the simulated particles. Its capped 1024-pixel reflection buffer keeps the extra render pass bounded; reflected dots use the reflection pass's pixel dimensions. The camera framing includes the ground, and desktop orbit stays above it. No sky, lamps, or surrounding geometry are rendered.

This is a **Gaussian-splat-inspired particle renderer**, not a trained 3D Gaussian Splatting reconstruction: dots are camera-facing point sprites, not anisotropic captured splats. The model remains fully animated and inspectable from all sides.

## Asset credits

The active motion is `public/animations/ballet-jazz.json`, adapted from **AIST++**, copyright Google LLC, CC BY 4.0. Matching music and reference video come from the **AIST Dance Video Database**, whose separate terms permit academic research and require prior permission for other uses or redistribution. This is a local trial; the audio and source cache are git-ignored. **Do not publish the build with AIST music without appropriate permission.** See [source, citations, selection, and rights](credits/AIST.md) and [recorded hashes/ranking](credits/AIST-selection.json).

To download and regenerate the active motion and local audio (Python 3 + numpy and ffmpeg required):

```sh
npm run prepare:aist
```

The earlier CMU animation remains in `public/animations/ballet.json` for reference; it is not the active clip.

`public/models/ballerina.glb` is the active dancer: a customized CC0 MakeHuman/Innerscene human with an authored ballet costume and hair, exported as one skinned mesh. White particles are selected by default; the Natural swatch restores skin and costume colors. The editable Blender source is `assets/ballerina.blend`, and `scripts/prepare-ballerina.py` rebuilds it from the saved source assets. Both motion converters target this rig. See [model sources and modifications](credits/BALLERINA.md). This is an anatomically realistic character, not a scan of a particular dancer.

The previous `public/models/dancer.glb`, retained as an unused reference, is the Michelle model from the [Three.js examples](https://github.com/mrdoob/three.js/blob/dev/examples/models/gltf/Michelle.glb), credited by the [official skinning example](https://threejs.org/examples/webgpu_skinning.html) to Mixamo. The original asset is included with its embedded textures and animations; it is no longer loaded by the demo. Its bundled Samba animation is not played. Original asset rights belong to their respective creators; the Three.js package license does not grant separate asset rights.

`public/animations/ballet.json` contains six recordings from the **Carnegie Mellon University Graphics Lab Motion Capture Database**, retargeted to the ballerina. Bruce Hahne converted the original recordings to MotionBuilder-compatible BVH; the files are fetched from the [CMU BVH mirror pinned at commit 09a07f5](https://github.com/una-dinosauria/cmu-mocap/tree/09a07f54f3bbb58797325f009282d0b2048a2871/data/005).

CMU classifies Subject 05 as **modern dance**; these particular takes contain the named ballet movements listed in its [motion index](https://github.com/una-dinosauria/cmu-mocap/blob/09a07f54f3bbb58797325f009282d0b2048a2871/cmu-mocap-index-text.txt). This is an edited suite of ballet movements from six takes, rather than one continuous classical ballet performance.

| Take | Recorded movement | Duration |
| --- | --- | --- |
| 05_02 | Expressive arms, pirouette | 9.35 s |
| 05_04 | Sideways arabesque, folding arms, back bend | 9.98 s |
| 05_07 | Small jetés, attitude/arabesque, pirouette | 9.92 s |
| 05_09 | Glissade devant/derrière, attitude/arabesque | 9.52 s |
| 05_12 | Arms held high, pointe tendue à terre, upper-body rotation | 11.27 s |
| 05_18 | Attitude/arabesque, jeté en tournant, back bend | 15.23 s |

The generated JSON stores each source URL, SHA-256, recorded duration, and timeline position. The conversion's added calibration T-poses are removed before playback. Captured root translation, jumps, and turns are preserved; each take's initial position and heading are aligned for presentation. The CMU skeleton does not contain individual finger capture, so finger joints keep the model's rest pose.

To regenerate and validate the retargeted clip:

```sh
npm run prepare:mocap
```

`scripts/prepare-mocap.mjs` downloads the pinned BVH recordings, corrects the source/target bone axes, scales hip translation to the character's proportions, preserves the character's bone lengths, and exports 60 Hz local animation tracks. It validates transferred rotations and hip positions at six points in each take. The browser loads the resulting local JSON without requesting third-party animation assets.

**CMU acknowledgment:** The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.

The source usage statement and BVH conversion notes are preserved in `credits/CMU-READMEFIRST.txt`.

Three.js is MIT-licensed. The interface uses Google Fonts (DM Sans and IBM Plex Mono); sans-serif and monospace fallbacks keep the app usable offline after installation. The dancer and all rendering code are local.

## Verification

The AIST++ converter validates limb directions on every stabilized frame and serialized animation replay at six points. `npm run test:motion` checks noise suppression, reconstruction-flip repair, rotation wrapping, unchanged timing, and all five delivered clips. Per-take provenance records include before/after rotation-step and angular-acceleration measurements. Browser checks cover the active clip and audio loading, pause/resume, speed, seeking, restart, the native audio loop boundary, mobile controls, blocked autoplay recovery, and missing-audio fallback. Viewport checks verify the G/button toggle, form-focus guards, fixed camera and ground across motion travel and take changes, manual orbiting, and frozen camera damping after returning to particle mode. Hand/mouse checks verify stationary hover, speed-dependent directional force, two-hand model inference, pinch/fist mapping, tracking loss, denied camera permission, and canceled camera requests. GPU readback checks verify inherited birth velocity, coasting after pause, age-based fading and expiry, zero emission, trail drag, pool resets, and an undelayed body pose. They also cover motion impulses, persistent momentum, inertia response, drag, spring recovery, currents on a paused pose, disabled pointer force, and all 80,000 surface particles at parameter limits. The production build and desktop/mobile browser rendering were checked. An immersive session requires a physical WebXR headset and has not been tested on hardware.


Run the browser checks with:

```sh
npm test
```

The test configuration uses the installed Google Chrome browser and starts the local server when needed. On-demand `window.__bodyField.measureFluid()` is available for read-only diagnostics; production rendering does not read simulation textures back to the CPU.

## Palm / Portal · Fluid squash

Choose **Scene demo → Palm / Portal · Fluid squash**, or open `/?scene=palm-portal`. This separate demo uses the same **Ballet jazz · Basic 2** clip as Palm / Feather. The VR floor scene button cycles Field → Feather → Portal.

The dancer follows the recording’s horizontal floor travel until compression starts. Touching her head alone does not lock her in place. Hold an open hand **palm facing down** over her head, aligned from your viewpoint. Press toward the floor: her particle body compresses, spreads, and splashes in response to the downward speed. Her source position locks during compression. At the same time, the matching animated dancer rises head-first from a randomly selected floor portal to the side, within the camera view. Downward press speed becomes upward exit speed one-to-one in stage-space meters per second (tracking speed is bounded at 6 m/s). At full transfer, the exit continues upward with the final measured press velocity, then gravity brings her down with a soft landing. Each particle belongs to one side, and both sides use the same running skeleton and music clock. This is a spring-based particle effect, rather than a full fluid solver.

Particles collide with the solid world floor; portal transfers move directly between sides without visible streaks across the room. Tracking loss or turning the palm away holds the current squash. Resume with a face-down palm at the current height. After a complete press and a short settling period, the exit becomes the next dancer location and horizontal mocap travel resumes there, including while she is airborne. The launch stays continuous through this handoff. Raise your hand to her head and press again. The placement gate reserves space for the dancer’s full height and the desktop control panel; if no exit fits, widen the view.

**Preview squash & portal** runs the whole interaction without a camera, including while dance playback is paused. **Reset portal scene** returns to the center. Palm threshold, contact width/tolerance, impact splash, fluid spread, and rise height have separate browser storage and named-preset support. Rise height defaults to 4.8 m of additional lift above the floor and acts as a soft target. The original fast launch and splash speeds are preserved; upward drag builds gently across 90% of the rise for the dancer and emitted particles, then levels off instead of growing sharply above the target. Fast launches can overshoot the selected height before descending. At the default settings, a 6 m/s launch peaks around 4.68 m with peak deceleration below 5 m/s². The same response applies to portal exits in the Combined scene. Descent uses the existing gravity and fall-speed controls. **Show palm debug** reports the actual palm-down and contact gates in desktop and VR. Emitted particle trails work alongside the main dots, with the usual emission, size, lifespan, opacity, momentum, and drag controls. They also emit during squash, exit flight, and the preview when the dance is paused and main dots are hidden. Emitted particles collide with the floor, and portal transfers do not create streaks between the two locations.

Run `npm run test:portal` for gesture and placement checks. `tests/portal-scene.spec.js` checks GPU floor collision, partition between portals, native XR gesture input, repeated handoff, and independent presets. Browser tests simulate tracked joints; physical webcam and headset behavior need device validation.
