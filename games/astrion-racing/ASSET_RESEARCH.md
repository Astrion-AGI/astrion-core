# ASTRION Racing — free asset research

Research date: 2026-12-25  
Budget rule: $0; no asset purchases or paid subscriptions.  
Status: research only — no third-party assets have been downloaded or imported yet.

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
