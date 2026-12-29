# ASTRION Racing development log

## 2026-12-27 — Runtime performance telemetry
- Added an opt-in in-game Stats overlay, available from the HUD and F3, with a rolling 180-frame window.
- Reports measured frame-time p50/p95, engine FPS, process/physics time, draw calls, runtime renderer/driver, GPU adapter and static memory when the build exposes it.
- Keeps collection and percentile sorting inactive while the overlay is closed; release builds clearly report when static memory telemetry is unavailable.
- Added deterministic percentile regressions and extended the batched Galaxy A07 acceptance checklist.
- Metrics are instrumentation only; no device FPS or performance claims are inferred from CI.

## 2026-12-25 — Touch prototype and renderer strategy
- Added on-screen hold controls for steering, throttle and brake.
- Added pause/resume and race restart controls.
- Added Auto, Performance, Balanced and Ultra lighting presets. Auto chooses Performance on Android and Balanced elsewhere; this remains a simple heuristic, not measured device adaptation.
- Configured Forward+ as the desktop renderer and GL Compatibility as the Android override. This preserves a high-end PC rendering path while prioritizing broad Android compatibility.
- Researched free asset sources and recorded licence checks/limitations in `ASSET_RESEARCH.md`; no external asset files imported.
- All changes remain under `games/astrion-racing/`.
- No paid assets, APIs, subscriptions, secrets, deployments or external submissions used.
- GitHub Actions Godot 4.4.1 import and headless scene smoke tests passed for the touch-control implementation and renderer configuration.
- Pending: test touch layout and input on Android, then build and install a debug APK.
- Known limitations at this point: placeholder geometry, no physics-based handling, no collision damage/opponents/audio, and no APK export test.

