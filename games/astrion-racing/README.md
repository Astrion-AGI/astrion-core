# ASTRION Racing

An original Android-first 3D arcade racing game, with a higher-fidelity PC target. The visual ambition is Asphalt 8-inspired quality, without copying its branding, vehicles, tracks, artwork, audio, or code.

## Project decisions
- Engine: Godot 4 (MIT-licensed).
- 3D asset pipeline: Blender (GPL-licensed; exported game assets retain their own applicable licences).
- Platforms: Android first; PC as a higher-fidelity target.
- Initial budget: $0. No paid assets, subscriptions, APIs, or cloud services without explicit approval.
- Graphics presets: Performance, Balanced, Ultra, with automatic recommendation and manual override. This is an initial lighting preset scaffold, not yet a full adaptive quality system.
- Rendering: Forward+ desktop default; GL Compatibility mobile override for broader low-end device support.
- Development support: E.V.O. for research and browser-assisted workflows; GitHub for source and durable milestones; free CI/cloud quotas only where available.
- Device strategy: the game renders on the target Android device. The current Galaxy A07 is a test target, not the maximum graphics target.

## Current milestone: first Android debug APK
The project now has a reproducible ARM64 Android debug export pipeline. ASTRION Racing's first cloud-built APK was exported with Godot 4.4.1, signed with an ephemeral debug key, checked for ZIP integrity, verified by Android's signing tools, and confirmed to use package com.astrion.racing version 0.1.0. The original application icon and Android ETC2/ASTC texture-import setting are included.

The game prototype contains a generated oval circuit, barriers, center markings, start/finish stripe, a procedural low-poly player car, three lightweight AI opponents and instanced trees. Keyboard and on-screen hold controls, pause/restart, lap count, lap timing, best-lap tracking, race-position display and an initial graphics preset selector are included. Barrier contact reduces speed. Handling remains arcade-style rather than physics-based; there is no collision damage, advanced race AI or audio. The latest APK has not yet been installed or tested on a physical Android device.

Download the latest AI-race build from [GitHub Actions run 51716006398](https://github.com/Astrion-AGI/astrion-core/actions/runs/51716006398) → Artifacts → astrion-racing-android-debug (available until 2027-01-01).

## Milestones
1. **Foundation:** isolated Godot project, procedural scene, basic keyboard driving and CI smoke test. Complete.
2. **Touch-playable prototype:** on-screen driving controls, pause/restart, initial graphics presets, procedural oval circuit and lap progression. Implemented; headless Godot CI passed. Real-device validation remains open.
3. **Playable vertical slice:** lap/best-lap timing, basic barrier response, three lightweight AI opponents and a race-position HUD implemented; physics-based vehicle handling, collision damage, advanced opponent logic and refined circuit boundaries remain.
4. **Visual production:** original vehicle model, track art direction, materials, lighting, particles, post-processing.
5. **Adaptive performance:** device profiling, frame-time monitoring, dynamic quality and resolution scaling.
6. **Release engineering:** reproducible Android ARM64 debug export and APK validation passed in CI; physical-device testing, PC build and release signing remain.

## Engineering rules
- Keep all game work under `games/astrion-racing/`; do not disrupt E.V.O. or the business product.
- Use original or correctly licensed assets only; record asset provenance and licence.
- Never commit signing keys, tokens, passwords, or other secrets.
- Do not publish, deploy, contact users, or incur paid usage without explicit approval.
- Treat CI success as source/project validation, not proof of real-device graphics or performance.

## Controls
- Desktop: W/Up accelerate, S/Down brake/reverse, A/Left and D/Right steer.
- Touch: hold the left/right arrows to steer; hold GO to accelerate; hold Brake to brake/reverse.
- Pause and Restart are available in the top-right HUD.
- Graphics selector: Auto, Performance, Balanced, Ultra. Auto chooses Performance on Android and Balanced on other platforms; this is a conservative starting heuristic, not device benchmarking.

## Free asset research and QA
See [ASSET_RESEARCH.md](ASSET_RESEARCH.md) for CC0 candidate sources, renderer strategy and the asset-intake checklist. No third-party asset has been imported yet. See [QA_CHECKLIST.md](QA_CHECKLIST.md) for the pending Android device test plan.

## First run
Open this folder in Godot 4. The project currently uses procedural primitives, so no external assets are required. The Android debug APK can be downloaded from the linked Actions artifact. Physical-device installation, touch layout, rendering and performance still require validation.
