extends SceneTree

const Route = preload("res://scripts/track/track_definition.gd")
const Generator = preload("res://scripts/track/track_mesh_generator.gd")
const COUNT := 128

func _initialize() -> void:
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
		var arrays: Array = result["mesh"].surface_get_arrays(0)
		var flat_normals: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
		_assert(flat_normals[0].dot(Vector3.UP) > 0.99, "Unbanked road normals must remain upward-facing.")
	var banked := definition.duplicate(true)
	banked["bank_angles_degrees"] = []
	for index in range(COUNT):
		banked["bank_angles_degrees"].append(8.0)
	var banked_result: Dictionary = Generator.build_road(banked)
	_assert(banked_result["valid"], "A bounded bank profile must generate road geometry.")
	if banked_result["valid"]:
		var banked_arrays: Array = banked_result["mesh"].surface_get_arrays(0)
		var banked_vertices: PackedVector3Array = banked_arrays[Mesh.ARRAY_VERTEX]
		var banked_normals: PackedVector3Array = banked_arrays[Mesh.ARRAY_NORMAL]
		_assert(banked_vertices[1].y > banked_vertices[0].y, "Positive bank must raise the driver's right road edge.")
		_assert(banked_normals[0].x < -0.05 and banked_normals[0].y > 0.9, "Positive bank must rotate the surface normal with the road plane.")
		_assert(banked_result["banked_sample_count"] == COUNT, "Generator must report the number of banked samples.")
		var changed_bank := banked.duplicate(true)
		changed_bank["bank_angles_degrees"][0] = 7.0
		_assert(Route.fingerprint(banked) != Route.fingerprint(changed_bank), "Changing bank must invalidate the route fingerprint.")
	var invalid := definition.duplicate(true)
	invalid["road_width"] = 0.0
	_assert(not Generator.build_road(invalid)["valid"], "Generator must refuse invalid definitions.")
	var missing_bank := banked.duplicate(true)
	missing_bank["bank_angles_degrees"].pop_back()
	_assert(not Route.validate(missing_bank)["valid"], "Validator must reject a bank profile with the wrong sample count.")
	var excessive_bank := banked.duplicate(true)
	excessive_bank["bank_angles_degrees"][12] = 45.0
	_assert(not Route.validate(excessive_bank)["valid"], "Validator must reject excessive banking.")
	if _failed:
		quit(1)
		return
	print("ASTRION TrackMeshGenerator regression checks passed")
	quit(0)

var _failed := false
func _assert(condition: bool, message: String) -> void:
	if not condition:
		_failed = true
		push_error("TrackMeshGenerator regression failed: " + message)
