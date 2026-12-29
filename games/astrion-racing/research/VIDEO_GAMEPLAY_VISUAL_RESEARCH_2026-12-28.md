# ASTRION Racing — External Gameplay Video Research

Date: 2026-12-28
Purpose: original visual and gameplay lessons for the Spectral GT RS and Night City circuit.
Evidence sources: connected vidIQ YouTube search and scene-analysis tools. These are secondary design references, not technical ground truth.

## Sources reviewed

1. [70 Best RACING Games for Android/iOS in 2025](https://www.youtube.com/watch?v=aoTYp4e8JAE) — Tekkan.
2. [Asphalt 9: Legends (2023) — Gameplay (PC UHD) [4K60FPS]](https://www.youtube.com/watch?v=RLp16nsq7q0) — Throneful.

## Timestamped findings from connected AI video review

### Mobile racing compilation — Tekkan

- 00:00–00:37 — Wet track and circuit presentation: tire spray, reflective asphalt, painted lines, curbs, barriers and stadium crowds. ASTRION lesson: use modular wet-surface accents and tire-velocity-linked spray; avoid expensive full-screen effects.
- 01:10–01:40 — Urban/coastal environments: atmospheric fog and warm horizon gradients help distant scenery read without requiring dense geometry.
- 03:02–03:35 — Night/neon streets: dark ambient values with selective emissive signs and nitro highlights; use bloom sparingly.
- 05:50–06:15 — Mountain passes: vary foliage silhouettes and use subtle road guidance where corners become difficult to read.
- 08:40–09:05 — Physics/cockpit presentation: weighted chase-camera inertia, visible weight transfer and clear road/rumble-strip detail.

### Asphalt 9 gameplay — Throneful

- 02:30–03:25 — City streets: low-poly distant facades and baked lighting can preserve skyline depth on low-end Android.
- 04:50–05:42 — Bridge/coastal road: static cubemaps and sprite-based lens effects are cheaper than heavy real-time reflections.
- 06:30–07:05 — Snow/mountain pass: pool particles and cap active counts to avoid CPU/GPU spikes.
- 16:15–16:45 — Night/dusk streets: use selective glowing storefronts and subtle bump mapping; prefer vertex/baked lighting over many dynamic point lights.

Connected AI also identified the Asphalt 9 camera convention: the car occupies roughly 25–30% of frame height, sits low-center, and uses restrained FOV pull-back under nitro. This is a visual reference range, not a hard requirement.

## Original ASTRION follow-up tasks

1. **Wet-surface material variants** — Add a bounded dry/wet asphalt response using roughness/normal variation and small puddle decals; no full-screen SSR. Acceptance: deterministic visual state, no new real-time shadow lights, and a mobile material budget test.
2. **Night City skyline distance tiers** — Preserve detailed near buildings, use simplified/billboard distant facades, and add distinct silhouette families. Acceptance: deterministic scene generation, no repeated identical skyline blocks, bounded MultiMesh batches and an Android compatibility render check.
3. **Particle budget audit** — Inventory nitro, tire smoke, tire spray and brake effects; cap simultaneous particles and pool emitters. Acceptance: a deterministic worst-case test asserts the global budget and no emitter allocation during normal driving.
4. **Harbourline corner guidance** — Add optional subtle original braking/turn-in cues only at complex corners. Acceptance: cues are track-data driven, unobtrusive, and can be disabled; regression tests cover checkpoint/corner placement.
5. **Camera inertia regression** — The current camera already eases lateral offset, height and distance and has speed-dependent FOV. Keep the new tighter hero framing; add a deterministic camera-lag regression before changing the response again.

These are proposals, not claims that the features have been implemented. Prioritize Mission A's signature car completion and visual readability before broad environment expansion.

## Low-end Android performance rules

- Avoid real-time dynamic shadows from every object; use baked/static lighting.
- Prefer static cubemaps or baked reflections over full-screen SSR.
- Pool and cap nitro, tire smoke, tire spray and environmental particles.
- Use billboard/distant facade tiers for skyline depth.
- Keep camera FOV changes restrained; preserve sharp central car/road readability.


## 2026-12-29 — live car-showcase and garage presentation research

### Public video and first-party presentation references
- [Asphalt 9: Legends — Car Showcase Trailer](https://www.youtube.com/watch?v=YQSrGKi_hFE) — official Asphalt channel. A dedicated vehicle-reveal format, distinct from ordinary race footage.
- [Get an exclusive look at Asphalt Legends Unite](https://apps.apple.com/us/story/id1735568051) — Apple App Store editorial describing the redesigned garage as a new-car-reveal experience and highlighting dynamic lighting and reflections.
- [Asphalt Legends Unite — engine update notes](https://asphaltlegends.com/ja/news/alu-patch-notes) — first-party description of dynamic lighting and improved reflections on car paint and road surfaces.

### Design translation for the original ASTRION INFERNO RED
1. Treat the hero car as the subject of a reveal, not a static menu prop: introduce it with a smooth front → side → rear → front-three-quarter camera sequence, then leave the user in full manual 360° control.
2. Preserve readable paint color under lighting. Use a neutral reflection field, controlled metallic/clearcoat response, cool edge separation and restrained warm/red fill rather than clipping the body into white specular hotspots.
3. Give the body and aero different material identities: rich metallic red for the shell, low-glare carbon for functional aero, dark glass, and signature red brake hardware.
4. Keep the presentation performant on the Galaxy A07: use the existing bounded lights, filmic tonemapping and local asset; do not add full-screen SSR, expensive real-time reflection capture, or a large dynamic-shadow budget.
5. Keep the design original. These are presentation principles, not permission to copy Asphalt's cars, branding, garage UI, environments or protected assets.

### Engineering status
The cinematic showcase sequence is implemented on PR #497. It uses a deterministic camera tween, can be interrupted immediately by touch or mouse input, and falls back to the existing slow auto-rotation. Its full Godot regression, rendered preview and Android export remain subject to CI; no final device acceptance is claimed.
