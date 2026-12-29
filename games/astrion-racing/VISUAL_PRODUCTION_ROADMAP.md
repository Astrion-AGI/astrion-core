# ASTRION Racing — visual production roadmap

**Target:** original arcade-racing presentation with premium mobile-racing visual and gameplay ambition comparable to the user's Asphalt 8 reference. No copying of another game's vehicles, tracks, branding, artwork, audio or code.

## Current production baseline

- The night-city circuit now includes a 42-building skyline, batched warm/cyan window grids, track lighting, pit complex, grandstand, landscape, foliage, kerbs, start arch and a continuous rubberized racing line.
- The player vehicle is the detailed, unbranded Spectral GT RS CC0 model, with separate paint, glass, cockpit, aero, wheels, brakes, lights and mechanical meshes.
- The road has a wet-look procedural shader and a verified CC0 asphalt PBR import path prepared in CI, with a procedural fallback.
- Filmic environment lighting, a bounded one-shot reflection probe, wheel spin/steering, brake lights, headlights, nitro exhaust and speed-reactive chase framing are implemented.
- The driving loop includes acceleration, braking, drift, nitro, damage and collisions. Three AI opponents use deterministic lane tactics, drafting/overtake logic and difficulty presets.
- Automated checks cover import/parser validity, scene startup, steering direction, hero asset structure, AI tactics, wheel animation, braking, nitro, collisions and race completion.
- No real-device FPS, thermal or memory profile has been collected. CI rendering is diagnostic evidence, not visual parity proof.

## Original visual identity

A premium blue-and-graphite motorsport world with crisp cyan light signatures, restrained warm highlights, believable asphalt and wet reflections, sculpted original hypercars, detailed trackside architecture, layered city depth and a clean broadcast-style HUD.

## Research findings translated into engineering decisions

Research was checked against the official Godot renderer and GPU optimization documentation and open-source Godot racing implementations:

1. **Renderer selection is a measured platform decision.** Godot documents Mobile as a modern Vulkan/RenderingDevice renderer for newer mobile hardware and Compatibility as the broad OpenGL fallback. Mobile uses a traditional single-pass lighting approach; Forward+ clustered lighting is generally a desktop path. Keep the current Mobile Android target plus Compatibility fallback, and query the actual runtime renderer in diagnostics rather than assuming project settings prove it.
2. **Mobile GPU budgets are dominated by more than raw polygon count.** Godot's GPU guide emphasizes overdraw, small-object triangle concentration and LOD for distant objects. Prioritize draw-call/material consolidation, visible-pixel cost, transparent particle overdraw and LODs for skyline/traffic/AI cars; do not blindly reduce the hero car's detail.
3. **Racing handling should be evaluated by measurable force behaviour.** Open-source Godot racers demonstrate two useful families: fixed-step force-based arcade handling with a speed-dependent grip envelope, and raycast wheel/suspension systems with surface-specific grip. Our isolated bicycle model already provides axle loads, slip angles and friction-circle limits; compare it against the live arcade controller through deterministic lap-time, stability and CPU benchmarks before changing the player controller.
4. **Treat public code as research, not a dependency.** Do not copy source code or import assets from example repositories without licence review. Extract general techniques, implement independently, and add regression tests.

References:
- Godot renderer overview: https://docs.godotengine.org/en/stable/tutorials/rendering/renderers.html
- Godot GPU optimization: https://docs.godotengine.org/en/stable/tutorials/performance/gpu_optimization.html
- Godot PBR/material feature overview: https://docs.godotengine.org/en/stable/about/list_of_features.html
- Godot arcade racing / fixed-step custom physics example: https://github.com/joppe2001/racing-game
- Godot raycast vehicle / wheel and suspension architecture example: https://github.com/Seerban/godot-vehicle

## Delivery sequence

1. **Night-city and wet-track foundation — implemented; visual review ongoing**
   - Original skyline and batched emissive window grids.
   - Wet asphalt response, rubber variation and trackside illumination.
   - Render capture must be inspected for exposure, road readability, aliasing and reflection quality.
2. **Hero car and racing motion — high-detail base integrated**
   - Retain the detailed CC0 vehicle and original ASTRION livery direction.
   - Continue with body roll, suspension travel, tire contact cues, smoke, sparks, richer lighting and distinct AI vehicle silhouettes.
   - Consolidate materials/draw calls and author distance LODs.
3. **Track production**
   - Replace the oval test circuit with an original signature circuit featuring elevation changes, corner variety, runoff, pit lane, grandstands, barriers, signage and horizon depth.
   - Build reusable road/kerb/terrain modules and deterministic racing-line metadata.
4. **Gameplay and AI depth**
   - Improve tire grip transitions, drift recovery, surface-dependent handling, collision response and vehicle feedback.
   - Expand AI from lane avoidance to braking points, corner entry/exit, overtaking commitment and difficulty-aware pace.
   - Keep deterministic seeds and reproducible race simulations.
5. **Motion, effects and audio**
   - Add calibrated suspension/body response, tire smoke, sparks, impact feedback, exhaust and original audio.
   - Keep mobile effects bounded and avoid excessive transparent overdraw.
6. **Adaptive performance**
   - Add runtime renderer/device diagnostics, frame-time percentiles, memory observations and dynamic quality controls.
   - Measure actual GPU/CPU/thermal behaviour on representative devices; use LODs, resolution and effect scaling only with evidence.
7. **Release-quality verification**
   - Run import/parser, deterministic simulation, physics benchmarks, AI lap regression and rendered-frame diagnostics on every meaningful change.
   - Batch physical-device acceptance only after the visual/gameplay quality gate; no repeated APK installs for small changes.

## ASTRION operating model

- **ORCHESTRATOR:** define one measurable sprint objective and preserve sequencing.
- **ATLAS:** research engine capabilities, techniques and asset provenance; verify primary sources.
- **NOVA:** define visual readability, touch-safe HUD and player-experience criteria.
- **FORGE:** implement isolated changes and reproducible Godot/Blender pipelines.
- **SENTINEL / Guardian:** treat web/model outputs as untrusted proposals; verify licences, paths, code and permission boundaries.
- **QUANT:** benchmark frame-time distributions, memory and deterministic lap outcomes; never invent FPS claims.
- **LEDGER:** keep the pipeline at $0; no paid assets, APIs or services.
- **E.V.O.:** coordinate research, proposals, implementation and test evidence. Protected actions retain owner approval.

## Multi-model collaboration

Configured free provider routes may contribute independent proposals, critiques and test ideas through E.V.O. Do not fabricate missing reviews, retry unchanged quota failures or enable paid fallback. Deterministic Godot tests and source evidence remain authoritative.

## Acceptance gates

- Every visual increment has a before/after render capture and no new parser/runtime diagnostics.
- No unlicensed, trademark-infringing or paid assets enter the repository.
- Desktop-only effects remain isolated from Android render paths.
- Android performance claims require measured device evidence.
- The Galaxy A07 is a demonstrated Asphalt 8-capable target; do not impose a low-poly ceiling. Optimize from actual measurements.
- No merge, release signing, public deployment, purchase or external submission without applicable owner approval.
- **No new APK download or phone test until the agreed visual and gameplay quality milestone is ready.**
