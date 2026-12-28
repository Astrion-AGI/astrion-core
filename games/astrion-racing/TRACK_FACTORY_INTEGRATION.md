# Track factory integration contract

These utilities are an isolated production foundation. The live oval scene remains authoritative until a separately reviewed migration is complete.

## Inputs
- `TrackDefinition.validate(definition)` must return `valid=true` before any mesh allocation.
- `centerline` is a closed, ordered `Array[Vector3]` in world-space metres.
- `road_width` is the full road width in metres.
- `checkpoints` and `sectors` are ordered centerline sample indices.
- `TrackDefinition.fingerprint(definition)` identifies the route and its race markers for deterministic caches.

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

## Integration rules
1. Keep generated resources in a route-fingerprint-named cache so a route edit cannot reuse stale geometry.
2. Assign shared mobile-safe materials; do not create a unique material per stripe segment.
3. Use one static collision body per coherent road section, not one body per triangle.
4. Add guard rails/barriers and runoff as separate modules so road mesh density remains bounded.
5. Preserve the existing oval fixture and compare lap completion, AI path continuity, checkpoints, minimap and race timing before switching the live scene.
6. Capture fixed camera views and measure draw calls, frame time and memory before accepting visual or performance claims.

## Current limitations
- The route schema currently stores centerline, constant road width, checkpoint indices and sector indices.
- Banking, per-sample width, surface zones, pit lane and scenery anchors are future schema extensions.
- Road normals are currently flat-up; banking-aware frame transport and smooth normals must be implemented before using steeply banked or strongly undulating routes.
- The generator is not yet wired into the live oval scene.

## Generated barrier and checkpoint placements
`TrackMeshGenerator.build_barrier_paths(definition, shoulder_width, barrier_height)` returns deterministic left/right guide-point arrays and matching travel tangents. It deliberately does not create a separate collision body per sample; callers should instance a small set of reusable barrier modules along each path and batch collision into coherent sections.

`TrackMeshGenerator.build_checkpoint_gates(definition, gate_height)` returns ordered transforms for the validated checkpoint indices. Each gate transform faces the direction of travel and includes a road-relative width and height. Gate visuals and trigger volumes remain caller-owned.

Both placement outputs include the source route fingerprint. Cache them with the road and kerb resources, and invalidate all dependent modules when the route or race markers change.
