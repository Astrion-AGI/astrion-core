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
		_assert(_road_normals_are_finite_and_unit(result["mesh"]), "Road vertex normals must be finite unit vectors.")
	var graded := definition.duplicate(true)
	var graded_points: Array[Vector3] = []
	for index in range(COUNT):
		var point: Vector3 = points[index]
		var angle := TAU * float(index) / float(COUNT)
		graded_points.append(Vector3(point.x, 3.0 * sin(angle), point.z))
	graded["centerline"] = graded_points
	var graded_result: Dictionary = Generator.build_road(graded)
	_assert(graded_result["valid"], "A valid gently undulating route must generate road geometry.")
	if graded_result["valid"]:
		_assert(_road_normals_follow_grade(graded_result["mesh"]), "Road normals must tilt with the route grade instead of remaining world-up.")
	var banked := definition.duplicate(true)
	banked["bank_angles_degrees"] = []
	for index in range(COUNT):
		banked["bank_angles_degrees"].append(8.0)
	var banked_road: Dictionary = Generator.build_road(banked)
	_assert(banked_road["valid"], "A valid per-sample bank profile must generate road geometry.")
	if banked_road["valid"]:
		var banked_arrays: Array = banked_road["mesh"].surface_get_arrays(0)
		var banked_vertices: PackedVector3Array = banked_arrays[Mesh.ARRAY_VERTEX]
		var banked_normals: PackedVector3Array = banked_arrays[Mesh.ARRAY_NORMAL]
		_assert(banked_vertices[1].y > banked_vertices[0].y, "Positive bank must raise the driver's right road edge.")
		_assert(banked_normals[0].x < -0.05 and banked_normals[0].y > 0.9, "Road normals must rotate with the banked surface.")
		_assert(banked_road["banked_sample_count"] == COUNT, "Road output must report all banked samples.")
	var smooth_road: Dictionary = Generator.build_road(definition, 4)
	_assert(smooth_road["valid"], "Opt-in spline sampling must generate road geometry.")
	if smooth_road["valid"]:
		_assert(smooth_road["sample_count"] == COUNT * 4, "Spline-smoothed road must use four geometry samples per authored segment.")
		_assert(smooth_road["vertex_count"] == COUNT * 8, "Spline-smoothed road must preserve two vertices per sampled point.")
		_assert(smooth_road["collision_faces"].size() == COUNT * 24, "Spline-smoothed collision faces must match the denser rendered road.")
		_assert(smooth_road["route_fingerprint"] == Route.fingerprint(definition), "Smoothed geometry must retain the authored route fingerprint.")
		_assert(_road_normals_are_finite_and_unit(smooth_road["mesh"], COUNT * 8), "Spline-smoothed road normals must remain finite and normalized.")
	_assert(not Generator.build_road(definition, 0)["valid"], "Road generator must reject zero spline subdivisions.")
	_assert(not Generator.build_road(definition, 17)["valid"], "Road generator must reject excessive spline subdivisions.")
	var banked_smooth: Dictionary = Generator.build_road(banked, 4)
	_assert(banked_smooth["valid"], "Spline resampling must preserve a valid bank profile.")
	if banked_smooth["valid"]:
		_assert(banked_smooth["banked_sample_count"] == COUNT * 4, "Spline sampling must interpolate banking to every generated sample.")
		var smooth_banked_arrays: Array = banked_smooth["mesh"].surface_get_arrays(0)
		var smooth_banked_vertices: PackedVector3Array = smooth_banked_arrays[Mesh.ARRAY_VERTEX]
		_assert(smooth_banked_vertices[1].y > smooth_banked_vertices[0].y, "Spline road must preserve the bank direction at the route seam.")
	var invalid_bank_count := banked.duplicate(true)
	invalid_bank_count["bank_angles_degrees"].pop_back()
	_assert(not Route.validate(invalid_bank_count)["valid"], "Route validator must reject a bank profile with the wrong sample count.")
	var excessive_bank := banked.duplicate(true)
	excessive_bank["bank_angles_degrees"][12] = 45.0
	_assert(not Route.validate(excessive_bank)["valid"], "Route validator must reject banking beyond the safe envelope.")
	var changed_bank := banked.duplicate(true)
	changed_bank["bank_angles_degrees"][12] = 7.0
	_assert(Route.fingerprint(banked) != Route.fingerprint(changed_bank), "Banking changes must invalidate the route fingerprint.")
	var kerbs: Dictionary = Generator.build_kerbs(definition)
	_assert(kerbs["valid"], "Valid route must generate raised kerb strips.")
	if kerbs["valid"]:
		_assert(kerbs["surface_count"] == 2, "Kerb mesh must expose separate red and white material surfaces.")
		_assert(kerbs["mesh"].get_surface_count() == 2, "Kerb mesh must contain both alternating stripe groups.")
	var graded_runoff: Dictionary = Runoff.build(graded)
	_assert(graded_runoff["valid"], "Runoff must generate on a graded route.")
	if graded_runoff["valid"]:
		_assert(_mesh_has_grade_aware_normals(graded_runoff["mesh"]), "Runoff normals must follow the local road grade.")
	var graded_kerbs: Dictionary = Generator.build_kerbs(graded)
	_assert(graded_kerbs["valid"], "Kerbs must generate on a graded route.")
	if graded_kerbs["valid"]:
		_assert(_mesh_has_grade_aware_normals(graded_kerbs["mesh"]), "Kerb top normals must follow road grade for slope-aware lighting.")
	var banked_kerbs: Dictionary = Generator.build_kerbs(banked)
	_assert(banked_kerbs["valid"], "Kerbs must follow a valid banked route.")
	if banked_kerbs["valid"]:
		var banked_kerb_arrays: Array = banked_kerbs["mesh"].surface_get_arrays(0)
		var banked_kerb_normals: PackedVector3Array = banked_kerb_arrays[Mesh.ARRAY_NORMAL]
		_assert(banked_kerb_normals[0].x < -0.05, "Kerb top normals must follow the banked road plane.")
	var banked_runoff: Dictionary = Runoff.build(banked)
	_assert(banked_runoff["valid"], "Runoff must follow a valid banked route.")
	if banked_runoff["valid"]:
		var banked_runoff_arrays: Array = banked_runoff["mesh"].surface_get_arrays(0)
		var banked_runoff_normals: PackedVector3Array = banked_runoff_arrays[Mesh.ARRAY_NORMAL]
		_assert(banked_runoff_normals[0].x < -0.05, "Runoff normals must follow the banked road plane.")
	var barriers: Dictionary = Generator.build_barrier_paths(definition)
	_assert(barriers["valid"], "Valid route must generate barrier placement paths.")
	if barriers["valid"]:
		_assert(barriers["left_points"].size() == COUNT and barriers["right_points"].size() == COUNT, "Both barrier paths must preserve route sample count.")
		_assert(barriers["left_tangents"].size() == COUNT and barriers["right_tangents"].size() == COUNT, "Barrier paths must include deterministic orientation vectors.")
		_assert(barriers["route_fingerprint"] == Route.fingerprint(definition), "Barrier paths must identify their source route.")
	var banked_barriers: Dictionary = Generator.build_barrier_paths(banked)
	_assert(banked_barriers["valid"], "Barrier guides must follow a valid banked route.")
	if banked_barriers["valid"]:
		_assert(banked_barriers["right_points"][0].y > banked_barriers["left_points"][0].y, "Positive bank must raise the right-side barrier guide.")
	var gates: Dictionary = Generator.build_checkpoint_gates(definition)
	_assert(gates["valid"], "Valid checkpoint markers must generate gate placements.")
	if gates["valid"]:
		_assert(gates["gates"].size() == 4, "One gate placement must be generated for every checkpoint.")
		_assert(gates["gates"][0]["sample_index"] == 0, "Gate placements must preserve checkpoint order.")
	var banked_gates: Dictionary = Generator.build_checkpoint_gates(banked)
	_assert(banked_gates["valid"], "Checkpoint gates must generate on a banked route.")
	if banked_gates["valid"]:
		_assert(banked_gates["gates"][0]["transform"].basis.y.x < -0.05, "Checkpoint gate orientation must follow the banked road normal.")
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


