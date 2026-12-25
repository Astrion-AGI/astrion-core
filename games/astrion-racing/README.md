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

## Current milestone: physics-backed driving and Android debug build
The project now has a reproducible ARM64 Android debug export pipeline. ASTRION Racing's first cloud-built APK was exported with Godot 4.4.1, signed with an ephemeral debug key, checked for ZIP integrity, verified by Android's signing tools, and confirmed to use package com.astrion.racing version 0.1.0. The original application icon and Android ETC2/ASTC texture-import setting are included.

The game contains a generated oval circuit, barriers, center markings, a start/finish stripe, a procedural low-poly sports car, three AI opponents and instanced trees. The production controller now uses a mass/engine-force/braking/aerodynamic-drag model, speed-sensitive lateral inertia, a reduced-grip DRIFT mode, a finite NITRO boost and barrier/opponent-impact damage that gradually reduces engine output. Player/opponent overlap triggers a collision response, speed loss and damage. Nitro now has twin emissive exhaust plumes and a speed-responsive chase-camera field of view. The experimental full bicycle tire-force model and pure-pursuit controller remain isolated research benchmarks rather than the live player controller. The HUD includes lap and best-lap timing, race position, pause/restart and graphics presets. Audio, advanced opponent tactics, detailed production art and real-device profiling remain outstanding.

The latest ARM64 Android debug APK was exported by GitHub Actions run [#113](https://github.com/Astrion-AGI/astrion-core/actions/runs/51861411628). Download its `astrion-racing-android-debug` artifact [here](https://github.com/Astrion-AGI/astrion-core/actions/runs/51862211270/artifacts/17878500903) (expires 2027-01-01). The export, APK signature and ZIP integrity passed CI; physical-device installation and play testing remain open.

## Milestones
1. **Foundation:** isolated Godot project, procedural scene, basic keyboard driving and CI smoke test. Complete.
2. **Touch-playable prototype:** on-screen driving controls, pause/restart, initial graphics presets, procedural oval circuit and lap progression. Implemented; headless Godot CI passed. Real-device validation remains open.
3. **Playable vertical slice:** lap/best-lap timing, barrier and opponent collision response, damage, three AI opponents, race-position HUD, physics-backed acceleration/braking, drift handling, finite nitro boost and nitro visual feedback implemented. Physical-device validation, advanced opponent tactics and refined track boundaries remain.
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
- Touch: hold the left/right arrows to steer; hold GO to accelerate; hold Brake to brake; hold DRIFT for a lower-grip slide; hold NITRO with throttle for a temporary boost.
- Desktop: hold Shift to activate DRIFT and Space with throttle for NITRO.
- Pause and Restart are available in the top-right HUD.
- Graphics selector: Auto, Performance, Balanced, Ultra. Auto chooses Performance on Android and Balanced on other platforms; this is a conservative starting heuristic, not device benchmarking.

## Free asset research and QA
See [ASSET_RESEARCH.md](ASSET_RESEARCH.md) for CC0 candidate sources, renderer strategy and the asset-intake checklist. No third-party asset has been imported yet. See [QA_CHECKLIST.md](QA_CHECKLIST.md) for the pending Android device test plan.

## First run
Open this folder in Godot 4. The project currently uses procedural primitives, so no external assets are required. The Android debug APK can be downloaded from the latest Actions artifact linked above. Physical-device installation, touch layout, rendering, controls and performance still require validation.
