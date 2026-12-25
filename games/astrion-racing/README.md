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

## Current milestone: touch-playable prototype
The project now contains a generated oval circuit with barriers, center markings and a start/finish stripe; a procedural stylized car follows the circuit, and instanced low-poly trees dress the track. Keyboard and on-screen hold controls, pause/restart, lap count and an initial graphics preset selector are included. Handling remains arcade-style rather than physics-based; there is no collision damage, race AI, audio, or Android export validation yet.

## Milestones
1. **Foundation:** isolated Godot project, procedural scene, basic keyboard driving and CI smoke test. Complete.
2. **Touch-playable prototype:** on-screen driving controls, pause/restart, initial graphics presets, procedural oval circuit and lap progression. Implemented; headless Godot CI passed. Real-device validation remains open.
3. **Playable vertical slice:** physics-based vehicle handling, lap timing, collision response, opponent/race logic and refined circuit boundaries.
4. **Visual production:** original vehicle model, track art direction, materials, lighting, particles, post-processing.
5. **Adaptive performance:** device profiling, frame-time monitoring, dynamic quality and resolution scaling.
6. **Release engineering:** reproducible Android export, APK validation, device testing, PC build.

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
Open this folder in Godot 4. The project currently uses procedural primitives, so no external assets are required. Android touch UI is part of the prototype, but Android export and on-device layout/performance still require validation.
