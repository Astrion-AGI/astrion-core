extends SceneTree

const Model = preload("res://scripts/lab/bicycle_dynamics.gd")
const STEP := 1.0 / 60.0

var _failed := false

func _initialize() -> void:
	_run_tests()

func _run_tests() -> void:
	var parameters := Model.default_parameters()

	# Throttle: the candidate must accelerate smoothly and respect its speed cap.
	var accelerated := _simulate(Model.default_state(), {"throttle": 1.0}, parameters, 300)
	_assert(accelerated["longitudinal_speed"] > 10.0, "Bicycle model must accelerate under throttle.")
	_assert(accelerated["longitudinal_speed"] <= parameters["max_speed"], "Bicycle model must respect maximum speed.")

	# Brakes: the model must decelerate without reversing.
	var braking_state := Model.default_state()
	braking_state["longitudinal_speed"] = 30.0
	var braked := _simulate(braking_state, {"brake": 1.0}, parameters, 300)
	_assert(braked["longitudinal_speed"] < 1.0, "Sustained braking must bring the vehicle nearly to rest.")
	_assert(braked["longitudinal_speed"] >= 0.0, "Braking must never reverse the vehicle.")

	# Steering: front tire forces must create yaw and world displacement.
	var turning_state := Model.default_state()
	turning_state["longitudinal_speed"] = 20.0
	var turning := _simulate(turning_state, {"throttle": 0.2, "steer": 0.8}, parameters, 180)
	_assert(absf(turning["heading"]) > 0.2, "Steering must generate measurable yaw.")
	_assert(turning["heading"] < 0.0, "Positive steering input must turn left, matching ASTRION's production input convention.")
	_assert(turning["position"].x < 0.0, "Positive steering input must displace the car to the left of its initial line.")
	_assert(turning["position"].length() > 10.0, "Vehicle dynamics must advance world position.")

	# Tire forces must remain inside the friction circle's lateral-force limits.
	var extreme_state := Model.default_state()
	extreme_state["longitudinal_speed"] = 18.0
	extreme_state["lateral_speed"] = 80.0
	extreme_state["yaw_rate"] = 3.0
	var normal_tires := Model.calculate_tire_forces(extreme_state, 0.4, parameters, false)
	var drift_tires := Model.calculate_tire_forces(extreme_state, 0.4, parameters, true)
	_assert(absf(normal_tires["front_force"]) <= normal_tires["front_limit"] + 0.01, "Front tire force must respect grip limits.")
	_assert(absf(normal_tires["rear_force"]) <= normal_tires["rear_limit"] + 0.01, "Rear tire force must respect grip limits.")
	_assert(drift_tires["rear_limit"] < normal_tires["rear_limit"], "Drift mode must deliberately reduce rear grip.")

	# Combined-slip behavior: longitudinal drive/braking consumes the same axle grip budget.
	var driven_tires := Model.calculate_tire_forces(extreme_state, 0.4, parameters, false, 7000.0, 0.0)
	var braking_tires := Model.calculate_tire_forces(extreme_state, 0.4, parameters, false, 0.0, 12000.0)
	_assert(driven_tires["rear_limit"] < normal_tires["rear_limit"], "Rear-wheel drive must reduce rear lateral grip while accelerating.")
	_assert(braking_tires["front_normal_load"] > normal_tires["front_normal_load"], "Braking must transfer normal load toward the front axle.")
	_assert(braking_tires["rear_normal_load"] < normal_tires["rear_normal_load"], "Braking must unload the rear axle.")
	_assert(braking_tires["front_limit"] + braking_tires["rear_limit"] < normal_tires["front_limit"] + normal_tires["rear_limit"], "Combined braking and cornering must consume the total lateral grip budget.")
	_assert(braking_tires["rear_limit"] < normal_tires["rear_limit"], "Braking must also consume rear-axle grip.")
	var accelerating_tires := Model.calculate_tire_forces(extreme_state, 0.4, parameters, false, 7000.0, 0.0)
	_assert(accelerating_tires["rear_normal_load"] > normal_tires["rear_normal_load"], "Acceleration must transfer normal load toward the driven rear axle.")
	_assert(accelerating_tires["front_normal_load"] < normal_tires["front_normal_load"], "Acceleration must unload the front axle.")
	_assert(is_equal_approx(accelerating_tires["front_normal_load"] + accelerating_tires["rear_normal_load"], parameters["mass"] * Model.GRAVITY), "Longitudinal load transfer must conserve total vehicle normal load.")
	var extreme_braking_tires := Model.calculate_tire_forces(extreme_state, 0.4, parameters, false, 0.0, 100000.0)
	_assert(extreme_braking_tires["front_normal_load"] > 0.0 and extreme_braking_tires["rear_normal_load"] > 0.0, "Extreme braking must not create negative axle normal loads.")

	# Repeat a mixed-input run to catch unstable numeric growth.
	var mixed := Model.default_state()
	for frame in range(900):
		var controls := {
			"throttle": 0.75 if frame < 600 else 0.25,
			"brake": 0.0 if frame < 600 else 0.15,
			"steer": sin(float(frame) * 0.018) * 0.65,
			"drift": frame > 240 and frame < 480
		}
		mixed = Model.step(mixed, controls, parameters, STEP)
	_assert(mixed["longitudinal_speed"] >= 0.0 and mixed["longitudinal_speed"] <= parameters["max_speed"], "Mixed-input simulation must remain speed-bounded.")
	_assert(absf(mixed["lateral_speed"]) <= parameters["max_speed"] * 0.55, "Lateral velocity must remain bounded.")
	_assert(is_finite(mixed["heading"]) and is_finite(mixed["yaw_rate"]), "Dynamics must remain numerically finite.")

	# Fixed-step determinism: identical inputs must produce identical final states.
	var replay_a := _simulate(Model.default_state(), {"throttle": 0.7, "steer": -0.35}, parameters, 600)
	var replay_b := _simulate(Model.default_state(), {"throttle": 0.7, "steer": -0.35}, parameters, 600)
	_assert(replay_a == replay_b, "Identical fixed-step inputs must replay deterministically.")

	if _failed:
		push_error("ASTRION bicycle physics lab failed: one or more regression assertions failed.")
		quit(1)
		return

	print("ASTRION bicycle physics lab passed: acceleration, braking, steering, axle load transfer, combined tire grip limits, drift grip reduction and 15-second stability simulation.")
	print("ASTRION bicycle lab telemetry: speed=%.2f m/s yaw_rate=%.3f rad/s lateral_speed=%.2f m/s" % [
		mixed["longitudinal_speed"], mixed["yaw_rate"], mixed["lateral_speed"]
	])
	quit(0)

func _simulate(initial_state: Dictionary, controls: Dictionary, parameters: Dictionary, frames: int) -> Dictionary:
	var state := initial_state.duplicate(true)
	for frame in range(frames):
		state = Model.step(state, controls, parameters, STEP)
	return state

func _assert(condition: bool, message: String) -> void:
	if not condition:
		push_error("ASTRION bicycle physics lab failed: " + message)
		_failed = true
