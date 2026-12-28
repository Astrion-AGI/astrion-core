extends SceneTree

const Route = preload("res://scripts/track/track_definition.gd")
const SAMPLE_COUNT := 128
const RADIUS_X := 112.0
const RADIUS_Z := 158.0

func _initialize() -> void:
	call_deferred("_run_regressions")

func _run_regressions() -> void:
	print("TrackDefinition regression: starting")
	var oval := _make_oval_definition()
	var result: Dictionary = Route.validate(oval)
	print("TrackDefinition regression: oval validated")
	_assert(result["valid"], "Existing oval fixture must satisfy the TrackDefinition contract: %s" % str(result["errors"]))
	_assert(result["sample_count"] == SAMPLE_COUNT, "Oval fixture must preserve its deterministic sample count.")
	_assert(Route.fingerprint(oval) == Route.fingerprint(_make_oval_definition()), "A fixed route definition must produce a stable fingerprint.")
	var changed_markers := oval.duplicate(true)
	changed_markers["checkpoints"] = [0, 40, 64, 96]
	_assert(Route.fingerprint(oval) != Route.fingerprint(changed_markers), "Changing race markers must invalidate the route fingerprint.")

	print("TrackDefinition regression: fingerprint checks passed")
	var invalid_width := oval.duplicate(true)
	invalid_width["road_width"] = 100.0
	_assert(not Route.validate(invalid_width)["valid"], "Route validator must reject unsafe road widths.")

	var invalid_order := oval.duplicate(true)
	invalid_order["checkpoints"] = [0, 64, 32]
	_assert(not Route.validate(invalid_order)["valid"], "Route validator must reject unordered checkpoints.")

	var invalid_sector := oval.duplicate(true)
	invalid_sector["sectors"] = [32, 128]
	_assert(not Route.validate(invalid_sector)["valid"], "Route validator must reject out-of-range sector references.")

	print("TrackDefinition regression: marker checks passed")
	var broken_loop := oval.duplicate(true)
	broken_loop["centerline"].pop_back()
	broken_loop["centerline"].append(Vector3(900.0, 0.0, 900.0))
	_assert(not Route.validate(broken_loop)["valid"], "Route validator must reject a broken route closure.")
	var loose_closure := oval.duplicate(true)
	loose_closure["centerline"][loose_closure["centerline"].size() - 1] = loose_closure["centerline"][0] + Vector3(0.0, 0.0, 25.0)
	_assert(not Route.validate(loose_closure)["valid"], "Route validator must reject a closure gap disproportionate to route sample spacing.")

	print("TrackDefinition regression: closure checks passed")
	var non_finite := oval.duplicate(true)
	var points: Array = non_finite["centerline"]
	points[12] = Vector3(INF, 0.0, 0.0)
	_assert(not Route.validate(non_finite)["valid"], "Route validator must reject non-finite coordinates.")

	print("TrackDefinition regression: finite-coordinate checks passed")
	if _failed:
		quit(1)
		return
	print("ASTRION TrackDefinition contract checks passed")
	quit(0)

var _failed := false

func _assert(condition: bool, message: String) -> void:
	if not condition:
		_failed = true
		push_error("TrackDefinition regression failed: " + message)

func _make_oval_definition() -> Dictionary:
	var points: Array[Vector3] = []
	for index in range(SAMPLE_COUNT):
		var angle := TAU * float(index) / float(SAMPLE_COUNT)
		points.append(Vector3(RADIUS_X * cos(angle), 2.8 * sin(angle) + 0.9 * sin(angle * 3.0), RADIUS_Z * sin(angle)))
	return {
		"version": Route.CURRENT_VERSION,
		"road_width": 18.0,
		"centerline": points,
		"checkpoints": [0, 32, 64, 96],
		"sectors": [42, 85]
	}