extends SceneTree

const Route = preload("res://scripts/track/track_definition.gd")
const Runtime = preload("res://scripts/track/track_route_runtime.gd")
const COUNT := 96

func _initialize() -> void:
	_run_regressions()

func _run_regressions() -> void:
	var points: Array[Vector3] = []
	for index in range(COUNT):
		var angle := TAU * float(index) / float(COUNT)
		points.append(Vector3(110.0 * cos(angle), 2.0 * sin(angle), 150.0 * sin(angle)))
	var definition := {"version": Route.CURRENT_VERSION, "road_width": 18.0, "centerline": points, "checkpoints": [0, 24, 48, 72], "sectors": [32, 64]}
	var route: Dictionary = Runtime.build(definition, 2)
	_assert(route["valid"], "Valid TrackDefinition must build a distance-domain runtime route.")
	if route["valid"]:
		_assert(route["sample_count"] == COUNT * 2, "Runtime route must use the requested spline refinement.")
		_assert(route["cumulative_distances"].size() == route["sample_count"] + 1, "Cumulative distances must include the closed-loop terminal distance.")
		_assert(route["total_length"] > 0.0, "Runtime route must expose a positive total length.")
		_assert(route["checkpoints"] == [0, 48, 96, 144], "Checkpoint indices must be remapped into runtime sample space.")
		var sample_distance: float = float(route["total_length"]) * 0.371
		var sample: Dictionary = Runtime.sample_at_distance(route, sample_distance)
		_assert(sample["valid"], "A distance inside the route must return a sample.")
		if sample["valid"]:
			_assert(is_equal_approx(sample["distance"], sample_distance), "Sample must preserve the wrapped route distance.")
			_assert(is_finite(sample["position"].x) and is_finite(sample["position"].y) and is_finite(sample["position"].z), "Sample position must be finite.")
			_assert(is_equal_approx(sample["tangent"].length(), 1.0), "Interpolated tangent must be normalized.")
			_assert(is_equal_approx(sample["side"].length(), 1.0), "Interpolated side must be normalized.")
			_assert(is_equal_approx(sample["normal"].length(), 1.0), "Interpolated normal must be normalized.")
			_assert(absf(sample["tangent"].dot(sample["side"])) < 0.02, "Route tangent and side must remain orthogonal.")
			_assert(is_finite(sample["curvature"]) and sample["curvature"] >= 0.0, "Curvature samples must be finite and non-negative.")
			var query_position: Vector3 = sample["position"] + sample["side"] * 3.0
			var nearest: Dictionary = Runtime.nearest_distance(route, query_position)
			_assert(nearest["valid"], "Nearest-route projection must accept finite positions.")
			if nearest["valid"]:
				_assert(absf(nearest["distance"] - sample_distance) < 2.0, "Nearest-route projection must recover the nearby route distance.")
				_assert(nearest["distance_squared"] > 0.0, "Off-route queries must report positive squared distance.")
				var hinted: Dictionary = Runtime.nearest_distance(route, query_position, int(sample["sample_index"]))
				_assert(hinted["valid"] and hinted["used_hint"], "A nearby segment hint must activate bounded local projection.")
				if hinted["valid"]:
					_assert(not hinted["used_fallback"], "A current segment hint must avoid the global fallback.")
					_assert(hinted["search_segments"] <= 33, "Hinted projection must inspect a bounded local segment window.")
					_assert(absf(hinted["distance"] - nearest["distance"]) < 0.01, "Hinted projection must match the full nearest-route result.")
				var wrong_hint: int = (int(sample["sample_index"]) + int(int(route["sample_count"]) / 2.0)) % int(route["sample_count"])
				var recovered: Dictionary = Runtime.nearest_distance(route, query_position, wrong_hint)
				_assert(recovered["used_fallback"], "A stale distant segment hint must trigger a safe global fallback.")
				_assert(absf(recovered["distance"] - nearest["distance"]) < 0.01, "Fallback projection must recover the exact global nearest route distance.")
		var seam_sample: Dictionary = Runtime.sample_at_distance(route, float(route["total_length"]) - 0.5)
		var seam_query: Vector3 = seam_sample["position"] + seam_sample["side"] * 2.0
		var seam_projection: Dictionary = Runtime.nearest_distance(route, seam_query, int(seam_sample["sample_index"]))
		_assert(seam_projection["valid"] and seam_projection["used_hint"] and not seam_projection["used_fallback"], "Hinted projection must wrap its local search window across the start/finish seam.")
		var at_finish: Dictionary = Runtime.sample_at_distance(route, route["total_length"])
		var at_start: Dictionary = Runtime.sample_at_distance(route, 0.0)
		_assert(at_finish["position"].is_equal_approx(at_start["position"]), "The total route distance must wrap exactly to the start/finish seam.")
		var negative: Dictionary = Runtime.sample_at_distance(route, -1.0)
		_assert(negative["valid"] and is_equal_approx(negative["distance"], route["total_length"] - 1.0), "Negative route distances must wrap safely.")
		var repeat: Dictionary = Runtime.build(definition, 2)
		_assert(route["runtime_fingerprint"] == repeat["runtime_fingerprint"], "Identical runtime route inputs must produce stable fingerprints.")
		_assert(route["cumulative_distances"] == repeat["cumulative_distances"], "Identical runtime route inputs must reproduce distance tables.")
	_assert(not Runtime.build({"version": -1})["valid"], "Invalid TrackDefinition inputs must be rejected.")
	_assert(not Runtime.sample_at_distance({"valid": false}, 0.0)["valid"], "Invalid runtime routes must not be sampled.")
	_assert(not Runtime.sample_at_distance(route, NAN)["valid"], "Non-finite route distances must be rejected.")
	_assert(not Runtime.nearest_distance(route, Vector3(NAN, 0.0, 0.0))["valid"], "Non-finite query positions must be rejected.")
	if _failed:
		quit(1)
		return
	print("ASTRION distance-domain route runtime regression checks passed")
	quit(0)

var _failed := false
func _assert(condition: bool, message: String) -> void:
	if not condition:
		_failed = true
		push_error("TrackRouteRuntime regression failed: " + message)
