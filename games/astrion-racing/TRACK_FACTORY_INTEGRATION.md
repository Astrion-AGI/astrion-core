# Track factory integration contract

These utilities are an isolated production foundation. The live oval scene remains authoritative until a separately reviewed migration is complete.

## Inputs
- `TrackDefinition.validate(definition)` must return `valid=true` before any mesh allocation.
- `centerline` is a closed, ordered `Array[Vector3]` in world-space metres.
- `road_width` is the full road width in metres.
- `bank_angles_degrees` is optional; when present it contains one finite value per centerline sample, bounded to +/-18 degrees. Positive bank raises the driver's right edge; negative bank raises the left edge.
- `checkpoints` and `sectors` are ordered centerline sample indices.
- `TrackDefinition.fingerprint(definition)` includes centerline, banking and race markers for deterministic caches.

## Runtime circuit composition
`TrackFactoryRuntime.build(definition, options)` composes the validated factory outputs into a detached Node3D subtree:
- Indexed road mesh plus matching static concave collision.
- Separate material-ready red/white kerb surfaces and left/right runoff surfaces.
- Checkpoint marker nodes carrying source sample index, width and height metadata.
- Validated left/right barrier guide paths in the result for a caller-owned barrier system.
- Optional caller-supplied scenery MultiMesh batches.
The returned root is detached; the owning scene decides when to attach it. The existing oval scene is not replaced by this factory until the runtime integration is separately reviewed against race markers, AI pathing, physics and mobile frame-time budgets.

## Scenery MultiMesh materialization
`SceneryMultiMeshBuilder.build(batch_result, mesh_catalog)` turns the bounded asset-keyed planner output into a Node3D containing one `MultiMeshInstance3D` per planned batch.
- Callers provide already-loaded Mesh resources keyed by the exact asset IDs used by the planner; the builder performs no resource loading, network access or scene instantiation from untrusted paths.
- Full 3D transforms are preserved, batches remain capped at 1,024 instances, and malformed/missing resources or non-finite transforms fail closed.
- The returned root can be attached to a track scene by its owner after validating the route and placement fingerprints. The builder intentionally creates no physics bodies; scenery collision should use a separately budgeted, selective system.

## Closed-track spline sampling
`TrackSplineSampler.build(definition, subdivisions_per_segment)` creates a deterministic Catmull-Rom resampling of the validated closed centerline.
- Each source segment is subdivided uniformly; the default is four output samples per authored segment.
- The output preserves each authored anchor at segment boundaries and wraps smoothly across the start/finish seam.
- Checkpoint and sector indices are remapped exactly into the denser sample space, preserving race-marker positions for downstream consumers.
- Output is capped at 20,000 samples and carries both source-route and sampling-settings fingerprints.
- Optional banking is interpolated linearly between authored samples into the same spline sample space; no bank profile means a flat cross-section.
- `TrackMeshGenerator.build_road(definition, subdivisions_per_segment)` accepts an opt-in subdivision count (1–16); the default remains 1 for compatibility. Values above 1 build both render and collision geometry from the same spline-resampled centerline and bank profile, while retaining the authored route fingerprint. The regression suite covers four subdivisions and matching collision density.
- The sampler is data-only. Other geometry consumers may opt into its denser centerline after validating checkpoint mapping, AI path continuity and collision costs; the authored TrackDefinition remains unchanged.

## Generated road
`TrackMeshGenerator.build_road(definition)` returns:
- `mesh`: one indexed `ArrayMesh` surface with two vertices per centerline sample.
- `collision_faces`: triangle vertices in the same order as the visible road surface; pass to a `ConcavePolygonShape3D` only after physics suitability checks.
- The road frame rotates each sample's lateral axis around its tangent by the authored bank angle. Surface normals, collision vertices and visible vertices share that same frame.
- `banked_sample_count`, `vertex_count`, `triangle_count`, and `route_fingerprint` for diagnostics and cache identity.

