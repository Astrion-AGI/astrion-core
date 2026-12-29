# ASTRION Racing — free asset research

Research date: 2026-12-25  
Budget rule: $0; no asset purchases or paid subscriptions.  
Status: research plus verified integration. The CC0 Spectral GT RS hero model is integrated locally; Poly Haven asphalt PBR maps are prepared reproducibly by CI and retained as a procedural-fallback-safe build input. Candidate assets below remain research-only until their individual intake gates are completed.

## Candidate sources

### Kenney — Car Kit
- Source: https://kenney.nl/assets/car-kit
- Candidate use: temporary low-poly vehicles, traffic props and handling prototypes.
- Licence reported by the current asset catalogue: CC0-1.0; commercial use permitted and attribution optional.
- Evidence: https://github.com/TMHSDigital/Free-Game-Dev-Assets/blob/main/catalog/3d/kenney-car-kit.md
- Suitability: good for early prototyping and placeholder traffic; not a final high-detail supercar asset.
- Gate before import: re-check the licence on the original Kenney page, record the downloaded archive/version, and keep a local copy of the licence statement.

### Poly Haven
- Source: https://polyhaven.com/
- Licence: all published HDRIs, textures and 3D models are CC0; commercial use and redistribution are permitted without mandatory attribution.
- Licence details: https://polyhaven.com/en/license
- Candidate use: environment HDRIs, road/ground PBR textures, rocks, buildings and other scenery props where appropriate.
- Suitability: useful for environment dressing and materials; it is not a dedicated racing-vehicle library.
- Mobile caution: choose modest texture resolutions, compress textures, use LODs and avoid excessive overdraw. Do not import 8K/16K assets directly into the Android build without a measured need.

## Rendering strategy

- Desktop default: Godot Forward+ for the higher-fidelity PC target.
- Android override: Godot Compatibility renderer to retain a broad low-end device path, including older OpenGL-capable hardware.
- The Compatibility renderer has fewer advanced rendering features than Forward+, and shadow-casting lights are comparatively expensive. Keep the mobile scene to very few shadow-casting lights and expose conservative quality settings.
- This is a renderer configuration strategy, not a performance guarantee. Device profiling remains mandatory.

References:
- Godot renderer comparison: https://docs.godotengine.org/en/4.4/tutorials/rendering/renderers.html
- Godot mobile GPU optimization: https://docs.godotengine.org/en/4.5/tutorials/performance/gpu_optimization.html
- Godot Compatibility renderer lighting guidance: https://docs.godotengine.org/en/4.4/engine_details/architecture/internal_rendering_architecture.html

## Asset intake checklist

Before adding any third-party asset:
1. Verify the licence at the creator's original source, not only an aggregator.
2. Record source URL, creator, asset name/version, licence identifier and date checked.
3. Keep the licence/attribution text with the project even when attribution is optional.
4. Check trademarks, recognizable real-world vehicle branding and other rights separately from copyright licensing.
5. Create optimized mobile variants (texture sizes, mesh LODs, material count) and keep higher-quality desktop variants where practical.
6. Do not add paid, trial-only, subscription-gated or unclear-licence assets.

## Current decision

Use Kenney Car Kit only as a possible prototype placeholder after original-page licence verification. Use Poly Haven selectively for environment assets. The eventual hero car and signature track should be original ASTRION designs, authored in Blender or sourced only from assets whose licences and technical quality are verified.


## Verified Poly Haven road materials — 2026-12-27

The official Poly Haven catalogue and licence page were checked live on 2026-12-27:
- Official texture catalogue: https://polyhaven.com/textures
- Official licence: https://polyhaven.com/license — Poly Haven states that its HDRIs, textures and 3D models are CC0, including commercial use and redistribution.
- Official road-texture API: https://api.polyhaven.com/assets?categories=road&type=textures
- **Asphalt Pit Lane**: https://polyhaven.com/a/asphalt_pit_lane — official API lists 1K/2K/4K/8K diffuse, normal, roughness and ARM maps; strong candidate for pit lane and track service roads.
- **Asphalt 02**: https://polyhaven.com/a/asphalt_02 — weathered grey asphalt with gritty coarse aggregate and cracks; candidate for racing surface.
- **Aerial Asphalt 01**: https://polyhaven.com/a/aerial_asphalt_01 — worn road with subtle cracks and tire marks; candidate for distant/large-scale road variation.
- API file manifests: https://api.polyhaven.com/files/asphalt_pit_lane and https://api.polyhaven.com/files/asphalt_02.

No texture files have yet been committed to the game. The current mobile shader remains a procedural fallback until compact 1K/2K maps can be imported and validated in the Android export. Never ship an external runtime download dependency.


## Galaxy A07 renderer evidence — 2026-12-27

- Samsung's official Galaxy A07 4G page identifies the 6 nm processor and memory configuration, but does not list the GPU model: https://www.samsung.com/ae/business/smartphones/galaxy-a/galaxy-a07-black-128gb-sm-a075fzkgmea/
- Independent A07 4G specifications identify MediaTek Helio G99 and Arm Mali-G57 MC2: https://www.gsmarena.com/samsung_galaxy_a07-14066.php and https://www.devicespecifications.com/en/model/c15264e2
- Arm's official Mali-G57 page lists Vulkan 1.1 and OpenGL ES 3.2 support: https://cms.developer.arm.com/ip-products/graphics-and-multimedia/mali-gpus/mali-g57-gpu
- Godot documents Mobile as Vulkan-based and intended for newer mobile hardware; Compatibility uses OpenGL for wider support: https://docs.godotengine.org/en/stable/tutorials/rendering/renderers.html
- Decision: Android targets Godot Mobile with OpenGL Compatibility fallback enabled. This is evidence-informed, not proof of the A07's active driver or actual frame rate.


## Integrated original hero vehicle — Spectral GT RS (CC0)

- Source repository: https://github.com/JaronKBragg7337/spectral-gt-rs
- Source commit pinned at integration: `34499c501908818a2b08e589a7aecf963343cee7`
- Asset: `spectral_gt_rs_game_ready.glb` (4,688,844 bytes), stored as six local base64 resource chunks and reconstructed offline by Godot's GLTFDocument.
- Licence: CC0 1.0 Universal, public domain dedication: https://creativecommons.org/publicdomain/zero/1.0/
- The model is unbranded and includes 258 meshes, 23 named PBR materials, and four animation clips. The GLB uses KHR_materials_clearcoat, KHR_materials_transmission and KHR_materials_emissive_strength.
- The asset author documents a Blender source scene, separate body/glass/aero/wheel/brake/cockpit/light components and a game-oriented GLB export. The ASTRION integration rotates its +X-forward source orientation to the game's -Z-forward convention and groups all four wheel assemblies for steering and spin animation.
- No Ferrari, Lamborghini, or other third-party brand model is used as the ASTRION hero vehicle. The included CC0 asset is a generic original sports-car design; credit is retained even though CC0 does not require it.
- Mobile optimization is still required: the model's detailed geometry is retained for the hero-car quality pass, and draw-call consolidation/LOD profiling is the next engineering step.
