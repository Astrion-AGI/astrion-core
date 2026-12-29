extends SceneTree

const Route = preload("res://scripts/track/track_definition.gd")
const Scenery = preload("res://scripts/track/scenery_anchor_generator.gd")
const COUNT := 128

func _initialize() -> void:
	_run_regressions()

func _run_regressions() -> void:
	var points: Array[Vector3] = []
	for index in range(COUNT):
		var angle := TAU * float(index) / float(COUNT)
		points.append(Vector3(112.0 * cos(angle), 0.0, 158.0 * sin(angle)))
	var definition := {"version": Route.CURRENT_VERSION, "road_width": 18.0, "centerline": points, "checkpoints": [0, 32, 64, 96], "sectors": [42, 85]}
	var result: Dictionary = Scenery.build(definition, 24.0, 18.0)
	_assert(result["valid"], "Valid closed route must produce scenery anchors.")
	if result["valid"]:
		var anchors: Array = result["anchors"]
		_assert(result["anchor_count"] == anchors.size(), "Reported anchor count must match the output array.")
		_assert(anchors.size() > 20 and anchors.size() % 2 == 0, "Placements must cover both sides of the circuit.")
		_assert(result["route_fingerprint"] == Route.fingerprint(definition), "Scenery output must identify its source route.")
		_assert(not result["placement_fingerprint"].is_empty(), "Placement settings must have a stable cache fingerprint.")
		if anchors.size() >= 2:
			_assert(anchors[0]["route_distance"] == anchors[1]["route_distance"], "Left and right anchors must share each placement station.")
			_assert(anchors[0]["side"] == -1 and anchors[1]["side"] == 1, "Each station must emit left then right anchors.")
			_assert(anchors[0]["transform"] is Transform3D, "Every anchor must provide a reusable instance transform.")
	var banked := definition.duplicate(true)
	banked["bank_angles_degrees"] = []
	for index in range(COUNT):
		banked["bank_angles_degrees"].append(8.0)
	var banked_result: Dictionary = Scenery.build(banked, 24.0, 18.0)
	_assert(banked_result["valid"], "Scenery anchors must generate on a banked route.")
	if banked_result["valid"] and banked_result["anchors"].size() >= 2:
		var left_anchor: Dictionary = banked_result["anchors"][0]
		var right_anchor: Dictionary = banked_result["anchors"][1]
		_assert(right_anchor["position"].y > left_anchor["position"].y, "Positive bank must raise the right-side shoulder anchor.")
		_assert(left_anchor["transform"].basis.y.dot(Vector3.UP) > 0.99 and right_anchor["transform"].basis.y.dot(Vector3.UP) > 0.99, "Building placement transforms must remain world-upright on banked roads.")
	var elevated := definition.duplicate(true)
	for index in range(COUNT):
		var angle := TAU * float(index) / float(COUNT)
		var point: Vector3 = elevated["centerline"][index]
		point.y = 14.0 * sin(angle + 0.4) + 6.0 * sin(angle * 3.0 - 0.6)
		elevated["centerline"][index] = point
	elevated["bank_angles_degrees"] = banked["bank_angles_degrees"].duplicate()
	var elevated_result: Dictionary = Scenery.build(elevated, 24.0, 18.0)
	_assert(elevated_result["valid"], "Scenery anchors must generate on a banked and elevated route.")
	var floored_result: Dictionary = Scenery.build(elevated, 24.0, 18.0, -29.0)
	_assert(floored_result["valid"], "Scenery anchors must accept an explicit terrain-height floor.")
	if floored_result["valid"]:
		for anchor in floored_result["anchors"]:
			_assert(float(anchor["position"].y) >= -29.0, "An explicit terrain-height floor must keep roadside props above the ground plane.")
		_assert(floored_result["placement_fingerprint"] != elevated_result["placement_fingerprint"], "The placement fingerprint must include the terrain-height floor.")
	if elevated_result["valid"]:
		for anchor in elevated_result["anchors"]:
			var up_alignment: float = anchor["transform"].basis.y.dot(Vector3.UP)
			_assert(up_alignment > 0.999, "Roadside buildings and props must remain world-upright along elevation changes.")
	var repeat: Dictionary = Scenery.build(definition, 24.0, 18.0)
	if result["valid"] and repeat["valid"]:
		_assert(result["placement_fingerprint"] == repeat["placement_fingerprint"], "Identical inputs must produce an identical placement fingerprint.")
		_assert(result["anchors"][0]["position"].is_equal_approx(repeat["anchors"][0]["position"]), "Identical inputs must reproduce exact anchor positions.")
	_assert(not Scenery.build(definition, 2.0, 18.0)["valid"], "Generator must reject excessively dense placements.")
	_assert(not Scenery.build(definition, 24.0, 0.0)["valid"], "Generator must reject unsafe shoulder offsets.")
	_assert(not Scenery.build(definition, 24.0, 18.0, INF)["valid"], "Generator must reject a non-finite terrain-height floor.")
	if _failed:
		quit(1)
		return
	print("ASTRION scenery anchor regression checks passed")
	quit(0)

var _failed := false
func _assert(condition: bool, message: String) -> void:
	if not condition:
		_failed = true
		push_error("SceneryAnchorGenerator regression failed: " + message)
