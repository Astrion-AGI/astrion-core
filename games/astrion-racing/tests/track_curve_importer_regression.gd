extends SceneTree

const Route = preload("res://scripts/track/track_definition.gd")
const Importer = preload("res://scripts/track/track_curve_importer.gd")
const Factory = preload("res://scripts/track/track_factory_runtime.gd")

func _initialize() -> void:
	_run_regressions()

func _run_regressions() -> void:
	var curve := _make_closed_curve()
	var length := curve.get_baked_length()
	var checkpoints: Array[float] = [0.0, length * 0.25, length * 0.5, length * 0.75]
	var sectors: Array[float] = [length / 3.0, length * 2.0 / 3.0]
	var result: Dictionary = Importer.build(curve, 18.0, 4.0, checkpoints, sectors)
	_assert(result["valid"], "A closed editor-authored Curve3D must import into TrackDefinition.")
	if result["valid"]:
		var definition: Dictionary = result["definition"]
		_assert(Route.validate(definition)["valid"], "Imported route must satisfy the TrackDefinition contract.")
		_assert(definition["centerline"].size() == result["sample_count"], "Imported centerline must match its reported sample count.")
		_assert(result["sample_spacing"] >= 0.5 and result["sample_spacing"] <= 20.0, "Actual baked spacing must stay inside the supported range.")
		_assert(definition["checkpoints"].size() == 4, "All checkpoint distances must map to route sample indices.")
		_assert(definition["sectors"].size() == 2, "All sector distances must map to route sample indices.")
		_assert(definition["checkpoints"][0] == 0, "A start/finish checkpoint at distance zero must map to sample zero.")
		var repeat: Dictionary = Importer.build(curve, 18.0, 4.0, checkpoints, sectors)
		_assert(result["route_fingerprint"] == repeat["route_fingerprint"], "Identical Curve3D inputs must produce stable route fingerprints.")
		_assert(definition["centerline"] == repeat["definition"]["centerline"], "Identical Curve3D inputs must produce identical samples.")
	var open_curve := _make_closed_curve()
	open_curve.closed = false
	_assert(not Importer.build(open_curve, 18.0)["valid"], "Open curves must be rejected.")
	var short_curve := Curve3D.new()
	for index in range(3):
		short_curve.add_point(Vector3(float(index), 0.0, 0.0))
	short_curve.closed = true
	_assert(not Importer.build(short_curve, 18.0)["valid"], "Curves with too few control points must be rejected.")
	_assert(not Importer.build(curve, 18.0, 0.1)["valid"], "Undersized sample spacing must be rejected.")
	_assert(not Importer.build(curve, 18.0, 21.0)["valid"], "Oversized sample spacing must be rejected.")
	var near_finish: Array[float] = [length - 0.01]
	var near_finish_result: Dictionary = Importer.build(curve, 18.0, 4.0, near_finish)
	_assert(near_finish_result["valid"], "A marker immediately before the finish seam must remain on the final sample.")
	if near_finish_result["valid"]:
		_assert(near_finish_result["definition"]["checkpoints"][0] == near_finish_result["sample_count"] - 1, "Near-finish markers must not wrap to sample zero.")
	var runtime: Dictionary = Factory.build_from_curve(curve, 18.0, 4.0, checkpoints, sectors, {"subdivisions_per_segment": 2})
	_assert(runtime["valid"], "The runtime factory must build a complete circuit directly from Curve3D.")
	if runtime["valid"]:
		_assert(runtime["road_sample_count"] == runtime["imported_sample_count"] * 2, "Runtime spline refinement must preserve the imported route's sample ratio.")
		_assert(runtime["source_route_fingerprint"] == runtime["route_fingerprint"], "Curve import and runtime circuit must preserve the same source route fingerprint.")
		var runtime_gates := runtime["root"].get_node("GeneratedCheckpointGates") as Node3D
		_assert(runtime_gates.get_child(1).get_meta("sample_index") == result["definition"]["checkpoints"][1] * 2, "Runtime checkpoint markers must map through the imported and refined sample spaces.")
		runtime["root"].free()
	var bad_marker: Array[float] = [length + 1.0]
	_assert(not Importer.build(curve, 18.0, 4.0, bad_marker)["valid"], "Out-of-route checkpoint distances must be rejected.")
	var duplicate_markers: Array[float] = [10.0, 10.0]
	_assert(not Importer.build(curve, 18.0, 4.0, duplicate_markers)["valid"], "Duplicate checkpoint distances must be rejected.")
	if _failed:
		quit(1)
		return
	print("ASTRION Curve3D route importer regression checks passed")
	quit(0)

func _make_closed_curve() -> Curve3D:
	var curve := Curve3D.new()
	curve.closed = true
	curve.bake_interval = 2.0
	for index in range(12):
		var angle := TAU * float(index) / 12.0
		curve.add_point(Vector3(100.0 * cos(angle), 2.0 * sin(angle), 140.0 * sin(angle)))
	return curve

var _failed := false
func _assert(condition: bool, message: String) -> void:
	if not condition:
		_failed = true
		push_error("TrackCurveImporter regression failed: " + message)
