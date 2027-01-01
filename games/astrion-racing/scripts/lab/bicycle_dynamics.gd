extends RefCounted

## Isolated single-track vehicle dynamics candidate.
## This is a benchmark model only; it does not replace the production controller.

const GRAVITY := 9.81

static func default_parameters() -> Dictionary:
	return {
		"mass": 1350.0,
		"yaw_inertia": 2100.0,
		"wheelbase": 2.65,
		"front_axle": 1.15,
		"rear_axle": 1.50,
		"front_cornering_stiffness": 52000.0,
		"rear_cornering_stiffness": 56000.0,
		"friction_coefficient": 1.35,
		"max_engine_force": 8500.0,
		"max_brake_force": 15000.0,
		"drag_coefficient": 0.42,
		"aero_downforce_coefficient": 1.15,
		"aero_reference_area": 1.9,
		"aero_front_balance": 0.42,
		"air_density": 1.225,
		"max_speed": 75.0,
		"max_steering_angle": 0.48,
		"high_speed_steering_scale": 0.42,
		"drift_rear_grip": 0.48,
		"front_brake_bias": 0.62
	}

static func default_state() -> Dictionary:
	return {
		"longitudinal_speed": 0.0,
		"lateral_speed": 0.0,
		"yaw_rate": 0.0,
		"heading": 0.0,
		"position": Vector2.ZERO
	}

static func calculate_aero_downforce(vehicle_speed: float, deployment: float, parameters: Dictionary) -> float:
	if not is_finite(vehicle_speed) or not is_finite(deployment):
		return 0.0
	var speed := absf(vehicle_speed)
	var air_density: float = maxf(float(parameters.get("air_density", 1.225)), 0.0)
	var lift_coefficient: float = maxf(float(parameters.get("aero_downforce_coefficient", 1.15)), 0.0)
	var reference_area: float = maxf(float(parameters.get("aero_reference_area", 1.9)), 0.0)
	return 0.5 * air_density * lift_coefficient * reference_area * speed * speed * clampf(deployment, 0.0, 1.0)

static func calculate_tire_forces(state: Dictionary, steering_angle: float, parameters: Dictionary, drift: bool = false, drive_force: float = 0.0, braking_force: float = 0.0, surface_grip: float = 1.0, aero_deployment: float = 0.0) -> Dictionary:
	var mass: float = parameters["mass"]
	var wheelbase: float = parameters["wheelbase"]
	var front_axle: float = parameters["front_axle"]
	var rear_axle: float = parameters["rear_axle"]
	var longitudinal_speed: float = state["longitudinal_speed"]
	var lateral_speed: float = state["lateral_speed"]
	var yaw_rate: float = state["yaw_rate"]
	var safe_speed: float = maxf(absf(longitudinal_speed), 1.0)

	var total_static_load: float = mass * GRAVITY
	var aero_downforce := calculate_aero_downforce(longitudinal_speed, aero_deployment, parameters)
	var front_aero_balance: float = clampf(float(parameters.get("aero_front_balance", 0.42)), 0.0, 1.0)
	var front_normal_load: float = total_static_load * rear_axle / wheelbase + aero_downforce * front_aero_balance
	var rear_normal_load: float = total_static_load * front_axle / wheelbase + aero_downforce * (1.0 - front_aero_balance)
	var friction: float = parameters["friction_coefficient"] * clampf(surface_grip, 0.55, 1.0)
	var rear_grip_factor: float = parameters["drift_rear_grip"] if drift else 1.0
	# Each axle shares one friction circle between lateral cornering and longitudinal drive/braking.
	var front_peak: float = friction * front_normal_load
	var rear_peak: float = friction * rear_normal_load * rear_grip_factor
	var brake_bias: float = clampf(parameters["front_brake_bias"], 0.0, 1.0)
	var front_longitudinal_force: float = braking_force * brake_bias
	var rear_longitudinal_force: float = drive_force + braking_force * (1.0 - brake_bias)
	var front_limit: float = sqrt(maxf(front_peak * front_peak - front_longitudinal_force * front_longitudinal_force, 0.0))
	var rear_limit: float = sqrt(maxf(rear_peak * rear_peak - rear_longitudinal_force * rear_longitudinal_force, 0.0))

	var front_slip_angle: float = atan2(lateral_speed + front_axle * yaw_rate, safe_speed) - steering_angle
	var rear_slip_angle: float = atan2(lateral_speed - rear_axle * yaw_rate, safe_speed)
	var front_force: float = clampf(-parameters["front_cornering_stiffness"] * front_slip_angle, -front_limit, front_limit)
	var rear_force: float = clampf(-parameters["rear_cornering_stiffness"] * rear_slip_angle, -rear_limit, rear_limit)

	return {
		"front_force": front_force,
		"rear_force": rear_force,
		"front_slip_angle": front_slip_angle,
		"rear_slip_angle": rear_slip_angle,
		"front_limit": front_limit,
		"rear_limit": rear_limit
	}

