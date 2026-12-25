# ASTRION Racing development log

## 2026-12-25 — Touch-playable prototype implementation
- Extended the procedural driving prototype with on-screen hold controls for steering, throttle and brake.
- Added pause/resume and race restart controls.
- Added Auto, Performance, Balanced and Ultra graphics choices. Auto uses a conservative Performance default on Android and Balanced elsewhere; manual override remains available.
- Kept all source changes inside `games/astrion-racing/`.
- No paid assets, APIs, subscriptions, secrets, deployments or external submissions used.
- Validation still required: GitHub Actions Godot import/scene smoke test, then Android device layout and interaction testing.
- Known limitations retained: placeholder geometry, straight looping road, arcade movement rather than physics-based handling, no collisions/laps/opponents/audio, and no APK export test.
