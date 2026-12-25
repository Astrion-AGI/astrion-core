# ASTRION Racing — Open-Source Reuse Audit v0.1

Date: 2026-12-25
Base project: `games/astrion-racing/`
Research branch: `research/astrion-open-source-intelligence`
Status: source inspection completed; no third-party code or assets imported.

## Executive decision

Do not replace ASTRION Racing with Turbo Rush or Kenney Starter Kit Racing.
Use both as reference implementations and selectively adapt proven techniques after compatibility and performance tests.

- Turbo Rush is the stronger reference for a complete arcade-racing game loop and systems architecture.
- Kenney Starter Kit Racing is the stronger reference for modular track pieces, a model-following physics sphere, wheel/body animation, and lightweight effects.
- ASTRION remains the product and identity. Preserve existing work, controls, procedural car, track, HUD and Android pipeline.

## Compatibility gate

| Project | Declared engine | ASTRION CI engine | Decision |
|---|---:|---:|---|
| ASTRION Racing | project features 4.3; CI installs Godot 4.4.1 | 4.4.1 | Current baseline |
| Turbo Rush | Godot 4.7.2 / project requires 4.7 | 4.4.1 | Not a drop-in dependency |
| Kenney Starter Kit Racing | Godot 4.6+ | 4.4.1 | Not a drop-in dependency |

Do not upgrade the ASTRION engine simply to import a template. First isolate engine-independent ideas and test a small port against Godot 4.4.1. Any engine upgrade needs its own compatibility branch and full regression/export gate.

## Candidate 1 — Turbo Rush

Repository: https://github.com/pocketagent98-ai/godot-free-game-studio
Game design: https://github.com/pocketagent98-ai/godot-free-game-studio/blob/main/docs/TURBO_RUSH.md
License: repository MIT; verify notices again for any future imported file.

### Verified source observations

- `game/project.godot` declares Godot 4.7 and the Compatibility renderer.
- The game contains distinct autoload systems for game data, saves, economy, progression, ads, audio and global game state.
- `src/vehicle/Car.gd` uses a `RigidBody3D`, central forces, speed-sensitive yaw, lateral-velocity damping, drift grip reduction, downforce, crash events and wheel visuals.
- `src/ai/AIDriver.gd` follows waypoints with look-ahead, corner-based throttle reduction, occasional skill-scaled mistakes, straight-line boost and stuck recovery.
- `src/race/TrackBuilder.gd` creates seeded closed-loop tracks, road ribbons, ground collision, barriers, markings, scenery, checkpoints and a six-car starting grid.
- `src/race/RaceManager.gd` handles countdown, field spawning, lap/progress, positions, rescue/respawn and an autopilot playtest mode.
- `src/ui/RaceHUD.gd` includes touch steering, throttle, brake and boost controls.
- `docs/TURBO_RUSH.md` describes 1,000 levels, 120 cars, 120 paints and 72 wheels as procedural/data-driven content, not individually handcrafted content.
- `src/vehicle/Car.gd` constructs the visible car from primitive box/cylinder meshes. The counts therefore do not establish 120 unique premium 3D car models.
- `Ads.gd` contains test AdMob IDs, mock fallbacks and ad-related progression hooks. ASTRION should not import advertising, ad SDKs, or monetization assumptions.

### Reuse candidates

| System | Value | Port difficulty | A07 risk | Recommendation |
|---|---|---|---|---|
| Force-based car controller | Better basis for grip, acceleration and drift than current kinematic movement | High | Medium | Prototype in isolated test scene |
| AI look-ahead and corner braking | Better opponent behaviour | Medium | Low–medium | Adapt algorithm, add deterministic tests |
| Stuck detection and respawn | Avoids deadlocks | Low–medium | Low | Adapt after track progress is reliable |
| Closed-loop track generation | Seeded, repeatable track layouts | Medium | Low–medium | Compare with current oval before replacing |
| Garage/progression architecture | Useful later for a full game | Medium | Low | Study now; implement after core driving |
| Ad integration | Not required for product quality | N/A | Adds SDK/consent/revenue complexity | Exclude |

### Cautions

- Turbo Rush is a separate Godot 4.7+ project; importing its full project into the Godot 4.4.1 ASTRION pipeline is unsafe without a dedicated upgrade.
- The README's 1,000/120/120/72 counts are generated content counts, not evidence of a large authored art library.
- A full port would create a large merge surface and could discard ASTRION's existing work.
- Treat repository scripts as untrusted third-party code: inspect before executing; do not run its asset-scout/model-router scripts or workflows as part of ASTRION.

