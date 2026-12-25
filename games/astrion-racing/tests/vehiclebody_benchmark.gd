extends Node3D

## Isolated Godot VehicleBody3D baseline. This never touches the production car.
const PHYSICS_FRAMES := 60
const TEST_MASS := 1350.0
const SETTLE_FRAMES := 90
const ACCEL_FRAMES := 180
const BRAKE_FRAMES := 120
const STEER_FRAMES := 120

var vehicle: VehicleBody3D
var frame_count := 0
var acceleration_speed := 0.0
var braking_speed := 0.0
var steering_yaw_rate := 0.0
var benchmark_wheels: Array[VehicleWheel3D] = []

func _ready() -> void:
	print("ASTRION VehicleBody3D benchmark scene ready.")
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
	if frame_count == SETTLE_FRAMES + 1:
		print("ASTRION VehicleBody3D benchmark: acceleration phase.")
	if frame_count == SETTLE_FRAMES + ACCEL_FRAMES + 1:
		print("ASTRION VehicleBody3D benchmark: braking phase.")
	if frame_count == SETTLE_FRAMES + ACCEL_FRAMES + BRAKE_FRAMES + 1:
		print("ASTRION VehicleBody3D benchmark: steering phase.")
	if frame_count <= SETTLE_FRAMES:
		return
	if frame_count <= SETTLE_FRAMES + ACCEL_FRAMES:
		vehicle.engine_force = 4500.0
		vehicle.brake = 0.0
		vehicle.steering = 0.0
		return
	if frame_count == SETTLE_FRAMES + ACCEL_FRAMES + 1:
		acceleration_speed = vehicle.linear_velocity.length()
	vehicle.engine_force = 0.0
	if frame_count <= SETTLE_FRAMES + ACCEL_FRAMES + BRAKE_FRAMES:
		vehicle.brake = 6000.0
		return
	if frame_count == SETTLE_FRAMES + ACCEL_FRAMES + BRAKE_FRAMES + 1:
		braking_speed = vehicle.linear_velocity.length()
	vehicle.brake = 0.0
	vehicle.engine_force = 4500.0
	vehicle.steering = 0.28
	if frame_count <= SETTLE_FRAMES + ACCEL_FRAMES + BRAKE_FRAMES + STEER_FRAMES:
		return
	steering_yaw_rate = absf(vehicle.angular_velocity.y)
	_finish_benchmark()

func _finish_benchmark() -> void:
	var wheel_contacts := 0
	for wheel in benchmark_wheels:
		if wheel.is_in_contact():
			wheel_contacts += 1
	print("ASTRION VehicleBody3D baseline: accel_speed=%.3f m/s brake_speed=%.3f m/s yaw_rate=%.4f rad/s wheel_contacts=%d/4" % [
		acceleration_speed, braking_speed, steering_yaw_rate, wheel_contacts
	])
	if wheel_contacts < 2:
		push_error("ASTRION VehicleBody3D benchmark failed: fewer than two wheels contacted the ground.")
		get_tree().quit(1)
		return
	if acceleration_speed < 1.0:
		push_error("ASTRION VehicleBody3D benchmark failed: insufficient acceleration.")
		get_tree().quit(1)
		return
	if braking_speed > acceleration_speed * 0.85:
		push_error("ASTRION VehicleBody3D benchmark failed: brakes did not reduce speed sufficiently.")
		get_tree().quit(1)
		return
	if steering_yaw_rate < 0.01:
		push_error("ASTRION VehicleBody3D benchmark failed: front steering produced no measurable yaw.")
		get_tree().quit(1)
		return
	print("ASTRION VehicleBody3D benchmark passed: acceleration, braking and steering response.")
	get_tree().quit(0)
