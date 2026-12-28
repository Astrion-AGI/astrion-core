extends RefCounted
class_name TrackRoutePursuitController

## 3D pure-pursuit controller for any validated distance-domain circuit.
const RouteRuntime = preload("res://scripts/track/track_route_runtime.gd")

static func calculate_controls(state: Dictionary, parameters: Dictionary, route: Dictionary) -> Dictionary:
	if not route.get("valid", false):
		return {"valid": false, "errors": ["route must be valid"]}
	if not state.has("position") or not (state["position"] is Vector3):
		return {"valid": false, "errors": ["state.position must be a Vector3"]}
	var position: Vector3 = state["position"]
	var speed := float(state.get("speed", 0.0))
	if not is_finite(speed) or not is_finite(position.x) or not is_finite(position.y) or not is_finite(position.z):
		return {"valid": false, "errors": ["vehicle state must be finite"]}
	var route_segment_hint := int(state.get("route_segment_hint", -1))
	var nearest: Dictionary = RouteRuntime.nearest_distance(route, position, route_segment_hint)
	if not nearest["valid"]:
		return nearest
	var current_sample: Dictionary = RouteRuntime.sample_at_distance(route, nearest["distance"])
	if not current_sample["valid"]:
		return current_sample
	var forward: Vector3 = state.get("forward", current_sample["tangent"])
	forward = (forward - current_sample["normal"] * forward.dot(current_sample["normal"])).normalized()
	if forward.length_squared() < 0.0001:
		return {"valid": false, "errors": ["vehicle forward vector is degenerate"]}
	var up: Vector3 = current_sample["normal"]
	var right := forward.cross(up).normalized()
	if right.length_squared() < 0.0001:
		right = -current_sample["side"]
	var lookahead_base := float(parameters.get("lookahead_base", 7.0))
	var lookahead_speed_factor := float(parameters.get("lookahead_speed_factor", 0.35))
	var minimum_lookahead := float(parameters.get("minimum_lookahead", 6.0))
	var maximum_lookahead := float(parameters.get("maximum_lookahead", 24.0))
	var lookahead := clampf(lookahead_base + absf(speed) * lookahead_speed_factor, minimum_lookahead, maximum_lookahead)
	var target_sample: Dictionary = RouteRuntime.sample_at_distance(route, float(nearest["distance"]) + lookahead)
	if not target_sample["valid"]:
		return target_sample
	var target_vector: Vector3 = target_sample["position"] - position
	target_vector -= up * target_vector.dot(up)
	var alpha := atan2(target_vector.dot(right), maxf(target_vector.dot(forward), 0.001))
	var wheelbase := float(parameters.get("wheelbase", 2.65))
	var maximum_steering_angle := float(parameters.get("max_steering_angle", 0.48))
	var high_speed_steering_scale := float(parameters.get("high_speed_steering_scale", 0.42))
	var top_speed := float(parameters.get("top_speed", 62.0))
	var maximum_lateral_acceleration := float(parameters.get("maximum_lateral_acceleration", 7.0))
	if wheelbase <= 0.0 or maximum_steering_angle <= 0.0 or top_speed <= 0.0 or maximum_lateral_acceleration <= 0.0:
		return {"valid": false, "errors": ["controller parameters must be positive"]}
	var desired_steering_angle := atan(2.0 * wheelbase * sin(alpha) / maxf(lookahead, 1.0))
	var speed_ratio := clampf(absf(speed) / top_speed, 0.0, 1.0)
	var steering_scale := lerpf(1.0, high_speed_steering_scale, speed_ratio)
	var steering := clampf(-desired_steering_angle / maxf(maximum_steering_angle * steering_scale, 0.01), -1.0, 1.0)
	var curvature := maxf(float(target_sample["curvature"]), 0.0001)
	var surface_grip := clampf(float(state.get("surface_grip", parameters.get("surface_grip", 1.0))), 0.55, 1.0)
	var target_speed := sqrt(maximum_lateral_acceleration * surface_grip / curvature)
	target_speed = clampf(target_speed, float(parameters.get("minimum_target_speed", 18.0)), top_speed)
	var speed_error := target_speed - speed
	var throttle := clampf(speed_error * float(parameters.get("throttle_gain", 0.28)), 0.0, 1.0)
	var brake := clampf(-speed_error * float(parameters.get("brake_gain", 0.32)), 0.0, 1.0)
	if speed_error > -0.5:
		brake = 0.0
	if speed_error < 0.5:
		throttle = 0.0
	var nearest_position: Vector3 = nearest["position"]
	var current_side: Vector3 = current_sample["side"]
	var lateral_error: float = (position - nearest_position).dot(current_side)
	return {
		"valid": true,
		"controls": {"throttle": throttle, "brake": brake, "steer": steering},
		"route_distance": nearest["distance"],
		"route_segment_hint": nearest["segment_index"],
		"projection_search_segments": nearest["search_segments"],
		"projection_used_fallback": nearest["used_fallback"],
		"target_distance": target_sample["distance"],
		"lateral_error": lateral_error,
		"curvature": curvature,
		"surface_grip": surface_grip,
		"target_speed": target_speed,
		"lookahead": lookahead,
		"desired_steering_angle": desired_steering_angle
	}