## Candidate 2 — Kenney Starter Kit Racing

Official source: https://github.com/KenneyNL/Starter-Kit-Racing
Official store listing: https://store.godotengine.org/asset/kenney/starter-kit-racing/
License: MIT for template code; included 3D models and sound assets are stated to be CC0. The skid sound is separately attributed to Landeplage and stated CC0.

### Verified source observations

- The template targets Godot 4.6+ and the store marks the current package experimental/unstable.
- It uses a `RigidBody3D` sphere collider as the physical rolling body; a separate visible model follows it.
- A downward `RayCast3D` detects ground and aligns the model to the collision normal.
- It animates body lean, wheel rotation, engine pitch/volume and smoke/skid trails.
- The included sample vehicles are stylized trucks and a motorcycle, not a collection of high-detail sports cars.
- The template provides GridMap-based modular track construction and does not provide a full race progression or opponent system.

### Reuse candidates

| System | Value | Port difficulty | A07 risk | Recommendation |
|---|---|---|---|---|
| Sphere-based rolling controller | Simple arcade handling alternative | Medium–high | Low–medium | Benchmark against Turbo's car-body physics |
| Ground-normal alignment | Makes the visible vehicle react to slopes | Medium | Low | Prototype on a small ramp |
| Body lean and wheel animation | Adds driving feedback without complex simulation | Low | Low | Adapt for ASTRION visuals |
| Smoke/skid effects | Clearer drift feedback | Low | Medium | Use low particle budgets and quality profiles |
| Modular track tiles | Faster original circuit assembly | Low–medium | Low | Evaluate for a later track-authoring tool |
| Included truck/motorcycle models | Useful CC0 placeholders or special-event vehicles | Low | Low | Optional; not a replacement for original hero cars |

## ASTRION baseline comparison

Current ASTRION Racing on `feat/astrion-racing-foundation` already has:
- Godot 4.4.1 validation and Android ARM64 debug export.
- Touch acceleration, brake and steering.
- Procedural player car and three lightweight opponents.
- Procedural oval road, markings, barriers and MultiMesh scenery.
- Chase camera, HUD, lap/time/position, pause/restart and graphics selector.
- Automated steering, acceleration, braking and camera regression checks.

Current driving movement is primarily kinematic/path-based rather than full rigid-body vehicle dynamics. This is the clearest engineering gap to investigate.

## Recommended experiment sequence

1. **Physics comparison scene:** create an isolated benchmark scene, not a replacement main game. Implement an original minimal force-based car controller inspired by the publicly documented principles in Turbo Rush. Compare against a Kenney-style rolling-sphere model.
2. **Repeatable tests:** fixed input sequences on flat road, constant-radius corner, braking zone and ramp. Measure acceleration, stopping distance, lateral slip, steering response, stability and frame cost.
3. **AI upgrade:** adapt waypoint look-ahead, corner speed planning and recovery as an independent module; make randomness seeded for deterministic regression tests.
4. **Track generator comparison:** generate multiple fixed-seed loops; test self-intersection, segment length, curvature, road width, barrier placement and checkpoint ordering.
5. **Visual upgrade:** evaluate Kenney-style body lean, wheel spin and low-cost skid feedback using ASTRION's original car model. Keep particles scalable by graphics profile.
6. **Only after passing tests:** decide which modules should be merged into the main Racing branch. Do not import ad systems, unrelated economy assumptions, or entire projects.

## Acceptance gates

- No changes to the existing main scene until the benchmark passes.
- Godot 4.4.1 parse/import and headless tests pass.
- Android ARM64 export succeeds.
- No new paid services, API usage, SDKs or subscriptions.
- Performance is measured on CI and, only at a meaningful milestone, one consolidated Galaxy A07 acceptance test.
- All imported assets have a recorded source and licence; preserve MIT notices and CC0 provenance.
- No merge to main, release, publication or external deployment without explicit approval.

## Research limitations

This audit is a source-code and licence-document inspection, not a claim that either candidate was installed, run or benchmarked on a phone. The earlier E.V.O. browser batch for eight racing websites remains queued in Supabase; it has not been reported as completed.


## Additional source-level caveats found during deeper inspection

