# ASTRION Racing

An original 3D arcade racing game for Android and PC. Its visual ambition is premium mobile-racing quality comparable to the user's Asphalt 8 reference, while retaining original ASTRION vehicles, circuits, presentation, audio and code.

## Project constraints

- Engine: Godot 4; Blender asset pipeline.
- Budget: $0. No paid assets, APIs, subscriptions or metered services without explicit approval.
- Platforms: Android first; PC higher-fidelity target.
- The Samsung Galaxy A07 is a demonstrated Asphalt 8-capable target, not a reason to limit the art direction to low-poly graphics.
- Use original or correctly licensed assets only. Record provenance and licence evidence.
- CI, headless simulation and software-rendered captures are engineering gates, not proof of device-level visual quality or performance.
- Do not request repeated APK downloads or phone tests. Batch physical-device acceptance until the agreed visual/gameplay quality gate is reached.

## Current implementation

The active development branch has moved beyond the original primitive-car prototype:

- Original Spectral GT RS hero vehicle integrated from a pinned CC0 source asset and finished with ASTRION's own metallic-blue hood livery and signature active rear aero. The detailed model retains separate paint, glass, cockpit, aero, wheels, brakes, lights and mechanical parts.
- Procedurally assembled night-city circuit with high-rise skyline, batched warm/cyan windows, track lighting, pit complex, grandstand, landscape, foliage, start arch, barriers, racing kerbs and a rubberized racing line.
- Original **Harbourline Grand Prix** signature circuit: approximately 1.89 km, 256 authored centerline points, banked/elevated spline, generated road/runoff/collision, four visible checkpoint gates, safety barriers and five bounded MultiMesh batches for waterfront/industrial scenery (towers, silos, lamps, container forms and dock pylons).
- Persistent in-game circuit selector for Night City and Harbourline. The selected circuit is stored in `user://astrion_racing_settings.cfg`; players can switch before the race or while paused. Night City remains the default for existing installations.
- Wet-look asphalt material pipeline with verified CC0 PBR maps prepared by CI and a procedural fallback.
- Filmic world lighting, bounded one-shot reflection probe, and distinct desktop/mobile rendering choices.
- Physics-backed acceleration, braking, lateral response, drift, nitro, damage and collision feedback.
- Three AI opponents with deterministic lane selection, racing-line variation, drafting/overtake logic and Easy/Normal/Hard difficulty.
- Animated player and opponent wheels, steerable front wheels and a live cockpit steering wheel that mirrors player input; speed-deploying active rear wing/airbrake, speed-aware brake-rotor thermal glow, headlights, brake lights, exhaust/nitro effects and speed-reactive chase camera.
- Lap/best-lap timing, race position, finish state, pause/restart, touch controls and graphics-quality selection.
- Automated regression coverage for scene construction, vehicle assets, AI behaviour, steering direction, wheel animation, braking, nitro, collisions and whole-race completion.

## Rendering direction

- Desktop: Forward+ for higher-end effects.
- Android: Godot Mobile on Vulkan-capable devices, with OpenGL Compatibility fallback retained.
- Keep expensive desktop-only effects out of the mobile path.
- Use instancing, shared materials, texture budgets and LODs to manage scene complexity.
- Tune quality from measured frame time, memory and thermal behaviour rather than assumptions.

The actual runtime renderer must be checked on the device; project settings alone do not prove which renderer the driver selected. See the Godot [renderer overview](https://docs.godotengine.org/en/stable/tutorials/rendering/renderers.html) and [GPU optimization guide](https://docs.godotengine.org/en/stable/tutorials/performance/gpu_optimization.html).

## Development and verification

The GitHub Actions workflow performs Godot import/parser validation, main-scene smoke tests, Harbourline route/sampler/factory checks, persistent track-selection tests, a 360-frame player/AI simulation on the playable Harbourline route, deterministic whole-race simulation, isolated physics benchmarks, pure-pursuit AI regression and software-rendered frame captures.

A successful CI run demonstrates reproducible project-level checks only. It does not certify visual parity with Asphalt 8, sustained mobile frame rate, thermal stability or final touch ergonomics.

The visual production roadmap and acceptance gates are in [VISUAL_PRODUCTION_ROADMAP.md](VISUAL_PRODUCTION_ROADMAP.md). Asset provenance and renderer research are in [ASSET_RESEARCH.md](ASSET_RESEARCH.md). The batch QA plan is in [QA_CHECKLIST.md](QA_CHECKLIST.md).

## Controls

- Desktop: W/Up accelerate, S/Down brake, A/Left and D/Right steer.
- Touch: hold left/right to steer; GO to accelerate; Brake to slow; DRIFT for reduced-grip slides; NITRO with throttle for a temporary boost.
- Pause and Restart are available in the HUD.
- AI difficulty and graphics quality can be changed in-game.
- Use the **Track** selector in the telemetry panel to choose Night City or Harbourline. During a race, pause first; selecting another circuit reloads the race and preserves the choice.

## Release and safety rules

- Keep Racing changes under `games/astrion-racing/`; do not disrupt E.V.O. or the business product.
- Keep source assets, licence records and reproducible import steps with the project.
- Never commit credentials, signing keys or private tokens.
- No paid usage, external submissions, release signing, public deployment or merge without the applicable approval.
- The current visual-completion work remains a draft proposal until its automated and review gates are satisfied.
