# ASTRION Racing — batch acceptance checklist

This checklist defines the eventual physical-device acceptance pass. Automated checks run continuously; physical-device testing is deliberately deferred until the visual/gameplay quality gate is met.

## Automated gates (run in CI)

- [ ] Godot project imports and parses without errors.
- [ ] Main scene starts headlessly.
- [ ] Deterministic control and steering-direction regressions pass.
- [ ] Whole-race simulation reaches a valid finish state.
- [ ] Bicycle-dynamics and VehicleBody3D benchmarks complete.
- [ ] Pure-pursuit AI completes its regression lap.
- [ ] Software-rendered frame is captured and inspected for major visual regressions.
- [ ] No unexpected file deletions, missing assets or unlicensed dependencies.

## Visual/gameplay quality gate — before any new APK request

- [ ] Original hero car, wheels, brake lights, headlights and exhaust read clearly in motion.
- [ ] Track has a production-level environment, convincing road materials, varied corners/elevation and readable kerbs/runoff.
- [ ] Grandstand crowd and front-facing event fascia are visible from the opening chase-camera view, seated in the full 504-seat layout, and remains batched for mobile rendering.
- [ ] Original ASTRION event scoreboard is readable from the start straight and does not obscure the crowd.
- [ ] Wet/dry surface response and reflections are visually coherent.
- [ ] Camera, suspension/body motion, steering, braking, drift and nitro communicate speed and grip.
- [ ] AI opponents race convincingly, avoid collisions and execute credible overtakes.
- [ ] HUD and touch controls are legible, responsive and do not obscure the race.
- [ ] Before/after render captures show sustained visual improvement, not only more objects.
- [ ] Automated gameplay and rendering checks are green.

## One batched Galaxy A07 acceptance session (only after quality gate)

Record:
- Device model and Android version.
- Build commit and actual renderer selected at runtime.
- Resolution, frame-time percentiles, worst sustained frame time and memory.
- Thermal behaviour, battery drain, crashes and visual defects.

Functional checks:
- [ ] Launches in landscape with full scene visible.
- [ ] GO, Brake, DRIFT and NITRO respond correctly and can be combined with steering.
- [ ] Left/right steering directions are correct and car stays controllable.
- [ ] Three AI opponents remain on track and race credibly.
- [ ] Lap timing, race position, pause, restart and finish state work.
- [ ] Quality settings do not cause crashes or missing effects.

Performance checks:
- [ ] Open the in-game Stats overlay and record actual renderer, driver, GPU, FPS, frame-time p50/p95, process/physics time, draw calls and available memory.
- [ ] Complete one sustained race session and record frame-time distribution.
- [ ] Check for stutter, thermal throttling, memory growth and battery behaviour.
- [ ] Compare Performance/Balanced/Ultra only after the default profile is stable.
- [ ] Do not claim a target FPS unless measured and recorded.

## Current acceptance posture

- Source-level automated tests and CI rendering are in progress; the current run must be checked before marking these gates complete.
- No new physical-device install or APK download is requested before the quality gate.
- CI success does not prove Asphalt-level visual quality, mobile frame rate, thermal stability or touch ergonomics.
- No release-ready claim until automated and batched device evidence is available.
