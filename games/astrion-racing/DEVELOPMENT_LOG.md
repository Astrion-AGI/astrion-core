# ASTRION Racing development log

## 2026-12-25 — Touch prototype and renderer strategy
- Added on-screen hold controls for steering, throttle and brake.
- Added pause/resume and race restart controls.
- Added Auto, Performance, Balanced and Ultra lighting presets. Auto chooses Performance on Android and Balanced elsewhere; this remains a simple heuristic, not measured device adaptation.
- Configured Forward+ as the desktop renderer and GL Compatibility as the Android override. This preserves a high-end PC rendering path while prioritizing broad Android compatibility.
- Researched free asset sources and recorded licence checks/limitations in `ASSET_RESEARCH.md`; no external asset files imported.
- All changes remain under `games/astrion-racing/`.
- No paid assets, APIs, subscriptions, secrets, deployments or external submissions used.
- GitHub Actions Godot 4.4.1 import and headless scene smoke tests passed for the touch-control implementation.
- Pending: validate renderer configuration in CI, test touch layout and input on Android, then build and install a debug APK.
- Known limitations: placeholder geometry, straight looping road, arcade movement rather than physics-based handling, no collisions/laps/opponents/audio, and no APK export test.

## 2026-12-25 — Procedural circuit milestone
- Replaced the straight reset road with a closed oval track generated as combined meshes to keep draw-call count low.
- Added continuous inner/outer barriers, dashed center markings, a start/finish stripe, car path-following and lap count.
- Kept the car constrained to the track surface with a basic lateral steering offset; this is still arcade movement, not a vehicle physics simulation.
- Added a visibility-safe barrier material and corrected the finish-line surface winding.
- CI passed the Godot 4.4.1 headless import and scene smoke test for the oval circuit before the final winding-only correction; the correction is being revalidated.
