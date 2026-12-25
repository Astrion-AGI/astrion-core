# ASTRION Racing

An original Android-first 3D arcade racing game, with a PC graphics target. The visual ambition is Asphalt 8-inspired quality, without copying its branding, vehicles, tracks, artwork, audio, or code.

## Project decisions
- Engine: Godot 4 (MIT-licensed).
- 3D asset pipeline: Blender (GPL-licensed; exported game assets retain their own applicable licences).
- Platforms: Android first; PC as a higher-fidelity target.
- Initial budget: $0. No paid assets, subscriptions, APIs, or cloud services without explicit approval.
- Graphics profiles: Performance, Balanced, Ultra, with automatic recommendations and manual override.
- Development support: E.V.O. for research and browser-assisted workflows; GitHub for source and durable milestones; free CI/cloud quotas only where available.
- Device strategy: the game renders on the target Android device. The current Galaxy A07 is a test target, not the maximum graphics target.

## Current milestone: foundation
This folder contains the initial Godot project and a deliberately simple procedural 3D driving scene. It is a functional starting point, not an Asphalt-quality visual build.

## Milestones
1. **Foundation (current):** isolated Godot project, first 3D scene, basic driving controls, graphics profile scaffold.
2. **Playable vertical slice:** touch controls, reliable car handling, one complete test circuit, restart/pause.
3. **Visual production:** original vehicle model, track art direction, materials, lighting, particles, post-processing.
4. **Adaptive performance:** device profiling, frame-time monitoring, dynamic quality and resolution scaling.
5. **Release engineering:** reproducible Android export, APK validation, device testing, PC build.

## Engineering rules
- Keep all game work under `games/astrion-racing/`; do not disrupt E.V.O. or the business product.
- Use original or correctly licensed assets only; record asset provenance and licence.
- Never commit signing keys, tokens, passwords, or other secrets.
- Do not publish, deploy, contact users, or incur paid usage without explicit approval.
- Treat CI success as source/project validation, not proof of real-device graphics or performance.

## First run
Open this folder in Godot 4. The project currently uses procedural primitives, so no external assets are required. Desktop controls: W/Up to accelerate, S/Down to brake/reverse, A/Left and D/Right to steer. Android touch controls are a later milestone.
