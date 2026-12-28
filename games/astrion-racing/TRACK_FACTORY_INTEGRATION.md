# Track factory integration contract

These utilities are an isolated production foundation. The live oval scene remains authoritative until a separately reviewed migration is complete.

## Inputs
- `TrackDefinition.validate(definition)` must return `valid=true` before any mesh allocation.
- `centerline` is a closed, ordered `Array[Vector3]` in world-space metres.
- `road_width` is the full road width in metres.
- `checkpoints` and `sectors` are ordered centerline sample indices.
- `TrackDefinition.fingerprint(definition)` identifies the route and its race markers for deterministic caches.

## Distance-domain race progress
`TrackRaceProgressTracker.initialize(route, start_distance)` and `advance(state, route, current_distance, max_step_distance)` provide route-independent race marker events.
- Converts authored checkpoint and sector indices into cumulative route distances and emits crossed markers in travel order, including across the start/finish seam.
- Tracks lap count and total travelled distance without confusing a seam wrap with a full-lap distance jump.
- Rejects stale route state and implausible per-update distance discontinuities without mutating the caller's state.
- Returns explicit checkpoint, sector and lap events; timing, penalties and race rules remain owned by the consuming race manager. The tracker is data-only and does not replace the legacy oval race loop.

## Distance-domain AI pursuit
`TrackRoutePursuitController.calculate_controls(state, parameters, route)` provides a 3D pure-pursuit controller over the generalized route runtime.
- Uses nearest-route projection and speed-scaled lookahead rather than ellipse radii or track-angle assumptions.
- Uses route curvature and current surface grip for target-speed planning and returns throttle, brake and steering controls plus signed lateral error.
- The controller preserves the game's positive-left steering convention and is covered by left/right recovery-direction regressions.
- This controller is an isolated AI module; production opponent behaviour remains on the existing tactical racing stack until a separate integration review.

## Distance-domain gameplay route
`TrackRouteRuntime.build(definition, subdivisions_per_segment)` creates a closed-loop route table for distance-based gameplay:
- Cumulative segment distances support constant-speed progress, lap timing and marker crossing without treating ellipse angle as distance.
- Interpolated position, tangent, side, normal and curvature are sampled by route distance, with safe wrap at the start/finish seam.
- Nearest-segment projection maps world positions back to route distance for AI, minimap and recovery systems. Callers may pass the previous segment index to search a bounded local window; stale hints automatically fall back to a full route scan. The pursuit controller returns the next hint for reuse on the following frame.
- Runtime fingerprints and remapped checkpoint/sector indices remain tied to the authored source route. The route service is data-only and is not yet wired into the legacy oval gameplay loop.

## Editor-authored route import
`TrackCurveImporter.build(curve, road_width, sample_spacing, checkpoint_distances, sector_distances)` converts a closed editor-authored `Curve3D` into a validated versioned `TrackDefinition`.
- It samples the baked closed curve at a bounded, near-uniform spacing and maps checkpoint/sector distances into the resulting sample indices.
- Invalid/open curves, unsafe spacing, non-finite samples and duplicate or out-of-range markers are rejected before a definition is returned.
- The returned route fingerprint is deterministic for identical baked curve geometry and marker settings.

## Runtime circuit composition
`TrackFactoryRuntime.build(definition, options)` composes the validated factory outputs into a detached Node3D subtree:
- Indexed road mesh plus matching static concave collision.
- Separate material-ready red/white kerb surfaces and left/right runoff surfaces.
- Checkpoint marker nodes carrying source sample index, width and height metadata.
- Validated left/right barrier guide paths in the result for a caller-owned barrier system.
- Optional caller-supplied scenery MultiMesh batches.
The returned root is detached; the owning scene decides when to attach it. `TrackFactoryRuntime.build_from_curve(...)` combines Curve3D import and scene construction in one call, retaining the source-route fingerprint and import sample metadata. The existing oval scene is not replaced by this factory until the runtime integration is separately reviewed against race markers, AI pathing, physics and mobile frame-time budgets.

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
- `TrackMeshGenerator.build_road(definition, subdivisions_per_segment)` now accepts an opt-in subdivision count (1–16); the default remains 1 for compatibility. Values above 1 build both render and collision geometry from the same spline-resampled centerline, while retaining the authored route fingerprint. The regression suite covers four subdivisions and matching collision density.
- The sampler is data-only. Other geometry consumers may opt into its denser centerline after validating checkpoint mapping, AI path continuity and collision costs; the authored TrackDefinition remains unchanged.

## Generated road
`TrackMeshGenerator.build_road(definition)` returns:
- `mesh`: one indexed `ArrayMesh` surface with two vertices per centerline sample.
- `collision_faces`: triangle vertices in the same order as the visible road surface; pass to a `ConcavePolygonShape3D` only after physics suitability checks.
- `vertex_count`, `triangle_count`, and `route_fingerprint` for diagnostics and cache identity.

## Generated kerbs
`TrackMeshGenerator.build_kerbs(definition, kerb_width, kerb_height, stripe_length)` returns one `ArrayMesh` with up to two material-ready surfaces:
- `Kerb_Red` and `Kerb_White`, alternating by travelled distance rather than sample count.
- Both road edges are generated from the same centerline frame; triangle winding is corrected per side.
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
- The route schema currently stores centerline, constant road width, checkpoint indices and sector indices.
- Banking, per-sample width, surface zones and pit lane are future schema extensions.
- Road, kerb and runoff normals/offsets now follow the local centerline grade, so gently undulating routes receive consistent slope-aware lighting without floating runoff strips. Banking-aware frame transport and smooth corner joins remain future work before using steeply banked routes.
- The generators are not yet wired into the live oval scene.