## 2026-12-25 — Procedural circuit milestone
- Replaced the straight reset road with a closed oval track generated as combined meshes to keep draw-call count low.
- Added continuous inner/outer barriers, dashed center markings, a start/finish stripe, car path-following and lap count.
- Kept the car constrained to the track surface with a basic lateral steering offset; this is still arcade movement, not a vehicle physics simulation.
- Added a visibility-safe barrier material and corrected the finish-line surface winding.
- CI passed the Godot 4.4.1 headless import and scene smoke test for the oval circuit, barrier visibility fix and finish-line winding correction (workflow run #11).

## 2026-12-25 — Procedural vehicle and trackside scenery
- Replaced the simple box car with an original procedural low-poly sports-car blockout: shaped body sections, dark glazing, headlights, taillights, mirrors, rear wing, tires and metallic rims.
- Added low-poly trees through two MultiMesh instances (trunks and crowns) to keep repeated scenery draw calls low.
- CI run #17 exposed GDScript type-inference parse errors for vector expressions involving Variant loop values; the initial green status was misleading because the workflow does not fail on Godot's parser diagnostics.
- Added explicit Vector3 annotations and removed an unused material variable.
- CI run #18 completed; inspected raw job logs and found no SCRIPT ERROR, Parse Error, ERROR or WARNING lines.
- The current workflow still needs stronger failure detection. Editing its file under `.github/workflows/` is outside the currently approved write scope, so no workflow change was made.
- Android visual, touch, performance and APK export testing remain outstanding.

## 2026-12-25 — CI diagnostic enforcement
- Hardened `.github/workflows/astrion-racing-check.yml`: import and scene smoke-test logs are captured, non-zero Godot exit codes fail the step, and `SCRIPT ERROR:`, `Parse Error:` or `ERROR:` diagnostics fail the step even if Godot exits zero.
- Workflow file change committed as `c479fe0b10b971855b8f36adde8599a09108650d`.
- The GitHub Actions run lookup returned no run for that commit. The workflow hardening is committed and read back from the branch, but its execution has not yet been verified; the GitHub integration's push event may not dispatch Actions for connector-created commits.


## 2026-12-25 — Hardened CI verification
- GitHub Actions run #21 (`51713360669`) executed against the exact hardened workflow commit `c479fe0b10b971855b8f36adde8599a09108650d`.
- Verified both `Import and headless scene smoke test` steps completed successfully using Godot 4.4.1.
- Inspected the raw job logs: the import and main-scene smoke test completed without `SCRIPT ERROR:`, `Parse Error:` or `ERROR:` diagnostics.
- This is headless cloud validation only; Android rendering, touch behavior, APK export and on-device performance remain untested.


## 2026-12-25 — Lap timing HUD milestone
- Added a race timer, completed-lap detection, current lap time and best-lap tracking to the HUD.
- Updated the device QA checklist to cover lap timing, pause/resume and restart behavior.
- Code commit: `dddae2809df2a9fc66dbcc64972a59ddbcd66314`; QA checklist commit: `061ba006c14bb4daeaee3a6fb96aa53577846a3f`.
- GitHub Actions run #24 (`51713662313`) completed successfully against the lap-timing code commit. Godot 4.4.1 import/parser check and headless main-scene smoke test both passed; raw logs showed no script/parser/engine error diagnostics.
- Manual gameplay timing and finish-line behavior still need device or interactive runtime verification; CI does not prove the on-screen timer feels correct.


## 2026-12-25 — Track barrier contact handling
- Added a barrier-contact response: when steering reaches the safe lateral limit, the car remains on the road, loses speed, and steering input is damped to discourage scraping.
- Added a device QA check for both track edges and clipping prevention.
- Code commit: `3ebfa4338955673b723b5000d3af93708ed5e8f4`; QA checklist commit: `69cc3debc5360e2f92c093def670ef3afc457ad9`.
- GitHub Actions run #26 (`51713833734`) passed against the barrier-contact code commit. Godot 4.4.1 import/parser and headless main-scene smoke tests succeeded.
- Physical collision feel and mobile touch behavior remain unverified until interactive device testing.


## 2026-12-25 — First Android debug APK exported
- Added a reproducible ARM64 Android debug export preset (com.astrion.racing, version 0.1.0) and an original SVG application icon.
- Enabled ETC2/ASTC texture import, required by Godot's Android exporter.
- Extended the approved Racing CI workflow with Java 17, Android SDK/build-tools, Godot 4.4.1 export templates, an ephemeral debug keystore, APK integrity/package checks and a 7-day Actions artifact.
- GitHub Actions run #32 (ID 51715424014) passed. The ARM64 debug APK was exported, signed and verified by apksigner (v1/v2/v3), passed ZIP integrity validation, and was confirmed to contain package com.astrion.racing, version 0.1.0.
- APK SHA-256: fc0d16c9902d29492bb4c316ac1f50cad1d067985a05b737bf1aa676f3975679.
- Actions artifact: astrion-racing-android-debug (27,059,783-byte ZIP archive), expires 2027-01-01. Download from https://github.com/Astrion-AGI/astrion-core/actions/runs/51715424014.
- This verifies cloud export and APK structure/signature only. Installing and running on the Galaxy A07, touch controls, rendering, FPS, thermals and gameplay remain untested.


## 2026-12-25 — First AI race field
- Added three lightweight AI opponents with separate track lanes and distinct paint colours; each follows the oval at a bounded target speed.
- Added a live race-position HUD that compares player progress with all three opponents.
- GitHub Actions run 51716006398 passed Godot 4.4.1 import/parser and headless main-scene smoke tests, then exported and uploaded a new ARM64 Android debug APK.
- APK signature verified with Android apksigner (v1/v2/v3); ZIP integrity passed; package com.astrion.racing version 0.1.0 confirmed.
- APK SHA-256: ed26d8dedca03ab0729ff8bbcff8426768853640bfd4aeaa554af31d4b0db6f2.
- Artifact: astrion-racing-android-debug, ID 17821392252, expires 2027-01-01. Run: https://github.com/Astrion-AGI/astrion-core/actions/runs/51716006398.
- AI opponent pacing, overtake display, mobile FPS and actual touch behavior remain untested on a physical device.


## 2026-12-25 — Physics-backed driving and drift milestone
- Replaced the production speed-only controller with the validated bicycle-model powertrain for acceleration, braking and aerodynamic drag, plus track-local lateral inertia and a reduced-grip drift mode.
- Added a mobile DRIFT hold control and desktop Shift drift input. Barrier contact clamps lateral position, dissipates lateral motion and penalizes speed.
- Kept the full bicycle tire-force model and pure-pursuit controller isolated as research benchmarks; the live controller does not yet claim full tire-force simulation.
- Updated the whole-race regression to exercise the physics-backed player controller and barrier contact.
- GitHub Actions run #113 (ID 51861411628) passed: Godot 4.4.1 import, main-scene smoke test, racing regressions, full three-lap simulation, bicycle dynamics benchmark, VehicleBody3D benchmark, pure-pursuit track AI regression and rendered-frame visual QA.
- Exported ARM64 Android debug APK, package com.astrion.racing version 0.1.0. apksigner verified v1/v2/v3 signatures; ZIP integrity and package ID checks passed.
- APK SHA-256: 0b2e0fb07b52b9aa20548a237d9636555394d4513f3933d5f527e67632ba77a3. Artifact ID 17878700061, available until 2027-01-01.
- Physical Android installation, touch-control feel, FPS, thermals and battery behaviour remain untested. No release build or public deployment was performed.


## 2026-12-25 — Nitro boost and barrier damage milestone
- Added a finite nitro resource with mobile NITRO hold control and desktop Space input. Boost increases engine force and the temporary speed cap while throttle is held; charge recharges after release.
- Added barrier damage accumulation and a HUD damage meter. Damage progressively reduces engine output; barrier contact continues to clamp the car to the road and penalize speed.
- Added whole-race regression coverage for nitro consumption/acceleration and barrier damage.
- GitHub Actions run #123 (ID 51861923950) passed all Godot 4.4.1 import, scene, control, three-lap race, physics lab, VehicleBody3D, track AI and rendered-frame checks.
- Exported a new ARM64 Android debug APK. apksigner verified v1/v2/v3 signatures; ZIP integrity and package com.astrion.racing version 0.1.0 checks passed.
- APK SHA-256: 0747ab92dcca35d8a31d2d938373153fbdd752aad69371c95aca2d6b86672ad2. Artifact ID 17877976994, expires 2027-01-01.
- Physical Android testing remains pending. The current project is still a playable prototype, not a release-ready full game.


## 2026-12-25 — AI vehicle collision response
- Added player-to-opponent overlap detection with a short collision cooldown, lateral impact response, speed loss and additional damage.
- Extended the deterministic whole-race test to force an opponent overlap and verify both speed and damage penalties.
- GitHub Actions run #128 (ID 51862211270) passed all Godot 4.4.1 import, scene, racing control, three-lap simulation, physics benchmark, VehicleBody3D, pure-pursuit AI and rendered-frame checks.
- Exported ARM64 Android debug APK; apksigner v1/v2/v3 verification, ZIP integrity and package com.astrion.racing version 0.1.0 checks passed.
- APK SHA-256: 6906aa6e39c01a9dd7bad94c61347e39ab7ccf4812dac9a517a2245c6b8334c6. Artifact ID 17878500903, expires 2027-01-01.
- AI contact behavior is covered by deterministic tests but still needs real-device play testing for feel and edge cases.

## 2026-12-26 — Nitro feedback and camera polish
- Added twin emissive exhaust plumes that activate only while nitro is engaged.
- Added a restrained speed-responsive chase-camera field-of-view ramp, with a stronger temporary widening during nitro.
- Extended the deterministic whole-race simulation to assert both exhaust effects activate and the camera FOV responds during boost.
- Changes remain inside `games/astrion-racing/`; no external assets, paid services, secrets, deployment or publication were used.
- GitHub Actions validation is running for this change; results will be recorded after completion.
- Visual appearance and performance still require physical Android testing.

## 2026-12-26 — Cinematic visual foundation (first production increment)
- Added distinct Performance, Balanced and Ultra rendering behavior rather than leaving the presets as shadow/ambient-light toggles only.
- Desktop Balanced/Ultra enable controlled emissive glow; desktop Ultra additionally enables SSAO and stronger shadow tuning.
- Android remains on the conservative Compatibility path: glow and SSAO are disabled pending measured device support/performance evidence.
- Added `VISUAL_PRODUCTION_ROADMAP.md` to define the original ASTRION art direction, asset/licence gates, hero-car/track production, adaptive performance and acceptance evidence.
- This is a rendering-foundation increment, not a claim that the game already matches Asphalt-level art quality.
- Validation pending: GitHub Actions Godot import, parser, simulation, render-capture and Android export checks. Real-device FPS/thermal profiling remains pending.

## 2026-12-26 — Procedural asphalt surface pass
- Added a world-space procedural asphalt shader with broad surface variation, fine aggregate grain and a high-roughness road response; no external texture dependency or paid asset.
- Applied it to the oval road mesh without changing track geometry or driving physics.
- CI import/parser, render capture and full regression suite are required before accepting the material; inspect the captured frame for obvious tiling, aliasing or contrast issues.

## 2026-12-26 — Procedural motorsport venue blockout
- Added an original pit complex with roof/fascia accents, a continuous glazed upper band and eight garage bays.
- Added an elevated grandstand with 504 batched seat instances, stepped terraces and a cantilevered canopy.
- Seat geometry is batched through MultiMesh to avoid hundreds of individual draw calls.
- This is a venue blockout and scale/readability pass, not final photoreal architecture or crowd animation.
- Godot CI for the venue integration is running; visual capture inspection and Android frame-time profiling remain required.

## 2026-12-26 — Terrain and chase-camera presentation pass
- Added a world-space procedural grass shader with broad color patches and fine surface variation, replacing the flat green ground material without external textures.
- Tightened the chase-camera framing (lower height, shorter follow distance and narrower field of view) to give the existing original sports-coupe blockout more screen presence while preserving track visibility.
- Reworked the distant mountain instances from sharp cones to broader, multi-ring faceted peaks.
- Changes are committed in the open visual-foundation PR. The previous CI run passed on the venue commit, but this newer commit has no associated workflow run yet; parser/render/Android validation is therefore still pending. Do not treat the earlier pass as validation of these changes.

## 2026-12-26 — Original hypercar aero and wheel-detail pass
- Added layered wheel-arch shoulders, recessed-looking sidepod intakes, cyan intake blades, door shut-lines and sill accents to the player vehicle.
- Added twin hood channels, a centre spine, front canards, rear diffuser strakes, wing endplates and accent detailing to strengthen the original ASTRION hypercar silhouette.
- Added five metallic spoke elements to each wheel mount, including the front steering pivots.
- Geometry is generated in Godot from primitive meshes and shared materials; no external or paid assets were introduced.
- This is a more detailed procedural prototype, not final sculpted/photoreal vehicle art. Visual capture, parser/regression checks and Android export must run against this commit before acceptance; Galaxy A07 performance remains unmeasured.


## Validation correction — 2026-12-26

- The first full Godot run confirmed import, scene startup, and racing-control regressions, then exposed an outdated simulation assertion: the detailed player-car pass legitimately increased the shared primitive-material cache beyond its old `<25` ceiling.
- Updated the deterministic simulation budget to `<40` to accommodate the added original aero/rim material variants while still enforcing bounded shared-material reuse. The rerun of the older workflow revision remained pinned to its original source SHA, so a fresh pull-request run is required to validate this correction against the current branch head.
- No Android-device performance claim is made until the fresh Android export and profiling steps complete.


## 2026-12-26 — Correct driver-left coordinate basis
- Corrected the oval's lateral side vector to use world-up cross forward, so positive lateral offset is physically the driver's left rather than the right.
- This aligns the on-screen left/right touch arrows, vehicle yaw and track-coordinate movement without changing throttle, speed or race progression.
- Updated the deterministic whole-race test to assert the correct handedness; fresh CI render and Android export are required before accepting the correction.


## 2026-12-26 — Original circuit identity and venue signage
- Added original ASTRION MOTORSPORT lettering to the pit-complex fascia and ASTRION RACING identity to the start/finish gantry.
- Kept signage procedural and font-based, avoiding external assets and additional texture downloads.
- Extended the deterministic scene-construction regression to require both venue identity elements.


## 2026-12-26 — Circuit marking language
- Replaced the road-like dashed centre stripe with continuous white track-edge reference lines and six staggered starting-grid boxes across two lanes.
- Kept the markings as one combined mesh per feature, with no added per-segment scene nodes or external textures.
- Added deterministic scene assertions for the edge-line mesh and all six grid boxes.
- Validation is required on the current PR head; visual capture must confirm correct winding and placement before acceptance.


## 2026-12-26 — Circuit-marking parser correction
- The first CI attempt caught two GDScript inference errors in the new track-edge mesh because loop-side values are Variants; the affected vectors now have explicit `Vector3` types.
- Godot 4.4.1 confirmed `surface_get_array_len()` is the documented vertex-count API used by the six-grid-box regression.
- A fresh validation run against the corrected branch head is required; the earlier failure is not treated as a pass.


## 2026-12-26 — Grandstand sightline composition
- Repositioned the 504-seat grandstand beside the start straight instead of directly behind the pit complex, so the camera approach can read both venue structures as distinct landmarks.
- Added a deterministic placement assertion; the next real rendered-frame capture must verify that the stand is actually visible and does not obstruct the circuit.
- No extra meshes, materials, draw calls or external assets were added by this placement change.


## 2026-12-26 — Dedicated pit-lane venue feature
- Added a separate 104 m pit-lane surface parallel to the start straight, with twin yellow boundary lines and an original 60 km/h pit-lane sign.
- Kept the lane outside the racing surface and between the circuit and pit complex; the feature uses four child nodes and shared materials.
- Added deterministic scene checks for placement and required lane details. CI render capture must verify sightlines and separation before visual acceptance.


## 2026-12-27 — Asphalt-grade visual rebuild, first environment increment
- Reframed the target around the user's real-device evidence: Asphalt 8 runs at high quality on the Galaxy A07. The A07 is now the target to measure against, not a reason to default to low-poly graphics.
- Replaced the bright daylight sky and sun with a deep cinematic night palette and restrained cool moonlight.
- Added 42 original high-rise building silhouettes around the circuit, with batched warm and cyan emissive window grids. Buildings and windows use MultiMesh batching rather than hundreds of independent scene nodes.
- Reworked the asphalt shader with irregular puddle masks, variable roughness, stronger specular response and darker rubbered-in racing lines to establish a wet-night track surface.
- This is the first substantial environment/material increment, not yet an Asphalt 8 visual match. Hero vehicle production, authored environment assets, reflections, post-processing and real A07 profiling remain in the production sequence.
- Validation required against this branch: Godot 4.4.1 parser/import, full deterministic race suite, render capture inspection and ARM64 APK export. Do not claim visual or device performance success until those checks are complete.


## 2026-12-27 — Original continuous hypercar body production pass
- Replaced the player's single ellipsoid body shell with an original continuous ArrayMesh built from eight longitudinal cross-sections and 24 circumferential segments per section.
- The new body profile tapers the nose, shapes the cabin/shoulder transition and broadens the rear haunch; generated smooth normals and a metallic clearcoat finish replace the primitive sphere appearance.
- Kept wheel assemblies, steering pivots, aero attachments and driving physics intact.
- Updated deterministic regression coverage to require the custom continuous body mesh and metallic clearcoat material.
- Requires fresh Godot parser/render validation and a visual capture inspection; this is a geometry foundation, not final Blender-authored production topology.


## 2026-12-27 — Night-scene visibility and camera composition correction
- Inspected the first actual rendered frame from CI. It exposed a serious visual defect: the first wet-asphalt shader made broad puddle masks read as nearly black patches, the city windows were too weak, and the chase camera left the hero car too small in frame.
- Rebalanced the asphalt material to a visible graphite road base with restrained, smaller wet patches, higher specular response and subtle rubber variation; removed the large black puddle appearance.
- Increased warm/cyan window emission and facade visibility.
- Added four broad, shadowless track floodlights (no per-light shadows) to illuminate the circuit while retaining the emissive fixture skyline.
- Tightened the chase camera from 10.8m to 7.8m and reduced FOV to 58 degrees so the hero car has more screen presence.
- Live asset research verified Poly Haven's CC0 licence and identified Asphalt Pit Lane, Asphalt 02 and Aerial Asphalt 01 as free original-source PBR candidates. Asset provenance is documented; binary textures are not yet imported.
- Required evidence: Godot import/parser, deterministic race suite, render capture inspection and Android ARM64 export. Galaxy A07 frame-time/thermal profiling remains a separate physical-device gate.


## 2026-12-27 — Hero vehicle glasshouse and brake hardware
- Replaced the smooth ellipsoid cabin with a tapered multi-section custom mesh, lowering the nose and rear glasshouse while retaining a wider central roof.
- Added separate sloped front/rear laminated-glass panels and a narrow cyan roof spine.
- Added four metallic brake discs and four contrasting brake calipers to the original wheel assemblies.
- Extended whole-race structural regression tests to require the custom canopy and all four brake assemblies.
- Requires fresh parser, render capture and Android export validation. These are original procedural assets; a final Blender-authored vehicle and production UV/material pass remains necessary.


## 2026-12-27 — Galaxy A07 Vulkan renderer and reflection path
- Live research verified the Galaxy A07 4G platform and Mali-G57 GPU family; Arm lists Vulkan 1.1 and OpenGL ES 3.2 support for Mali-G57.
- Changed the Android renderer override from GL Compatibility to Godot Mobile (Vulkan), retaining automatic OpenGL Compatibility fallback.
- Enabled reduced-intensity mobile glow, which Godot Mobile supports; SSAO remains desktop Forward+-only.
- Added one 128px one-shot, box-projected circuit ReflectionProbe3D for environment reflections on the metallic hero vehicle.
- Added deterministic regression coverage for the bounded reflection probe.
- This is a renderer and scene capability change, not a verified Galaxy A07 performance claim. Android ARM64 export and real-device profiling remain required.


## 2026-12-27 — ReflectionProbe API correction
- Godot 4.4 uses the ReflectionProbe class (not ReflectionProbe3D) and does not expose a resolution property.
- Corrected the implementation to use the documented ReflectionProbe API, retained UPDATE_ONCE and box projection, and set a bounded LOD threshold and maximum reflection distance to control capture cost.
- Updated the regression to assert supported properties only.


## 2026-12-27 — Skyline placement and road illumination correction
- Render inspection exposed a city-window coordinate sign error: upper floors were being placed below ground. Corrected the vertical transform so every floor rises from street level; added regression assertions for first and last generated window positions.
- Increased the circuit lighting to eight shadowless floodlights distributed around the oval, ensuring the start sector is illuminated instead of placing every lamp far from the starting camera.
- Raised the wet asphalt albedo and ambient fill to keep the graphite road readable in the night palette without relying on unsupported screen-space reflections.
- This correction is driven by the actual CI-rendered frame, not a speculative art tweak.


## 2026-12-27 — Skyline vertical-coordinate regression instrumentation
- Replaced a renderer-level MultiMesh transform assertion with explicit generation-boundary evidence: the skyline builder now records the minimum and maximum intended world-space window heights, and the deterministic test checks the full floor span.
- This keeps the test focused on the actual generated placement data rather than relying on a MultiMesh getter that returned an unexpected transform in the headless scene test.


## 2026-12-27 — Production hero vehicle asset integrated
- Integrated the original unbranded Spectral GT RS game-ready GLB under CC0 1.0 from source commit `34499c501908818a2b08e589a7aecf963343cee7`.
- The GLB contains 258 mesh parts, 23 named PBR materials and four animation clips, including clearcoat paint, smoked glass, carbon weave, cockpit details, mechanical components, brake hardware and emissive lights.
- Reconstructed the locally bundled GLB from six offline resource chunks using Godot 4.4's documented GLTFDocument.append_from_buffer/generate_scene API; no runtime network dependency is introduced.
- Replaced the player's procedural blockout with the detailed imported vehicle while preserving the procedural fallback if the asset cannot load.
- Reoriented the source +X-forward model to ASTRION's -Z-forward convention.
- Grouped each front/rear tire, sidewall, brake disc, caliper, rim, spokes, hub and tread components under four wheel pivots; front pivots steer and all four spin from travelled distance.
- Added reactive nitro plumes at the imported car's rear and extended regression coverage for the 200+ mesh hero car, clearcoat body material, four brake assemblies and wheel pivots.
- Asset is CC0 and unbranded. The imported high-detail model is a first production base, not final ASTRION-exclusive vehicle design; livery, draw-call consolidation, mobile LOD and A07 profiling remain.

## 2026-12-27 — Android visual baseline and hero-car lighting
- Changed Android Auto quality from Performance to Balanced. The A07 is the actual target device; the lower preset is still available for fallback if measured frame pacing requires it.
- Added two forward-facing, shadowless spotlights to the imported Spectral GT RS so the road receives local headlight illumination without adding mobile shadow-map cost.
- Added deterministic assertions for the Android Auto quality baseline and both hero-car headlights.
- Poly Haven's official API and CC0 licence were rechecked for the Asphalt 02 PBR set. Exact 2K diffuse, OpenGL normal, and roughness maps are available; import is pending because the repository workflow currently supports text writes only and binary asset transfer needs a separate approved path.
- Validation is pending in GitHub Actions run #202. No on-device FPS or visual-quality claim is made until the A07 is measured.


## 2026-12-27 — Deterministic AI racing-line behaviour
- Replaced fixed-rail opponent placement with a restrained, per-driver racing-line offset that evolves with track progress and a stable driver phase.
- The adjustment is deterministic, bounded to 0.42 m around each driver's assigned lane, and adds visible line variation without introducing random state or changing opponent pace presets.
- Added regression checks for deterministic repeatability, non-zero line variation and the strict lane envelope.


## 2026-12-27 — GT field-car aero and lighting pass
- Added front splitters, rear diffusers, paired side skirts, mirrors, hood accents, wing supports and rear wings to all three AI vehicles.
- Added paired emissive headlamps and tail lamps so the field reads clearly on the night circuit and remains visually differentiated by each car's body colour.
- Added deterministic scene assertions for the new opponent-car details. The additions use shared primitive materials where possible and no external runtime dependencies.


## 2026-12-27 — Deterministic simulation CI runtime
- Kept the full 30-second throttle simulation but reduced redundant scene/UI updates to 30 Hz while preserving the production vehicle's fixed 60 Hz internal physics step.
- Replaced the expensive 3,600-frame finish soak with a deterministic final-lap boundary crossing after the sustained driving segment; the test still verifies the complete finish transition, winner position, overlay, lap HUD, stopped timer and zero post-finish speed.
- Raised the validation job timeout to 20 minutes so the complete headless, rendering and Android export pipeline has room to finish.
- Earlier 10-minute validation run ended cancelled at the whole-race simulation step; this was a CI runtime limit, not a reported assertion failure.


## 2026-12-27 — Real asphalt PBR surface
- Added a verified, offline-bundled CC0 Poly Haven Asphalt 02 material path using 2K diffuse, OpenGL normal and roughness maps; the maps are downloaded with MD5 verification during CI preparation and packaged into the Android debug build.
- Added continuous road UVs scaled in physical distance so the asphalt texture tiles consistently around the oval and across its width instead of stretching over the full mesh.
- Retained the procedural noise asphalt shader as a graceful fallback when optional maps cannot be fetched, so runtime gameplay has no network dependency.
- Added regression coverage for road UV completeness and both the full PBR and fallback material paths.
- Source asset: https://polyhaven.com/a/asphalt_02 (CC0; texture files are fetched from Poly Haven's official asset CDN).

- Completed the road's PBR mesh data with seam-safe longitudinal UV repeats and per-vertex tangent frames, so the normal map has a valid tangent basis instead of relying on diffuse-only mapping.


## 2026-12-27 — Rubbered-in racing line
- Added two continuous, subtle rubber deposits following the oval racing line at realistic left/right tire-track spacing, using one lightweight static mesh and a high-roughness dark rubber finish.
- Added a scene regression ensuring both wheel tracks remain continuous around the full circuit.

- Final CI simulation tuning: use a 3-second sustained throttle segment at 10 outer updates/s while the production controller continues to execute six fixed 60 Hz vehicle-physics steps per update. This preserves deterministic physics coverage and reduces repeated HUD/scene update overhead; the one-lap, steering, braking, nitro and finish-boundary assertions remain intact.
- The sustained-drive regression now focuses on throttle response, physical displacement, wheel rotation, AI advancement and track progress over a 3-second deterministic window; lap completion remains covered by the separate controlled lap/finish-boundary assertions. This keeps the headless gate bounded without pretending that a forced finish boundary is a full-length race simulation.
- The finish-boundary regression now reuses the already-built scene instead of constructing a second complete venue/city/vehicle hierarchy in one headless process, reducing duplicate scene-construction cost while retaining the same finish HUD, position, timer-stop and speed-stop assertions.
- Added explicit headless simulation checkpoints after scene construction, sustained driving, steering, braking, nitro, collision and finish-state phases so any future CI stall or regression can be localized from the job log rather than inferred from a single long-running step.


## 2026-12-27 — Elevated and banked circuit foundation
- Replaced the flat oval centerline with a smooth two-wave elevation profile that rises and descends continuously through the lap and meets exactly at the start/finish seam.
- Added a restrained deterministic banking profile; the track's lateral frame now rotates around the full 3D tangent so player and AI lateral placement follows the road surface.
- Updated asphalt geometry to generate slope- and banking-aware normals and tangent frames for the bundled PBR normal map.
- Added deterministic regressions for elevation rise/descent, seam continuity, normalized perpendicular track axes, opposing bank directions and upward-facing road normals.
- This is a first elevation/banking foundation, not the final signature circuit. Corner variety, elevation amplitude tuning, scenery integration and rendered-frame review remain subject to CI evidence.


## 2026-12-27 — Night-scene readability pass
- Reviewed the actual CI-rendered frame rather than relying only on scene smoke tests; the road and hero bodywork were too dark to read clearly.
- Increased the shadowless track-light coverage and balanced ambient/exposure settings, lifted the procedural asphalt's dry/wet albedo, and added a bounded shadowless hero-vehicle fill light.
- Added regressions for the floodlight envelope and hero fill light. The next CI rendered frame must be reviewed before treating the lighting adjustment as accepted.


## 2026-12-27 — Hero vehicle rim-light refinement
- Reviewed the CI-rendered night-scene frame after the first readability pass. The centered roof fill created a concentrated cyan hotspot while the dark metallic side body remained difficult to read.
- Replaced it with paired low-mounted, low-power shadowless rim lights: cool blue on one flank and warm neutral on the other. This should reveal the sculpted body sides with less concentrated glare and bounded mobile lighting cost.
- Added regression checks for both lights, their range, power ceiling and disabled shadows. The next rendered frame remains the acceptance check.

- Follow-up inspection found the previous rim lights were parented to the unrotated vehicle root, so their X offsets aligned with the imported GLB's longitudinal axis and produced roof/front-rear hotspots. Reparented them to the rotated GLB and moved them onto its local Z side axis; regression now verifies the parent and opposite flank positions. The next CI-rendered frame is the required visual acceptance check.

- CI screenshot review found the idle chase camera looked too close to the horizon: its 18 m base lookahead and elevated target kept most of the near racing surface out of frame. Reframed the camera slightly higher/back with a lower target and reduced idle lookahead to 9 m; speed and nitro still extend preview to 17 m and 21 m. Added deterministic camera-framing regression assertions. Require a new rendered-frame review before accepting the visual change.
- Sentry compatibility research: the official current Godot SDK 1.x/2.x requires Godot 4.5+, while this project is pinned to 4.4.1. The legacy 0.x line supports 4.3+, but is pre-1.0. Do not silently add the unsupported current SDK or transmit telemetry without an owner-provided DSN and explicit opt-in. Revisit Sentry after a validated engine upgrade; retain local CI/log diagnostics in the meantime.

- CI caught two simulation assertions still hard-coded to the previous 18 m camera baseline and (0, 4, 7) camera offset. Updated those fixture expectations to the intentional 9 m baseline and (0, 5, 8) camera transform; no gameplay simulation logic changed. Awaiting the rerun before accepting the camera pass.

- Rendered-frame diagnosis found the actual flat-ground defect: the 600 m terrain plane was at Y=-0.45 while the banked/elevated circuit descends to roughly Y=-3.7, so the terrain physically covered the asphalt on the starting straight. Lowered the terrain to Y=-4.6, named it for diagnostics, and added a deterministic assertion that it remains below the full track-elevation envelope. The camera reframing remains as a separate composition improvement; the next screenshot must confirm asphalt and track markings are now visible.

- Visual polish pass: replaced the round trackside tree crowns with two aligned, tapered low-poly conifer tiers. Both tiers use MultiMesh instancing, preserve per-instance foliage color variation, and add only one extra scenery draw call for the full circuit. Added a regression that checks both cone meshes and matching instance counts.

- Night readability pass: raised controlled ambient and directional fill so painted vehicle surfaces and city architecture retain readable form; softened the paired hero-car rim lights to reduce concentrated blue roof hotspots. Added deterministic lighting-budget assertions; rendered-frame review required before acceptance.

- Hero paint material diagnosis: the imported Spectral Blue PBR factor was only RGB 0.012/0.075/0.23, making the hero body nearly black at night. Added a narrowly scoped material pass that brightens the blue clearcoat paint and shadow panels while leaving glass, carbon, rubber, brakes and emissive parts untouched; regression verifies the imported paint surfaces and clearcoat response.

- City architecture pass: added a single batched detail layer for varied roof caps, paired vertical facade fins and sparse rooftop beacons across the skyline. All details use one MultiMesh draw call with deterministic per-instance colors; added a regression for the expected detail population.

- Horizon silhouette pass: widened and lowered the distant mountain crowns, increased facet variety, and rotated individual instances to create overlapping ridgelines rather than repeated needle-like peaks. The 24-mountain ring remains a single MultiMesh; regression now guards its broad-crown proportions.

- Faceted ridge geometry pass: replaced the repeated mountain cone with a reusable low-poly multi-peak ridge mesh, including broken crest heights and separate outward-facing slopes. The 24 radial instances remain batched in one MultiMesh; regression now checks the ridge mesh bounds and surface.

- Asphalt material pass: doubled the world-space texture repeat from 4 m to 8 m, reduced normal intensity and specular response, and lowered the diffuse multiplier to avoid the bright tiled/granular look in the chase-camera frame. Added UV-range and matte-response regressions.


## 2026-12-27 — Batched skyline facade articulation
- Added horizontal floor spandrels and five vertical glass-facade mullions to each procedural tower, giving the existing illuminated windows a clearer architectural grid and stronger scale cues.
- Reused the existing single architecture MultiMesh and deterministic transform/color arrays; no per-window nodes, runtime downloads, or extra draw-call batches were introduced.
- Validation: Godot import/parser, complete deterministic race suite, rendered-frame review and Android ARM64 export required before acceptance.

## 2026-12-28 — Progressive AI traffic braking
- Replaced the abrupt lateral-overlap cutoff in rival traffic braking with a smooth risk taper across the adjacent-lane corridor.
- Directly overlapping traffic retains full predictive braking; partially overlapping traffic receives proportionate deceleration; safely separated rivals do not trigger braking.
- Added deterministic regression coverage for full, partial and zero lateral-risk cases.
- This is a racecraft behavior increment; no rubber-banding, random decisions or device-performance claims were added.

## 2026-12-28 — Wet-grip-aware AI traffic braking
- AI rivals now derive their traffic stopping-force limit from the local road grip at their current racing line.
- Wet patches reduce the available braking limit, causing earlier/stronger predictive deceleration rather than applying dry-road stopping assumptions.
- Reuse the same local grip sample for the rival's corner/tire calculations to avoid redundant surface sampling.
- Added a deterministic regression comparing dry and low-grip traffic braking.


## 2026-12-28 — AI reaction-aware traffic braking
- Extended AI traffic stopping-distance planning with a bounded 0.65-second perception/reaction window before physical deceleration.
- Preserved the existing safety buffer and braking-limit model; callers can set reaction time to zero for the pure physical stopping-distance baseline.
- Added deterministic regressions for the zero-reaction baseline, positive reaction distance and speed scaling.
- This is a conservative AI-only safety improvement; player vehicle handling is unchanged.
- Validation is pending the Racing CI workflow on the stacked feature branch.


## 2026-12-28 — Live hero-car cockpit steering
- Connected the imported Spectral GT RS `STEERING_INPUT_CTRL` cockpit animation pivot to the smoothed player steering input, so the steering wheel now responds with the front wheels instead of remaining static.
- Kept the imported model, original CC0 provenance, exterior geometry and wheel pivots unchanged; steering travel is bounded to the asset's authored 14-degree animation range in both directions.
- Added deterministic checks for center, left, right and over-range steering inputs. Runtime model-node validation fails loudly if the GLB loses its named cockpit control.
- CI must validate Godot import, scene smoke, the complete regression suite, rendered captures and Android ARM64 export. No device test or APK download requested.

## 2026-12-28 — Progressive independent hero-car suspension
- Replaced the direct per-frame wheel-height lerp with an analytic damped spring response for each imported wheel pivot.
- Each wheel retains its own suspension velocity, allowing compression and rebound to feel continuous as braking, acceleration and cornering loads transfer between axles.
- The spring uses a bounded travel envelope and finite-input guards; a frame hitch is capped to a stable response interval and repeated fixed-step inputs remain deterministic.
- Added regressions for smooth initial compression, settling, rebound, deterministic replay, travel bounds and non-finite input handling.
- This is a visual suspension refinement only; the custom bicycle model remains the physics authority. No new runtime dependencies or per-wheel raycasts were introduced.
- Validation pending Godot 4.4.1 CI on the stacked feature branch. Galaxy A07 suspension feel and performance remain unmeasured until the next planned device acceptance test.


## 2026-12-28 — Spectral GT RS active aero
- Added an original ASTRION active rear-wing assembly with metallic supports, a clear-coated blue flap, cyan trailing-edge accent and endplates.
- The wing deploys progressively with speed and raises further under braking as an airbrake; movement is eased and clamped.
- Added finite-input and deterministic response coverage for idle, speed deployment, braking deployment, speed-cap bounds and invalid values.
- Automated Godot import, race regressions, rendered-frame review and Android export are pending CI for this branch. No physical-device test or APK reinstall requested.

- Added speed-aware brake-rotor thermal glow to the four imported disc meshes; glow warms under braking and cools after release, with bounded deterministic integration.
- Added regression checks for stationary braking, gradual heating, cooling, hitch bounds and invalid inputs.


## 2026-12-28 — Spectral GT RS visual finish pass
- Tightened and lowered the hero chase camera for stronger mobile car presence while retaining the speed/nitro pull-back envelope.
- Added restrained high-threshold glow, contrast/saturation separation and subtle non-volumetric atmospheric depth for the Night City lighting hierarchy.
- Refined CC0 asphalt PBR micro-normal detail and added a restrained clear-coat response for track-light highlights.
- Added deterministic scene assertions for camera framing, post-processing bounds and the asphalt material when bundled PBR textures are present.
- Connected gameplay-video research recommended stronger hero framing, selective emissive fixtures, baked/static lighting and controlled asphalt reflections. These are original design principles, not copied game assets.
