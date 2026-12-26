# ASTRION Racing — visual production roadmap

**Target:** original arcade-racing presentation with Asphalt-level visual ambition, without copying another game's vehicles, tracks, branding, artwork, audio, or code.

**Device strategy:** Asphalt 8 is the user's confirmed high-quality performance reference on the Samsung Galaxy A07. The A07 4G is reported to use MediaTek Helio G99 with Mali-G57 MC2; Arm lists Vulkan 1.1 support for Mali-G57. Android now targets Godot Mobile (Vulkan), with Compatibility fallback retained. This is a hardware-informed configuration, not proof of A07 runtime behavior. Validate actual frame time, thermal and memory behavior on the A07.

## Current evidence and limits

- The current scene is procedurally generated: oval road, barriers, kerbs, start/finish arch, instanced trees, distant mountains, light poles and a procedural sports-coupe blockout.
- The project has physics-backed driving, three opponents, nitro, damage, HUD, touch controls and a reproducible ARM64 debug export.
- Existing quality choices are manual presets, not a measured adaptive system.
- No third-party art assets have been imported. No real-device frame-time, thermal or memory profile proves a graphics tier yet.
- CI scene/render checks are useful regression evidence, not proof of Asphalt-level visual quality or device performance.

## Visual direction

ASTRION's own identity: a premium blue-and-graphite motorsport world, crisp cyan light signatures, restrained warm sunlight, believable road materials, sculpted original hypercars, readable racing kerbs, layered track environments and a clean broadcast-style HUD.

## Delivery sequence

1. **Production night-city and wet-track pass — in progress**
   - Establish a night-race art direction with a deep cinematic sky, cool ambient fill and original high-rise skyline.
   - Batch building silhouettes and warm/cyan emissive window grids to keep scene-node and draw-call counts controlled.
   - Give asphalt scale-aware rubber variation and irregular wet patches with lower roughness and stronger specular response.
   - Capture and inspect the real render; emissive windows and shader response must be visually checked, not accepted from parser success alone.
2. **Cinematic rendering foundation — in progress**
   - Preserve filmic tone mapping and a coherent daylight palette.
   - Add real quality-tier differences: desktop glow for emissive light sources and desktop Ultra ambient occlusion; calibrated shadow quality; conservative Android path.
   - Use Godot Mobile on Vulkan-capable Android devices; retain automatic OpenGL Compatibility fallback.
   - Use a bounded one-shot ReflectionProbe for vehicle/environment reflections and mobile-safe glow; keep SSAO/SSR and Forward+-only effects desktop-only.
3. **Track surface and environment**
   - Add authored asphalt/paint/kerb materials with scale-correct surface variation, roughness and wear.
   - Build a signature original circuit with pit buildings, grandstands, barriers, runoff, signage, terrain and horizon depth.
   - Use instancing, LODs, occlusion and texture budgets to control draw calls and memory.
4. **Hero vehicle production — high-detail base integrated**
   - Integrated the original unbranded Spectral GT RS CC0 game-ready GLB as the player hero vehicle, including separate body paint, glass, cockpit, aero, wheel, brake, light and mechanical meshes.
   - Keep the source asset's CC0 provenance; develop ASTRION-specific livery/decals and a distinct body variant rather than copying branded production vehicles.
   - Next: consolidate draw calls, create mobile LOD/texture variants, and benchmark the full-detail car on the Galaxy A07.
5. **Motion and effects**
   - Improve suspension/body response, wheel rotation, steering articulation, brake lights, exhaust, nitro, tire smoke, sparks and impact feedback.
   - Add original audio only after the visual/physics loop is stable.
6. **Adaptive performance**
   - Measure frame time, GPU/CPU load, memory, thermal behaviour and battery on representative Android devices.
   - Introduce dynamic resolution/effect scaling only from measured thresholds; keep manual override and a stable low tier.
7. **Release-quality verification**
   - Automated import/parser checks, deterministic race simulation, rendering capture and regression checks on every change.
   - Batch Android acceptance testing at meaningful milestones; do not require repeated APK installs for every small change.

## ASTRION operating model for this project

- **ORCHESTRATOR:** one measurable sprint objective; preserve scope and sequencing.
- **ATLAS:** verify engine/rendering capabilities and free asset provenance before adoption.
- **NOVA:** define visual readability, touch-safe HUD and player experience acceptance criteria.
- **FORGE:** implement isolated increments and reproducible Godot/Blender pipelines.
- **SENTINEL / Guardian:** treat model and web outputs as untrusted proposals; verify licences, paths, code and permission boundaries.
- **QUANT:** benchmark frame-time and memory across repeatable scenes; report distributions rather than invented FPS claims.
- **LEDGER:** keep the pipeline at $0; no paid assets, APIs or services.
- **PULSE / GROWTHLAB / SOCIOMETRICS:** defer marketing claims and audience assumptions until a demonstrable vertical slice exists.
- **E.V.O.:** coordinate research, proposals, implementation and test evidence with owner approval retained for protected actions.

## Multi-model collaboration rule

The four configured provider routes (Groq, OpenRouter, CLōD and Cloudflare Workers AI) may contribute independent proposals, critiques and test ideas through E.V.O. The current live verification showed Groq, CLōD and Cloudflare HTTP 200; OpenRouter returned HTTP 429 quota/rate-limit. Therefore, a four-model consensus is **not currently available**. Do not fabricate missing reviews, retry unchanged requests, or enable paid fallback. Keep model calls bounded and free-tier-only; deterministic Godot tests and source evidence remain authoritative.

## Acceptance gates

- Every visual increment has a before/after render capture and no new parser/runtime diagnostics.
- No unlicensed, trademark-infringing or paid assets enter the repository.
- Desktop Ultra effects are isolated from the Android Compatibility path.
- Android performance claims require measured device evidence.
- The Galaxy A07 is the user's demonstrated high-quality mobile target (Asphalt 8 runs perfectly); measure and optimize ASTRION against this device instead of assuming a low-poly ceiling.
- No merge, release signing, public deployment, purchase or external submission without the applicable owner approval.