static func step(state: Dictionary, controls: Dictionary, parameters: Dictionary, delta: float) -> Dictionary:
	if delta <= 0.0:
		return state.duplicate(true)

	var next_state: Dictionary = state.duplicate(true)
	var mass: float = parameters["mass"]
	var yaw_inertia: float = parameters["yaw_inertia"]
	var wheelbase: float = parameters["wheelbase"]
	var front_axle: float = parameters["front_axle"]
	var rear_axle: float = parameters["rear_axle"]
	var max_speed: float = parameters["max_speed"]

	var longitudinal_speed: float = state["longitudinal_speed"]
	var lateral_speed: float = state["lateral_speed"]
	var yaw_rate: float = state["yaw_rate"]
	var throttle: float = clampf(controls.get("throttle", 0.0), 0.0, 1.0)
	var brake: float = clampf(controls.get("brake", 0.0), 0.0, 1.0)
	var steer: float = clampf(controls.get("steer", 0.0), -1.0, 1.0)
	var drift: bool = controls.get("drift", false)

	var speed_ratio: float = clampf(absf(longitudinal_speed) / max_speed, 0.0, 1.0)
	var steering_scale: float = lerpf(1.0, parameters["high_speed_steering_scale"], speed_ratio)
	var steering_angle: float = -steer * float(parameters["max_steering_angle"]) * steering_scale
	var surface_grip: float = clampf(controls.get("surface_grip", 1.0), 0.55, 1.0)
	var drive_force: float = throttle * parameters["max_engine_force"]
	# Wet tires have less longitudinal braking capacity as well as less cornering grip.
	var braking_force: float = brake * parameters["max_brake_force"] * surface_grip
	var aero_deployment: float = clampf(controls.get("aero_deployment", 0.0), 0.0, 1.0)
	var tire_forces: Dictionary = calculate_tire_forces(state, steering_angle, parameters, drift, drive_force, braking_force, surface_grip, aero_deployment)
	var front_force: float = tire_forces["front_force"]
	var rear_force: float = tire_forces["rear_force"]
	var brake_direction: float = signf(longitudinal_speed) if absf(longitudinal_speed) > 0.1 else 0.0
	var drag_multiplier: float = clampf(controls.get("drag_multiplier", 1.0), 0.55, 1.25)
	var aerodynamic_drag: float = parameters["drag_coefficient"] * longitudinal_speed * absf(longitudinal_speed) * drag_multiplier
	var longitudinal_acceleration: float = (drive_force - brake_direction * braking_force - aerodynamic_drag) / mass + lateral_speed * yaw_rate
	if longitudinal_speed <= 0.0 and longitudinal_acceleration < 0.0:
		longitudinal_acceleration = 0.0

	var lateral_acceleration: float = (front_force + rear_force) / mass - longitudinal_speed * yaw_rate
	var yaw_acceleration: float = (front_axle * front_force - rear_axle * rear_force) / yaw_inertia

	var new_longitudinal_speed: float = clampf(longitudinal_speed + longitudinal_acceleration * delta, 0.0, max_speed)
	var new_lateral_speed: float = clampf(lateral_speed + lateral_acceleration * delta, -max_speed * 0.55, max_speed * 0.55)
	var new_yaw_rate: float = clampf(yaw_rate + yaw_acceleration * delta, -4.0, 4.0)
	var new_heading: float = state["heading"] + new_yaw_rate * delta

	var forward: Vector2 = Vector2(sin(new_heading), cos(new_heading))
	var right: Vector2 = Vector2(cos(new_heading), -sin(new_heading))
	var world_velocity: Vector2 = forward * new_longitudinal_speed + right * new_lateral_speed
	var new_position: Vector2 = state["position"] + world_velocity * delta

	next_state["longitudinal_speed"] = new_longitudinal_speed
	next_state["lateral_speed"] = new_lateral_speed
	next_state["yaw_rate"] = new_yaw_rate
	next_state["heading"] = new_heading
	next_state["position"] = new_position
	return next_state
