# ASTRION Racing — Project RACE DNA
## Research synthesis v0.1 — 25 December 2026

**Status:** Preliminary desk research by the ASTRION assistant using public project documentation and game descriptions. The eight-site E.V.O. browser batch remains queued; this document does not claim that E.V.O. executed those visits. No third-party code, models, textures, audio, tracks, names, or branding are to be copied.

## Executive decision

Build ASTRION Racing as an **arcade-first, physically believable mobile racer**: quick to understand, satisfying to steer, visually legible at speed, with a distinctive world and repeatable race goals. Do not chase maximum realism or maximum spectacle before the basic camera, handling, and track visibility are solid.

The immediate engineering priority is not adding more scenery. It is fixing control direction and speed progression, then proving that the car and road remain visible on the Galaxy A07.

## Evidence matrix

| Reference | Publicly documented strengths | Useful design lesson | ASTRION transfer | A07 risk |
|---|---|---|---|---|
| Asphalt 8 (commercial reference) | Its launch-era gameplay materials emphasize nitro, ramps, aerial stunts, shortcut routes, varied locations, drift modes and damage. This is a historical feature reference, not a statement about the current live build. | Spectacle works when it is tied to readable race decisions: boost, choose a route, risk a jump, recover. | Original boost timing, optional jump routes, stunt scoring and lightweight impact feedback—only after core driving works. | High if many simultaneous effects, particles, reflections or complex geometry are added. |
| SuperTuxKart | Open-source arcade racing; 21 official tracks in version 1.5, alternative/secret paths, multiple modes, power-ups, and official Android binaries. | Strong arcade loops come from route variety, clear objectives and comeback opportunities—not realism alone. | Add one meaningful alternate route and a simple time-trial/ghost challenge before building a large campaign. Design original, non-combat pickups only if they improve the race. | Medium; content scale is not a reason to reproduce its asset density. |
| Speed Dreams | Open motorsport simulator with modular C/C++ architecture, realistic physics, AI opponents, weather, many cars/tracks and lap-time comparison. | Physics and AI are separate systems that can be evaluated and tuned independently. | Build a small, testable handling model and opponent behaviours (racing line, pace, consistency) rather than one monolithic movement script. | High for full simulation scope; borrow system boundaries, not desktop hardware assumptions. |
| VDrift | Open driving simulator focused on drifting; documents simulation-grade physics, AI, multiple camera modes, customizable controls, traction control and ABS. | Handling aids and camera choice materially affect accessibility and feel. | Make grip, steering response and braking tunable; later expose an assist setting and a camera option. | Medium–high if full tyre simulation is attempted too early. |
| Stunt Rally 3.x | Open-source rally game using spline-generated roads, varied terrain, jumps/loops, replays, ghost driving and a track editor; its project notes desktop-oriented requirements. | Spline roads and ghost/replay systems are reusable *ideas* for content tooling and time-trial depth. | Introduce spline-based track data as a future authoring foundation; add ghost racing only after stable lap timing. | High for dense terrain, complex stunts and desktop-scale scenery. |

## Platform and rendering implications

Godot's renderer guidance distinguishes:
- **Compatibility:** broadest hardware reach and appropriate for older mobile devices / low-end 3D scenes.
- **Mobile:** designed for newer mobile hardware and simple scenes that benefit from its mobile renderer.
- **Forward+:** primarily a desktop choice.

ASTRION currently uses Compatibility. Keep it for the first stable A07 baseline. Do not switch renderers merely to chase visual quality; test a separate Mobile-renderer branch later, only if device compatibility and automated export checks support it.

Godot's performance guidance highlights mobile-specific costs: overdraw, transparent layers, texture reads, complex shaders and post-processing. Prioritize opaque geometry, simple materials, compressed textures, MultiMesh for repeated scenery, conservative visible-object counts and adjustable render scale. Keep the track readable before adding expensive effects.

## RACE DNA engineering priorities

