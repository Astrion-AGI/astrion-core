extends Node3D

## Apples-to-apples A/B test: Godot VehicleBody3D versus ASTRION's bicycle model.
## Both receive the same phase schedule and 60 Hz fixed-step input sequence.
const Model = preload("res://scripts/lab/bicycle_dynamics.gd")
const PHYSICS_FRAMES := 60
const TEST_MASS := 1350.0
const SETTLE_FRAMES := 90
const ACCEL_FRAMES := 180
const BRAKE_FRAMES := 120
const STEER_FRAMES := 120
const TOTAL_TEST_FRAMES := SETTLE_FRAMES + ACCEL_FRAMES + BRAKE_FRAMES + STEER_FRAMES

var vehicle: VehicleBody3D
var benchmark_wheels: Array[VehicleWheel3D] = []
var frame_count := 0

var bicycle_parameters: Dictionary = Model.default_parameters()
var bicycle_state: Dictionary = Model.default_state()
var bicycle_acceleration_speed := 0.0
var bicycle_braking_speed := 0.0
var bicycle_steering_yaw_rate := 0.0

var vehicle_acceleration_speed := 0.0
var vehicle_braking_speed := 0.0
var vehicle_steering_yaw_rate := 0.0

func _ready() -> void:
	print("ASTRION shared physics A/B benchmark ready.")
	bicycle_parameters["max_engine_force"] = 7200.0
	Engine.physics_ticks_per_second = PHYSICS_FRAMES
	_build_test_world()

func _build_test_world() -> void:
	var ground := StaticBody3D.new()
	add_child(ground)
	var ground_shape := CollisionShape3D.new()
	var ground_box := BoxShape3D.new()
	ground_box.size = Vector3(200.0, 1.0, 200.0)
	ground_shape.shape = ground_box
	ground_shape.position.y = -0.5
	ground.add_child(ground_shape)

	vehicle = VehicleBody3D.new()
	vehicle.mass = TEST_MASS
	vehicle.position = Vector3(0.0, 0.8, 0.0)
	add_child(vehicle)

	var chassis_shape := CollisionShape3D.new()
	var chassis_box := BoxShape3D.new()
	chassis_box.size = Vector3(1.8, 0.6, 4.2)
	chassis_shape.shape = chassis_box
	vehicle.add_child(chassis_shape)

	for axle in range(2):
		for side in [-1.0, 1.0]:
			var wheel := VehicleWheel3D.new()
			wheel.position = Vector3(side * 0.82, -0.22, -1.25 if axle == 0 else 1.25)
			wheel.wheel_radius = 0.36
			wheel.wheel_rest_length = 0.22
			wheel.wheel_friction_slip = 1.0
			wheel.suspension_stiffness = 70.0
			wheel.suspension_max_force = 4500.0
			wheel.damping_compression = 0.35
			wheel.damping_relaxation = 0.45
			wheel.use_as_steering = axle == 0
			wheel.use_as_traction = axle == 1
			vehicle.add_child(wheel)
			benchmark_wheels.append(wheel)

func _physics_process(_delta: float) -> void:
	frame_count += 1

	# Capture both systems at identical phase boundaries before changing inputs.
	if frame_count == SETTLE_FRAMES + ACCEL_FRAMES + 1:
		bicycle_acceleration_speed = bicycle_state["longitudinal_speed"]
		vehicle_acceleration_speed = vehicle.linear_velocity.length()
		print("ASTRION shared A/B: acceleration phase complete.")
	if frame_count == SETTLE_FRAMES + ACCEL_FRAMES + BRAKE_FRAMES + 1:
		bicycle_braking_speed = bicycle_state["longitudinal_speed"]
		vehicle_braking_speed = vehicle.linear_velocity.length()
		print("ASTRION shared A/B: braking phase complete.")
	if frame_count > TOTAL_TEST_FRAMES:
		bicycle_steering_yaw_rate = absf(bicycle_state["yaw_rate"])
		vehicle_steering_yaw_rate = absf(vehicle.angular_velocity.y)
		_finish_benchmark()
		return

	var bicycle_controls: Dictionary = {}
	if frame_count <= SETTLE_FRAMES:
		vehicle.engine_force = 0.0
		vehicle.brake = 0.0
		vehicle.steering = 0.0
	elif frame_count <= SETTLE_FRAMES + ACCEL_FRAMES:
		bicycle_controls = {"throttle": 1.0}
		vehicle.engine_force = 4500.0
		vehicle.brake = 0.0
		vehicle.steering = 0.0
	elif frame_count <= SETTLE_FRAMES + ACCEL_FRAMES + BRAKE_FRAMES:
		bicycle_controls = {"brake": 1.0}
		vehicle.engine_force = 0.0
		vehicle.brake = 6000.0
		vehicle.steering = 0.0
	else:
		var speed_ratio := clampf(absf(bicycle_state["longitudinal_speed"]) / float(bicycle_parameters["max_speed"]), 0.0, 1.0)
		var steering_scale := lerpf(1.0, float(bicycle_parameters["high_speed_steering_scale"]), speed_ratio)
		var normalized_steer := 0.28 / maxf(float(bicycle_parameters["max_steering_angle"]) * steering_scale, 0.01)
		bicycle_controls = {"throttle": 0.25, "steer": clampf(normalized_steer, -1.0, 1.0)}
		vehicle.engine_force = 1125.0
		vehicle.brake = 0.0
		vehicle.steering = 0.28

	bicycle_state = Model.step(bicycle_state, bicycle_controls, bicycle_parameters, 1.0 / float(PHYSICS_FRAMES))

func _finish_benchmark() -> void:
	var wheel_contacts := 0
	for wheel in benchmark_wheels:
		if wheel.is_in_contact():
			wheel_contacts += 1

	print("ASTRION PHYSICS A/B | Bicycle: accel=%.3f m/s brake=%.3f m/s yaw=%.4f rad/s" % [
		bicycle_acceleration_speed, bicycle_braking_speed, bicycle_steering_yaw_rate
	])
	print("ASTRION PHYSICS A/B | VehicleBody3D: accel=%.3f m/s brake=%.3f m/s yaw=%.4f rad/s contacts=%d/4" % [
		vehicle_acceleration_speed, vehicle_braking_speed, vehicle_steering_yaw_rate, wheel_contacts
	])

	if wheel_contacts < 2:
		push_error("ASTRION shared A/B benchmark failed: VehicleBody3D did not maintain wheel contact.")
		get_tree().quit(1)
		return
	if bicycle_acceleration_speed < 1.0 or vehicle_acceleration_speed < 1.0:
		push_error("ASTRION shared A/B benchmark failed: one model did not accelerate.")
		get_tree().quit(1)
		return
	if bicycle_braking_speed > bicycle_acceleration_speed * 0.85 or vehicle_braking_speed > vehicle_acceleration_speed * 0.85:
		push_error("ASTRION shared A/B benchmark failed: one model did not brake sufficiently.")
		get_tree().quit(1)
		return
	if bicycle_steering_yaw_rate < 0.01 or vehicle_steering_yaw_rate < 0.01:
		push_error("ASTRION shared A/B benchmark failed: one model did not produce measurable steering yaw.")
		get_tree().quit(1)
		return

	print("ASTRION shared physics A/B benchmark passed.")
	get_tree().quit(0)
