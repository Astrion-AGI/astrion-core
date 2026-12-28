extends SceneTree

const Route = preload("res://scripts/track/track_definition.gd")
const Runtime = preload("res://scripts/track/track_route_runtime.gd")
const Controller = preload("res://scripts/ai/track_route_pursuit_controller.gd")
const COUNT := 128

func _initialize() -> void:
	_run_regressions()

func _run_regressions() -> void:
	var points: Array[Vector3] = []
	for index in range(COUNT):
		var angle := TAU * float(index) / float(COUNT)
		points.append(Vector3(120.0 * cos(angle), 1.5 * sin(angle), 160.0 * sin(angle)))
	var definition := {"version": Route.CURRENT_VERSION, "road_width": 18.0, "centerline": points, "checkpoints": [0, 32, 64, 96], "sectors": [42, 85]}
	var route: Dictionary = Runtime.build(definition, 2)
	_assert(route["valid"], "A valid distance-domain route must be accepted by the AI controller.")
	if route["valid"]:
		var sample: Dictionary = Runtime.sample_at_distance(route, float(route["total_length"]) * 0.1)
		var parameters := {"wheelbase": 2.65, "max_steering_angle": 0.48, "high_speed_steering_scale": 0.42, "top_speed": 62.0, "maximum_lateral_acceleration": 7.0}
		var left_state := {"position": sample["position"] + sample["side"] * 3.0, "forward": sample["tangent"], "speed": 25.0}
		var left_result: Dictionary = Controller.calculate_controls(left_state, parameters, route)
		_assert(left_result["valid"], "Controller must return controls for a vehicle left of the racing line.")
		if left_result["valid"]:
			_assert(left_result["lateral_error"] > 2.0, "Controller must preserve signed left-of-line error.")
			_assert(left_result["controls"]["steer"] < 0.0, "A vehicle left of the line must steer right toward the route.")
			_assert(left_result["controls"]["throttle"] >= 0.0 and left_result["controls"]["throttle"] <= 1.0, "Throttle must remain bounded.")
			_assert(left_result["controls"]["brake"] >= 0.0 and left_result["controls"]["brake"] <= 1.0, "Brake must remain bounded.")
			var hinted_state := left_state.duplicate(true)
			hinted_state["route_segment_hint"] = left_result["route_segment_hint"]
			var hinted_result: Dictionary = Controller.calculate_controls(hinted_state, parameters, route)
			_assert(hinted_result["valid"] and not hinted_result["projection_used_fallback"], "AI controller must reuse its previous segment hint without a global search.")
			_assert(hinted_result["projection_search_segments"] <= 33, "AI controller must keep hinted route projection bounded.")
		var right_state := {"position": sample["position"] - sample["side"] * 3.0, "forward": sample["tangent"], "speed": 25.0}
		var right_result: Dictionary = Controller.calculate_controls(right_state, parameters, route)
		_assert(right_result["valid"], "Controller must return controls for a vehicle right of the racing line.")
		if right_result["valid"]:
			_assert(right_result["lateral_error"] < -2.0, "Controller must preserve signed right-of-line error.")
			_assert(right_result["controls"]["steer"] > 0.0, "A vehicle right of the line must steer left toward the route.")
		_assert(left_result["lookahead"] > 7.0, "Lookahead must increase with speed.")
		_assert(left_result["target_speed"] > 0.0 and is_finite(left_result["target_speed"]), "Curvature-based target speed must be finite and positive.")
		var conservative_parameters := parameters.duplicate(true)
		conservative_parameters["braking_preview_distance"] = 120.0
		conservative_parameters["braking_preview_samples"] = 16
		conservative_parameters["maximum_braking_deceleration"] = 0.4
		var conservative_plan: Dictionary = Controller.plan_preview_speed(route, float(sample["distance"]), conservative_parameters, 1.0, 62.0, 7.0)
		_assert(conservative_plan["valid"], "Preview planner must evaluate upcoming route curvature.")
		if conservative_plan["valid"]:
			_assert(conservative_plan["samples_checked"] == 16, "Preview planner must inspect its configured sample budget.")
			_assert(conservative_plan["safe_approach_speed"] >= 18.0 and conservative_plan["safe_approach_speed"] <= 62.0, "Safe approach speed must remain inside configured speed bounds.")
			var stronger_brakes := conservative_parameters.duplicate(true)
			stronger_brakes["maximum_braking_deceleration"] = 9.0
			var stronger_plan: Dictionary = Controller.plan_preview_speed(route, float(sample["distance"]), stronger_brakes, 1.0, 62.0, 7.0)
			_assert(stronger_plan["safe_approach_speed"] >= conservative_plan["safe_approach_speed"], "Greater available deceleration must never lower the planned safe approach speed.")
		var wet_state := left_state.duplicate(true)
		wet_state["surface_grip"] = 0.6
		var wet_result: Dictionary = Controller.calculate_controls(wet_state, parameters, route)
		_assert(wet_result["valid"], "AI route pursuit must accept reduced surface grip.")
		if wet_result["valid"]:
			_assert(wet_result["target_speed"] < left_result["target_speed"], "Reduced surface grip must lower the AI's curvature-safe target speed.")
	_assert(not Controller.calculate_controls({}, {}, {"valid": false})["valid"], "Invalid route data must be rejected.")
	var bad_state := {"position": Vector3(NAN, 0.0, 0.0), "forward": Vector3.FORWARD, "speed": 20.0}
	_assert(not Controller.calculate_controls(bad_state, {}, route)["valid"], "Non-finite vehicle state must be rejected.")
	if _failed:
		quit(1)
		return
	print("ASTRION distance-domain route pursuit controller regression checks passed")
	quit(0)

var _failed := false
func _assert(condition: bool, message: String) -> void:
	if not condition:
		_failed = true
		push_error("TrackRoutePursuitController regression failed: " + message)