## Generated kerbs
`TrackMeshGenerator.build_kerbs(definition, kerb_width, kerb_height, stripe_length)` returns one `ArrayMesh` with up to two material-ready surfaces:
- `Kerb_Red` and `Kerb_White`, alternating by travelled distance rather than sample count.
- Both road edges are generated from the same bank-aware centerline frame; triangle winding is corrected per side.
- Barrier guide offsets and checkpoint gate orientation follow the banked road normal; runoff drop is applied along that normal.
- Caller owns material assignment and collision policy.

## Generated runoff
`TrackRunoffGenerator.build(definition, runoff_width, drop)` returns one `ArrayMesh` with two batched surfaces:
- `Runoff_Left` and `Runoff_Right`, each spanning from the road edge to the requested runoff width.
- UV distance follows travelled route distance, so materials can use repeatable gravel/asphalt textures.
- The optional drop offsets runoff slightly below the road surface to avoid z-fighting.
- Geometry is batched per side; do not create a node per route sample.
- Caller owns material assignment, collision policy and surface-zone metadata.

## Generated barrier and checkpoint placements
`TrackMeshGenerator.build_barrier_paths(definition, shoulder_width, barrier_height)` returns deterministic left/right guide-point arrays and matching travel tangents. It deliberately does not create a separate collision body per sample; callers should instance a small set of reusable barrier modules along each path and batch collision into coherent sections.

`TrackMeshGenerator.build_checkpoint_gates(definition, gate_height)` returns ordered transforms for the validated checkpoint indices. Each gate transform faces the direction of travel and includes a road-relative width and height. Gate visuals and trigger volumes remain caller-owned.

## Generated scenery anchors
`SceneryAnchorGenerator.build(definition, spacing, shoulder_offset)` emits paired left/right placement transforms at fixed route-distance intervals. Each anchor includes position, transform, travel tangent, side, route distance and stable index. The result includes route length, route fingerprint and a placement-settings fingerprint.
- Spacing is bounded to 4–100 m; shoulder offset is bounded to 1–100 m.
- Output is capped at 10,000 anchors and is data only: it does not instantiate one node per decoration.
- Consumers should group anchors by reusable asset and use `MultiMeshInstance3D` or shared PackedScenes with bounded batching/LOD.
- Cache placement output by both route and placement fingerprints; invalidate it when either changes.

## Scenery batching for mobile rendering
`SceneryBatchPlanner.build(anchor_result, asset_ids, batch_size)` converts validated anchor output into deterministic, asset-keyed transform batches.
- Supply a catalog of unique, non-empty asset IDs that map to reusable scenery meshes or scenes in the consuming game layer.
- Each output batch contains one asset ID and no more than the configured number of transforms (16–1024; default 256).
- Stable per-placement yaw and scale variation is derived from the placement fingerprint and anchor index; identical inputs reproduce identical batches.
- The planner returns transforms only. The scene layer owns mesh/material loading and creates one `MultiMeshInstance3D` per batch, not one node per decoration.
- Keep collision separate from decorative MultiMeshes; only gameplay-relevant barriers and signs should receive collision.

## Integration rules
1. Keep generated resources in a route-fingerprint-named cache so a route edit cannot reuse stale geometry.
2. Assign shared mobile-safe materials; do not create a unique material per stripe segment.
3. Use one static collision body per coherent road section, not one body per triangle.
4. Add guard rails/barriers, runoff and scenery as separate modules so road mesh density remains bounded.
5. Preserve the existing oval fixture and compare lap completion, AI path continuity, checkpoints, minimap and race timing before switching the live scene.
6. Capture fixed camera views and measure draw calls, frame time and memory before accepting visual or performance claims.

## Current limitations
- The route schema stores centerline, constant road width, optional per-sample banking, checkpoint indices and sector indices. Per-sample width, surface zones and pit lane remain future schema extensions.
- Banking is bounded to +/-18 degrees and uses a tangent-rotated lateral frame. This is suitable for the current smooth circuit profiles; a parallel-transport frame and explicit corner-join/self-intersection validation remain required before steep or rapidly changing bank profiles.
- The generators are not yet wired into the live oval scene.
