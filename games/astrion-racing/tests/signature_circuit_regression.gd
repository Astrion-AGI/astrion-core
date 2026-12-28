extends SceneTree

const Route = preload("res://scripts/track/signature_circuit_definition.gd")
const Factory = preload("res://scripts/track/track_factory_runtime.gd")
const TrackDefinitionContract = preload("res://scripts/track/track_definition.gd")
const SAMPLE_COUNT := 256

func _initialize() -> void:
	var definition: Dictionary = Route.build_definition()
	var validation: Dictionary = TrackDefinitionContract.validate(definition)
	_assert(validation["valid"], "Harbourline route must satisfy the shared TrackDefinition contract: %s" % str(validation["errors"]))
	_assert(definition["route_id"] == Route.ROUTE_ID, "Signature route must expose its stable route identity.")
	_assert(definition["centerline"].size() == SAMPLE_COUNT, "Signature route must preserve its deterministic source sample count.")
	_assert(definition["bank_angles_degrees"].size() == SAMPLE_COUNT, "Signature route must provide one bank value per source sample.")
	_assert(definition["landmark_sections"].size() == 4, "The circuit must expose four authored landmark sections.")
	_assert(_has_no_self_intersections(definition["centerline"]), "Signature route must not self-intersect in the horizontal plane.")
	var route_length := _route_length(definition["centerline"])
	_assert(route_length > 1500.0 and route_length < 4000.0, "Signature circuit length must remain within the authored 1.5–4 km design envelope.")
	_assert(Route.build_definition()["centerline"] == definition["centerline"], "Identical inputs must reproduce the same centerline.")
	_assert(TrackDefinitionContract.fingerprint(definition) == TrackDefinitionContract.fingerprint(Route.build_definition()), "Identical signature routes must have stable fingerprints.")
	var generated: Dictionary = Factory.build(definition, {"subdivisions_per_segment": 2})
	_assert(generated["valid"], "Harbourline must compose into a complete runtime circuit: %s" % str(generated.get("errors", [])))
	if generated.get("valid", false):
		_assert(generated["road_sample_count"] == SAMPLE_COUNT * 2, "Generated road must use the requested spline density.")
		_assert(generated["banked_sample_count"] == SAMPLE_COUNT * 2, "Every generated road sample must retain interpolated banking.")
		_assert(generated["collision_face_count"] == SAMPLE_COUNT * 12, "Static collision must match every generated road triangle.")
		_assert(generated["checkpoint_count"] == 4, "All authored checkpoint gates must be generated.")
		_assert(generated["barrier_guide_count"] == SAMPLE_COUNT * 4, "Both barrier guides must share the refined route sample space.")
		var root: Node3D = generated["root"]
		_assert(root.get_node_or_null("GeneratedRoad") is MeshInstance3D, "Signature circuit must include a generated road mesh.")
		_assert(root.get_node_or_null("GeneratedKerbs") is MeshInstance3D, "Signature circuit must include generated kerbs.")
		_assert(root.get_node_or_null("GeneratedRunoff") is MeshInstance3D, "Signature circuit must include generated runoff.")
		root.free()
	if _failed:
		quit(1)
		return
	print("ASTRION Harbourline signature circuit regression checks passed")
	quit(0)

func _route_length(points: Array) -> float:
	var total := 0.0
	for index in range(points.size()):
		var current: Vector3 = points[index]
		var following: Vector3 = points[(index + 1) % points.size()]
		total += current.distance_to(following)
	return total

func _has_no_self_intersections(points: Array) -> bool:
	for first_index in range(points.size()):
		var a: Vector3 = points[first_index]
		var b: Vector3 = points[(first_index + 1) % points.size()]
		var a2 := Vector2(a.x, a.z)
		var b2 := Vector2(b.x, b.z)
		for second_index in range(first_index + 2, points.size()):
			if first_index == 0 and second_index == points.size() - 1:
				continue
			var c: Vector3 = points[second_index]
			var d: Vector3 = points[(second_index + 1) % points.size()]
			if _segments_cross(a2, b2, Vector2(c.x, c.z), Vector2(d.x, d.z)):
				return false
	return true

func _segments_cross(a: Vector2, b: Vector2, c: Vector2, d: Vector2) -> bool:
	var first := b - a
	var second := d - c
	var denominator := first.cross(second)
	if absf(denominator) < 0.00001:
		return false
	var offset := c - a
	var t := offset.cross(second) / denominator
	var u := offset.cross(first) / denominator
	return t > 0.0001 and t < 0.9999 and u > 0.0001 and u < 0.9999

var _failed := false
func _assert(condition: bool, message: String) -> void:
	if not condition:
		_failed = true
		push_error("Harbourline signature circuit regression failed: " + message)
