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

		_assert(is_finite(state["position"].x) and is_finite(state["position"].y), "Track AI position must remain finite.")
		_assert(state["longitudinal_speed"] >= 0.0 and state["longitudinal_speed"] <= parameters["max_speed"], "Track AI speed must remain bounded.")
		if progress >= TAU:
			break

	var average_speed := speed_sum / float(maxi(completed_frames, 1))
	var lap_time := float(completed_frames) * STEP
	print("ASTRION oval AI lap: time=%.2f s average_speed=%.2f m/s max_track_error=%.2f m max_lateral_speed=%.2f m/s progress=%.3f rad" % [
		lap_time, average_speed, maximum_track_error, maximum_lateral_speed, progress
	])

	_assert(progress >= TAU, "Pure-pursuit AI must complete one full oval lap within 40 seconds.")
	_assert(maximum_track_error < ROAD_WIDTH * 0.5 + 2.0, "AI must remain within the road plus a 2 m safety margin.")
	_assert(maximum_lateral_speed < 18.0, "AI lateral velocity must remain controlled.")
	print("ASTRION pure-pursuit track AI benchmark passed.")
	quit(0)

func _assert(condition: bool, message: String) -> void:
	if not condition:
		push_error("ASTRION pure-pursuit track AI benchmark failed: " + message)
		quit(1)
