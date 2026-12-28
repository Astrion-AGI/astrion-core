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
	var invalid := definition.duplicate(true)
	invalid["road_width"] = 0.0
	_assert(not Generator.build_road(invalid)["valid"], "Generator must refuse invalid definitions.")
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