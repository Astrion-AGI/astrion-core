extends SceneTree

const Route = preload("res://scripts/track/track_definition.gd")
const Generator = preload("res://scripts/track/track_mesh_generator.gd")
const Runoff = preload("res://scripts/track/track_runoff_generator.gd")
const COUNT := 128

func _initialize() -> void:
	_run_regressions()

func _run_regressions() -> void:
	var points: Array[Vector3] = []
	for index in range(COUNT):
		var angle := TAU * float(index) / float(COUNT)
		points.append(Vector3(112.0 * cos(angle), 0.0, 158.0 * sin(angle)))
	var definition := {"version": Route.CURRENT_VERSION, "road_width": 18.0, "centerline": points, "checkpoints": [0, 32, 64, 96], "sectors": [42, 85]}
	var result: Dictionary = Generator.build_road(definition)
	_assert(result["valid"], "Valid oval route must generate road geometry.")
	if result["valid"]:
		_assert(result["vertex_count"] == COUNT * 2, "Road mesh must have two vertices per route sample.")
		_assert(result["triangle_count"] == COUNT * 2, "Closed road mesh must have two triangles per segment.")
		_assert(result["collision_faces"].size() == COUNT * 6, "Collision faces must match rendered road triangles.")
		_assert(result["mesh"] is ArrayMesh and result["mesh"].get_surface_count() == 1, "Generator must return one indexed road surface.")
		_assert(result["route_fingerprint"] == Route.fingerprint(definition), "Generated geometry must identify its source route.")
	var kerbs: Dictionary = Generator.build_kerbs(definition)
	_assert(kerbs["valid"], "Valid route must generate raised kerb strips.")
	if kerbs["valid"]:
		_assert(kerbs["surface_count"] == 2, "Kerb mesh must expose separate red and white material surfaces.")
		_assert(kerbs["mesh"].get_surface_count() == 2, "Kerb mesh must contain both alternating stripe groups.")
	var barriers: Dictionary = Generator.build_barrier_paths(definition)
	_assert(barriers["valid"], "Valid route must generate barrier placement paths.")
	if barriers["valid"]:
		_assert(barriers["left_points"].size() == COUNT and barriers["right_points"].size() == COUNT, "Both barrier paths must preserve route sample count.")
		_assert(barriers["left_tangents"].size() == COUNT and barriers["right_tangents"].size() == COUNT, "Barrier paths must include deterministic orientation vectors.")
		_assert(barriers["route_fingerprint"] == Route.fingerprint(definition), "Barrier paths must identify their source route.")
	var gates: Dictionary = Generator.build_checkpoint_gates(definition)
	_assert(gates["valid"], "Valid checkpoint markers must generate gate placements.")
	if gates["valid"]:
		_assert(gates["gates"].size() == 4, "One gate placement must be generated for every checkpoint.")
		_assert(gates["gates"][0]["sample_index"] == 0, "Gate placements must preserve checkpoint order.")
	var runoff: Dictionary = Runoff.build(definition)
	_assert(runoff["valid"], "Valid route must generate runoff surfaces.")
	if runoff["valid"]:
		_assert(runoff["surface_count"] == 2, "Runoff must be batched into left and right material surfaces.")
		_assert(runoff["vertex_count"] == COUNT * 4, "Runoff must use two vertices per side and route sample.")
		_assert(runoff["triangle_count"] == COUNT * 4, "Both closed runoff strips must have two triangles per segment.")
		_assert(runoff["route_fingerprint"] == Route.fingerprint(definition), "Runoff must identify its source route.")
		_assert(_surface_faces_up(runoff["mesh"], 0), "Left runoff triangles must face upward.")
		_assert(_surface_faces_up(runoff["mesh"], 1), "Right runoff triangles must face upward.")
	_assert(not Runoff.build(definition, 40.0)["valid"], "Runoff generator must reject excessive width.")
	var invalid_barrier: Dictionary = Generator.build_barrier_paths(definition, 30.0)
	_assert(not invalid_barrier["valid"], "Barrier generator must reject unsafe shoulder offsets.")
	var invalid_gate: Dictionary = Generator.build_checkpoint_gates(definition, 40.0)
	_assert(not invalid_gate["valid"], "Checkpoint generator must reject unsafe gate heights.")
	var invalid_kerb_width: Dictionary = Generator.build_kerbs(definition, 8.0)
	_assert(not invalid_kerb_width["valid"], "Kerb generator must reject unsafe kerb widths.")
	var loose_closure := definition.duplicate(true)
	loose_closure["centerline"][loose_closure["centerline"].size() - 1] = loose_closure["centerline"][0] + Vector3(0.0, 0.0, 25.0)
	_assert(not Route.validate(loose_closure)["valid"], "Route validator must reject a closure gap disproportionate to route sample spacing.")
	var invalid := definition.duplicate(true)
	invalid["road_width"] = 0.0
	_assert(not Generator.build_road(invalid)["valid"], "Generator must refuse invalid definitions.")
	if _failed:
		quit(1)
		return
	print("ASTRION TrackMeshGenerator regression checks passed")
	quit(0)

func _surface_faces_up(mesh: ArrayMesh, surface_index: int) -> bool:
	var arrays: Array = mesh.surface_get_arrays(surface_index)
	var vertices: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var indices: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
	for offset in range(0, indices.size(), 3):
		var a: Vector3 = vertices[indices[offset]]
		var b: Vector3 = vertices[indices[offset + 1]]
		var c: Vector3 = vertices[indices[offset + 2]]
		if (b - a).cross(c - a).y <= 0.0:
			return false
	return true

var _failed := false
func _assert(condition: bool, message: String) -> void:
	if not condition:
		_failed = true
		push_error("TrackMeshGenerator regression failed: " + message)