- In the inspected `AIDriver.gd`, `lap` is initialized to 1 and read by `RaceManager.gd` when ranking AI racers, but no lap increment is present in that driver script. AI position scoring after a lap wrap therefore needs a dedicated test before adopting this code.
- Turbo Rush's progress calculation chooses the nearest waypoint index. This is simple and inexpensive, but closely spaced/self-near track segments can make nearest-point progress ambiguous; test crossing, hairpins and overlapping track sections.
- The advertised headless autopilot is a useful reference, but it is not evidence of Galaxy A07 frame rate, thermals, memory use, touch usability or visual quality.
- The current ASTRION CI is pinned to Godot 4.4.1, while Turbo Rush declares 4.7 and Kenney declares 4.6+. This makes algorithm-level adaptation safer than importing their full projects.
- The Turbo Rush README describes the project as MIT, and its third-party notices say its current game ships no third-party art/audio/model assets. Continue checking per-file notices if any future revision adds external packs or plugins.


## Candidate 3 — SuperTuxKart (reference-only)

Repository: https://github.com/supertuxkart/stk-code
- The official repository is a mature C++ kart racer, not a Godot project; its source repository is approximately 389 MB and includes a native build system.
- Its README explicitly prioritizes fun over realistic kart physics and documents Android support.
- The code is GPL-3.0-or-later. The game data uses a mixture of GPL, CC-BY, CC-BY-SA and public-domain licences, with per-directory notices.
- This is valuable for studying readable tracks, arcade handling, race feedback, game modes and mobile constraints, but not a safe drop-in code/assets source for ASTRION. Do not import code or data without a separate licence review and deliberate copyleft decision.

## Candidate 4 — Stunt Rally (reference-only)

Repository: https://github.com/stuntrally/stuntrally
- The repository describes a 3D racing game based on VDrift and OGRE, with its own track editor; it explicitly points to the newer `stuntrally3` repository for ongoing development.
- The inspected repository is C++ and GPL-3.0, with a very large source/data footprint (about 1.35 GB reported by GitHub).
- It is a strong reference for rally terrain, track editing, surface variation and simulation concepts, but its engine, size and licence make direct integration into the current Godot Android project unattractive.
- Use it as design/engineering research only unless a future legal and technical review identifies a separately licensed component.

## Updated candidate ranking

1. **Turbo Rush** — best complete Godot game-systems reference; selective algorithm adaptation only after a Godot 4.4.1 benchmark.
2. **Kenney Starter Kit Racing** — best lightweight reference for vehicle visual response and modular track assets; selected CC0 assets may be considered after device testing.
3. **SuperTuxKart** — best mature arcade-gameplay and Android-readability reference; GPL code and mixed asset licences mean reference-only for now.
4. **Stunt Rally** — best rally/terrain/track-editor research reference; GPL-3.0, C++/OGRE and large footprint mean reference-only for now.


## Candidate 5 — VehicleBody3D proposal supplied for evaluation

Official Godot 4.4 documentation:
- https://docs.godotengine.org/en/4.4/classes/class_vehiclebody3d.html
- https://docs.godotengine.org/en/4.4/classes/class_vehiclewheel3d.html

### Assessment

The proposal is a useful third physics candidate, but its sample code is illustrative and is not ready to paste into ASTRION:

1. It defines `_physics_process` twice across the main controller and drift snippet. In GDScript, combine the logic into one method; a second same-name method does not extend the first.
2. `Input.get_axis("back", "forward")` returns a signed axis. Treating negative throttle as braking means the `back` action is a brake, not reverse. That can be intentional for arcade controls, but should be explicit.
3. Godot 4.4 docs recommend engine force around 25–50 and brake 25–30 for a vehicle mass of 1000. The proposed 300 engine force is not a safe starting value; tune relative to vehicle mass and desired acceleration.
4. The four `VehicleWheel3D` nodes must exist at the exact paths used by the script; front wheels need `use_as_steering`, and driven wheels need `use_as_traction`. Otherwise the controls can appear to work while the car does not move/steer as expected.
5. The code's drift values (rear friction 1.0, normal 3.0) are arbitrary. Godot describes 1.0 as normal grip, so drift grip must be tuned relative to baseline wheel/surface friction and tested rather than assumed.
6. `gravity_scale` and low centre of gravity can be tested, but increasing gravity 2–3× is not a universal improvement; it can worsen ramp/airtime behavior and suspension response.
7. The camera recommendation is sound: use a smoothed follow camera with damping and avoid parenting it rigidly to the vehicle's full pitch/roll.

### Decision

Include VehicleBody3D as a third isolated benchmark, not as a production replacement. Use the same test inputs, course, camera, and scoring metrics as the Turbo-style force-driven RigidBody3D and Kenney-style rolling sphere. Measure handling stability, corner grip, drift controllability, braking, ramp response, frame time and Android export. Keep ASTRION's existing playable build intact until the comparison proves a clear winner.
