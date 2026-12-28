# ASTRION Racing — External Gameplay Video Research

Date: 2026-12-28
Purpose: original visual and gameplay lessons for the Spectral GT RS and Night City circuit.
Evidence sources: connected vidIQ YouTube search and scene-analysis tools. These are secondary design references, not technical ground truth.

## Sources reviewed

1. [70 Best RACING Games for Android/iOS in 2025](https://www.youtube.com/watch?v=aoTYp4e8JAE) — Tekkan. Connected video analysis identified examples of mobile racing visual tiers, wet circuits, urban/coastal environments, night neon scenes, mountain passes and cockpit/physics-focused titles.
2. [Asphalt 9: Legends (2023) — Gameplay (PC UHD) [4K60FPS]](https://www.youtube.com/watch?v=RLp16nsq7q0) — Throneful. Connected video analysis reviewed car screen occupancy, low chase camera, speed/FOV behavior, material/reflection treatment, track architecture, nitro effects and HUD readability.

## Evidence-backed design lessons

- Keep the car visually dominant and low-center, while preserving enough forward road visibility; benchmark guidance was approximately 25–30% of frame height, not a hard universal rule.
- Use a weighted chase camera with small lag under steering and weight transfer; preserve the existing speed-dependent FOV and avoid excessive shake.
- Make asphalt read as a physical surface through PBR roughness/normal detail and controlled wet-look highlights. Avoid expensive full-screen SSR on the Galaxy A07.
- Prefer baked/static lighting, a small number of broad shadowless practical lights, and static cubemap/reflection probes over many dynamic shadow casters.
- Give night scenes strong luminance hierarchy: dark architecture, readable warm/cool windows, selective emissive fixtures, modest high-threshold bloom and atmospheric depth.
- Pool and cap particles. Keep nitro, drift smoke and wet spray short-lived and bounded; avoid unbounded overdraw.
- Preserve high-contrast, uncluttered HUD hierarchy on small displays.

## Original ASTRION implementation plan

1. Spectral GT RS hero presentation: finish camera composition, paint/glass/metal separation, wheel/brake details, headlights, brake lamps, nitro and damage effects. Do not copy another game's car, livery, HUD, track or assets.
2. Night City visual pass: increase architectural silhouette variation, improve road/kerb material response, strengthen light pools and depth, retain mobile-friendly batching.
3. Performance gate: run Godot import/headless and deterministic simulation tests; keep the ARM64 debug export; profile frame-time and memory on the target device only at a meaningful milestone.
4. Video intelligence: E.V.O. should store timestamped scene notes, transcript snippets, source links and a clearly labelled original implementation proposal. A model's suggestion is not proof; validate each proposal against project source and tests.

## Limitations and confidence

- The connected AI analysis was useful for design patterns but did not supply frame-by-frame calibrated measurements or asset files.
- Search and analysis descriptions may be incomplete; do not treat named games' performance claims as verified benchmarks.
- No protected assets, extracted game files, copied tracks, or proprietary source were used.
- The video-analysis service used 50 existing renewable vidIQ credits from the connected account; no paid plan, top-up or external API spend was initiated.