func _mesh_has_grade_aware_normals(mesh: ArrayMesh) -> bool:
	var found_tilted := false
	for surface_index in range(mesh.get_surface_count()):
		var arrays: Array = mesh.surface_get_arrays(surface_index)
		var normals: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
		for normal in normals:
			if not is_finite(normal.x) or not is_finite(normal.y) or not is_finite(normal.z) or normal.y <= 0.0:
				return false
			if Vector2(normal.x, normal.z).length() > 0.01:
				found_tilted = true
	return found_tilted

func _road_normals_are_finite_and_unit(mesh: ArrayMesh, expected_vertex_count: int = COUNT * 2) -> bool:
	var arrays: Array = mesh.surface_get_arrays(0)
	var normals: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
	for normal in normals:
		if not is_finite(normal.x) or not is_finite(normal.y) or not is_finite(normal.z):
			return false
		if not is_equal_approx(normal.length(), 1.0):
			return false
	return normals.size() == expected_vertex_count

func _road_normals_follow_grade(mesh: ArrayMesh) -> bool:
	var arrays: Array = mesh.surface_get_arrays(0)
	var normals: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
	var has_tilted_normal := false
	for normal in normals:
		if normal.y <= 0.0:
			return false
		if Vector2(normal.x, normal.z).length() > 0.01:
			has_tilted_normal = true
	return has_tilted_normal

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