### P0 — Driving correctness (next build)
1. **Steering sign:** left input must produce leftward yaw/track displacement; right input must produce the opposite. Test both directions from a neutral baseline.
2. **Progressive acceleration:** replace the current near-instant speed ramp (user observed 331 km/h in about 3 seconds) with a smooth acceleration curve. Initial tuning target: 0–100 km/h in roughly 5–7 seconds, then slower acceleration toward a provisional 240–280 km/h top speed. Treat these as tuning hypotheses, not final vehicle specs.
3. **Braking:** brake must reduce speed predictably, with stronger response at low speed only if it remains controllable.
4. **Camera and visibility:** assert a current Camera3D exists; verify its target, near/far planes and follow offset; ensure road and player car are inside the camera frustum.
5. **Automated regression:** headless checks for steering sign, acceleration monotonicity, brake deceleration, camera current state, lap progression and scene startup.

### P1 — Driving feel
- Speed-sensitive steering: reduce yaw authority at high speed.
- Grip model: separate lateral grip from forward acceleration; avoid instant sideways snapping.
- Braking and cornering: braking should transfer the car into a stable turn rather than abruptly rotate it.
- Barrier response: damp speed and lateral movement, avoid pinball rebounds.
- Add one optional driving assist before exposing a complex settings menu.

### P2 — Race intelligence
- Give opponents distinct but deterministic profiles: steady, aggressive, defensive.
- Keep AI on the same track representation as the player; test that each opponent stays on the circuit.
- Make overtaking observable through position changes, not hidden rubber-banding.
- Add a ghost best-lap competitor before network multiplayer.

### P3 — Visual identity and content
- Build one polished original environment first (distinct architecture, palette and landmark silhouette).
- Use a strong horizon, readable road edges, restrained lighting and a stable chase camera.
- Add one optional shortcut/jump section with safe landing geometry.
- Add boost trails and impact particles only after a frame-time budget exists.
- Use a small number of distinctive track props repeated efficiently with MultiMesh.

## Acceptance tests and provisional budgets

| Test | Pass condition |
|---|---|
| Steering direction | Left and right inputs produce opposite, correct signed yaw and lateral displacement. |
| Acceleration | Speed increases monotonically while GO is held; no 0–331 km/h burst in 3 seconds. |
| Braking | Speed decreases monotonically while Brake is held; no negative speed or NaN. |
| Camera | Exactly one intended current camera; player car and road remain in view at race start. |
| Lap timing | One crossing increments exactly one lap; best lap updates only on a valid completed lap. |
| AI | All opponents advance along the track and remain within defined track bounds for a deterministic simulation window. |
| Mobile baseline | Target stable 30 FPS on the A07 Performance preset before adding high-cost effects; record actual device result rather than claiming it from desktop CI. |
| Stability | No parser errors, startup errors or repeated runtime exceptions in headless smoke tests. |

## What not to do yet

- Do not add multiplayer, large car collections, open-world maps, weather simulation, damage deformation or realistic tyre thermodynamics before P0/P1 pass.
- Do not import GPL game assets or code into this project. Publicly documented ideas are design references; licences for source code and content are separate.
- Do not treat desktop performance claims from Speed Dreams, VDrift or Stunt Rally as evidence of A07 performance.
- Do not ask the user for repeated screenshots or repeated installs. Batch code fixes and automated tests; request one consolidated phone acceptance check only when the install/update identity is stable.

## Sources

- SuperTuxKart FAQ: https://www.supertuxkart.net/FAQ
- SuperTuxKart Discover (tracks, alternate paths, modes and Android ecosystem): https://www.supertuxkart.net/Discover
- Speed Dreams About: https://www.speed-dreams.net/en/about
- Speed Dreams home/release overview: https://www.speed-dreams.net/en
- VDrift project overview: https://vdrift.net/
- VDrift documented features: https://github.com/VDrift/vdrift/blob/master/docs/About_the_project.md
- Stunt Rally 3 source and feature summary: https://github.com/stuntrally/stuntrally3
- Godot renderer selection: https://docs.godotengine.org/en/stable/tutorials/rendering/renderers.html
- Godot 3D performance: https://docs.godotengine.org/en/latest/tutorials/performance/optimizing_3d_performance.html
- Godot GPU optimization / mobile constraints: https://docs.godotengine.org/en/latest/tutorials/performance/gpu_optimization.html
- Asphalt 8 historical launch-era gameplay feature description: https://www.youtube.com/watch?v=L8F8DCsQYrA

## Next decision gate

P0 fixes should land together with automated tests on the racing feature branch. Do not request another device test until the new APK can update the installed package reliably or a single clearly explained clean-install test is agreed.
