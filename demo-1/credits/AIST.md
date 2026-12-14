# Ballet jazz motion and music

The local demo defaults to **gJB_sFM_cAll_d07_mJB5_ch06**, one continuous
**1,771-frame / 29.5167-second** ballet jazz performance at 60 Hz. Its music is
**mJB5**, from the **AIST Dance Video Database (AIST Dance DB)**.

The **Motion capture** dropdown offers five distinct recordings:

- **Solo 1 · 29.5s** — `gJB_sFM_cAll_d07_mJB5_ch06`, music `mJB5`.
- **Solo 2 · 29.5s** — `gJB_sFM_cAll_d08_mJB5_ch13`, music `mJB5`.
- **Solo 3 · 29.5s** — `gJB_sFM_cAll_d09_mJB5_ch20`, music `mJB5`.
- **Basic 1 · 12s** — `gJB_sBM_cAll_d07_mJB0_ch01`, music `mJB0`.
- **Basic 2 · 10.7s** — `gJB_sBM_cAll_d08_mJB1_ch01`, music `mJB1`.

The solos feature three different performers, each with their own choreography.
The basic takes add shorter routines with different music. Source IDs and labels
are configured in `scripts/aist-clips.json`; the generated runtime manifest is
`public/animations/catalog.json`. Each added take has its own
`credits/AIST-<sequence-id>.json` provenance record.

## Selection and source files

`scripts/download-aist.py` scans every real `motions/gJB_*.pkl` in Google's
[official v1.0 release](https://github.com/google/aistplusplus_dataset/releases/tag/v1.0),
excluding the supplied `ignore_list.txt`. The current release contains 41 ballet
jazz motion files; four tie for the greatest frame count. The selected take is
the first of those four in alphabetical order. This is the longest in that
downloadable release, rather than a claim about unreleased/missing recordings
in the original 1,408-sequence dataset description.

- Motion: https://github.com/google/aistplusplus_dataset/releases/download/v1.0/motions.zip
- Selected member: `motions/gJB_sFM_cAll_d07_mJB5_ch06.pkl`
- Music: https://aistdancedb.ongaaccel.jp/v1.0.0/audio/wav/mJB5.wav
- Reference video: https://aistdancedb.ongaaccel.jp/v1.0.0/video/10M/gJB_sFM_c01_d07_mJB5_ch06.mp4
- Full selection ranking, original hashes, and validation: `AIST-selection.json`

Downloads and the original pickle stay in `.cache/aist/`. The original WAV is
encoded as `public/audio/aist-<sequence-id>.m4a`, trimmed to each motion's duration.
All five original WAV/reference-video audio pairs have no detected offset at
8 kHz and correlations above 0.9998; playback uses zero offset.

## Adaptation

`scripts/prepare-aist.mjs` converts the recorded SMPL axis-angle rotations into
23 Three.js animation tracks for `models/ballerina.glb`. The model's rest bone
directions are calibrated to the source skeleton. Bone lengths are retained;
root translation is scaled to the target's legs. One fixed origin, initial
heading, and floor alignment is applied. Captured travel and turns remain.
Before retargeting, `scripts/stabilize-motion.mjs` repairs isolated rotation
outliers with a seven-frame quaternion medoid. Rotation discontinuities above
35 degrees per frame at 60 Hz are bridged over their neighboring samples.
A centered Gaussian filter (35 ms sigma, seven-frame radius) then smooths
quaternions and root translation. Quaternion signs are unwrapped along time
before averaging; the filter never blends the end of a take with its beginning.
This is offline cleanup with zero added playback delay, preserving frame count,
duration, and music timestamps. The original cached source data stays unchanged.
This reduces reconstruction jitter; it cannot recover missing ground-truth poses.

The converter checks limb directions across every stabilized frame and replays
the serialized JSON at six frames to verify the actual target rig. Generated
provenance includes the cleanup settings and before/after temporal measurements.
`npm run test:motion` checks noise rejection, glitch repair, rotation wrapping,
timing, and the delivered tracks for all five takes.

AIST++ reconstructs these poses from multiple videos; this is not marker-based
optical mocap. Finger joints retain the target rest pose. There is no procedural
dance layer or added loop blend: the original take and its music restart together.

`src/playback.js` uses the media clock for the animation timeline. Pause, speed,
seek, restart, and native audio looping affect both motion and sound. The particle
fluid simulation can continue around a paused body. Sound starts muted and is
enabled by the user's **Enable sound** click. If autoplay is blocked or audio is
missing, a silent motion preview remains usable.

Selecting a different take swaps the animation and audio source together,
resets the timeline and particle positions, and keeps play/pause, speed, sound,
and fluid settings. Captures load on demand and are cached for repeat selection.
A failed load keeps the previous take available; a late response cannot replace
a more recent selection. One audio element and one active mixer are retained.

## Rights and attribution

The [AIST++ motion annotations](https://google.github.io/aistplusplus_dataset/factsfigures.html)
are copyright Google LLC and licensed **CC BY 4.0**. The animation here is an
adaptation retargeted to the project's ballerina rig.

**The music and reference video have separate AIST Dance DB terms:**
https://aistdancedb.ongaaccel.jp/terms_of_use/
They are offered for academic research; other uses and redistribution require
prior permission from AIST. Downloading at no charge does not clear a public or
commercial demo. This integration is a local research trial. The downloaded
audio and source cache are git-ignored. A Vite build copies local public assets
into `dist`, so do not publish that build with the AIST music without appropriate
permission. The author asks users to complete the application form linked in
the terms; no form has been submitted on the user's behalf.

**AIST++ citation:** Ruilong Li, Shan Yang, David A. Ross, Angjoo Kanazawa.
*AI Choreographer: Music Conditioned 3D Dance Generation with AIST++.* ICCV 2021.

**AIST Dance DB citation:** Shuhei Tsuchida, Satoru Fukayama, Masahiro Hamasaki,
Masataka Goto. *AIST Dance Video Database: Multi-genre, Multi-dancer, and
Multi-camera Database for Dance Information Processing.* ISMIR 2019.

Canonical SMPL joint directions and hierarchy were adapted from the EDGE
authors' `SMPLSkeleton` in https://github.com/Stanford-TML/EDGE/blob/main/vis.py.
Copyright (c) 2023 Jonathan Tseng, MIT license; see `EDGE-LICENSE.txt`.

## Reproduce

Requires Python 3 with numpy, ffmpeg, and installed npm dependencies:

```sh
npm run prepare:aist
```

This downloads/caches the source data, prepares all five configured takes and
their local audio, retargets the current ballerina, and writes the catalog,
animations, and provenance. Run it again after rebuilding the ballerina model;
the generated motion metadata records the target model's SHA-256.
