extends RefCounted

## Experimental pure-pursuit controller for the ASTRION oval.
## It drives the isolated bicycle model and is not connected to production AI.

static func calculate_controls(state: Dictionary, parameters: Dictionary, track: Dictionary) -> Dictionary:
	var radius_x: float = track["radius_x"]
	var radius_z: float = track["radius_z"]
	var lookahead_base: float = track.get("lookahead_base", 7.0)
	var lookahead_speed_factor: float = track.get("lookahead_speed_factor", 0.35)
	var maximum_lateral_acceleration: float = track.get("maximum_lateral_acceleration", 7.0)
	var road_width: float = track.get("road_width", 18.0)

	var position: Vector2 = state["position"]
	var normalized_x: float = position.x / radius_x
	var normalized_z: float = position.y / radius_z
	var track_angle := atan2(normalized_z, normalized_x)
	var derivative := Vector2(-radius_x * sin(track_angle), radius_z * cos(track_angle))
	var local_radius := maxf(derivative.length(), 1.0)
	var speed: float = state["longitudinal_speed"]
	var lookahead := clampf(lookahead_base + absf(speed) * lookahead_speed_factor, 6.0, 24.0)
	var target_angle := track_angle + lookahead / local_radius
	var target := Vector2(radius_x * cos(target_angle), radius_z * sin(target_angle))
	var target_vector := target - position

	var heading: float = state["heading"]
	var forward := Vector2(sin(heading), cos(heading))
	var right := Vector2(cos(heading), -sin(heading))
	var alpha := atan2(target_vector.dot(right), maxf(target_vector.dot(forward), 0.001))
	var wheelbase: float = parameters["wheelbase"]
	var desired_steering_angle := atan(2.0 * wheelbase * sin(alpha) / maxf(lookahead, 1.0))
	var speed_ratio := clampf(absf(speed) / float(parameters["max_speed"]), 0.0, 1.0)
	var steering_scale := lerpf(1.0, float(parameters["high_speed_steering_scale"]), speed_ratio)
	var steering_input := clampf(
		-desired_steering_angle / maxf(float(parameters["max_steering_angle"]) * steering_scale, 0.01),
		-1.0,
		1.0
	)

	var sin_angle := sin(track_angle)
	var cos_angle := cos(track_angle)
	var curvature_denominator := pow(radius_x * radius_x * sin_angle * sin_angle + radius_z * radius_z * cos_angle * cos_angle, 1.5)
	var curvature := radius_x * radius_z / maxf(curvature_denominator, 0.001)
	var target_speed := sqrt(maximum_lateral_acceleration / maxf(curvature, 0.0001))
	target_speed = clampf(target_speed, 18.0, float(parameters["max_speed"]))
	var speed_error := target_speed - speed
	var throttle := clampf(speed_error * 0.28, 0.0, 1.0)
	var brake := clampf(-speed_error * 0.32, 0.0, 1.0)
	if speed_error > -0.5:
		brake = 0.0
	if speed_error < 0.5:
		throttle = 0.0

	var centerline_point := Vector2(radius_x * cos(track_angle), radius_z * sin(track_angle))
	var track_error := position.distance_to(centerline_point)
	return {
		"controls": {
			"throttle": throttle,
			"brake": brake,
			"steer": steering_input
		},
		"track_angle": track_angle,
		"track_error": track_error,
		"target_speed": target_speed,
		"lookahead": lookahead,
		"desired_steering_angle": desired_steering_angle,
		"road_width": road_width
	}
