extends SceneTree

const Model = preload("res://scripts/lab/bicycle_dynamics.gd")
const Driver = preload("res://scripts/lab/pure_pursuit_driver.gd")
const STEP := 1.0 / 60.0
const ROAD_WIDTH := 18.0

func _initialize() -> void:
	_run_track_lap()

func _run_track_lap() -> void:
	var parameters := Model.default_parameters()
	parameters["max_engine_force"] = 7200.0
	var track := {
		"radius_x": 112.0,
		"radius_z": 158.0,
		"road_width": ROAD_WIDTH,
		"lookahead_base": 7.0,
		"lookahead_speed_factor": 0.35,
		"maximum_lateral_acceleration": 7.0
	}
	var state := Model.default_state()
	state["position"] = Vector2(112.0, 0.0)
	state["longitudinal_speed"] = 25.0

	var previous_angle := 0.0
	var progress := 0.0
	var maximum_track_error := 0.0
	var maximum_lateral_speed := 0.0
	var speed_sum := 0.0
	var completed_frames := 0

	for frame in range(2400):
		var output: Dictionary = Driver.calculate_controls(state, parameters, track)
		var controls: Dictionary = output["controls"]
		if frame % 120 == 0:
			print("ASTRION oval AI sample: t=%.1f speed=%.2f lateral=%.2f yaw=%.3f error=%.2f steer=%.3f throttle=%.2f brake=%.2f angle=%.3f" % [
				float(frame) * STEP, state["longitudinal_speed"], state["lateral_speed"], state["yaw_rate"],
				output["track_error"], controls["steer"], controls["throttle"], controls["brake"], output["track_angle"]
			])
		maximum_track_error = maxf(maximum_track_error, output["track_error"])
		state = Model.step(state, controls, parameters, STEP)
		maximum_lateral_speed = maxf(maximum_lateral_speed, absf(state["lateral_speed"]))
		speed_sum += state["longitudinal_speed"]
		completed_frames = frame + 1

		var angle := atan2(state["position"].y / track["radius_z"], state["position"].x / track["radius_x"])
		var angle_delta := wrapf(angle - previous_angle, -PI, PI)
		if angle_delta > 0.0:
			progress += angle_delta
		previous_angle = angle

		if not is_finite(state["position"].x) or not is_finite(state["position"].y):
			push_error("ASTRION pure-pursuit track AI benchmark failed: position became non-finite.")
			quit(1)
			return
		if state["longitudinal_speed"] < 0.0 or state["longitudinal_speed"] > parameters["max_speed"]:
			push_error("ASTRION pure-pursuit track AI benchmark failed: speed escaped its valid range.")
			quit(1)
			return
		if progress >= TAU:
			break

	var average_speed := speed_sum / float(maxi(completed_frames, 1))
	var lap_time := float(completed_frames) * STEP
	print("ASTRION oval AI lap: time=%.2f s average_speed=%.2f m/s max_track_error=%.2f m max_lateral_speed=%.2f m/s progress=%.3f rad" % [
		lap_time, average_speed, maximum_track_error, maximum_lateral_speed, progress
	])

	var failed := false
	if progress < TAU:
		push_error("ASTRION pure-pursuit track AI benchmark failed: did not complete one full oval lap within 40 seconds.")
		failed = true
	if maximum_track_error >= ROAD_WIDTH * 0.5 + 2.0:
		push_error("ASTRION pure-pursuit track AI benchmark failed: exceeded the road plus 2 m safety margin.")
		failed = true
	if maximum_lateral_speed >= 18.0:
		push_error("ASTRION pure-pursuit track AI benchmark failed: lateral velocity exceeded the stability limit.")
		failed = true
	if failed:
		quit(1)
		return
	print("ASTRION pure-pursuit track AI benchmark passed.")
	quit(0)
