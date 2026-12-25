extends SceneTree

## Isolated Godot VehicleBody3D baseline. This never touches the production car.
const PHYSICS_FRAMES := 60
const TEST_MASS := 1350.0

func _initialize() -> void:
	call_deferred("_run_benchmark")

func _run_benchmark() -> void:
	Engine.physics_ticks_per_second = PHYSICS_FRAMES
	var test_world := Node3D.new()
	root.add_child(test_world)

	var ground := StaticBody3D.new()
	test_world.add_child(ground)
	var ground_shape := CollisionShape3D.new()
	var ground_box := BoxShape3D.new()
	ground_box.size = Vector3(200.0, 1.0, 200.0)
	ground_shape.shape = ground_box
	ground_shape.position.y = -0.5
	ground.add_child(ground_shape)

	var vehicle := VehicleBody3D.new()
	vehicle.mass = TEST_MASS
	vehicle.position = Vector3(0.0, 0.9, 0.0)
	test_world.add_child(vehicle)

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
			wheel.suspension_rest_length = 0.22
			wheel.wheel_friction_slip = 3.0
			wheel.suspension_stiffness = 25.0
			wheel.damping_compression = 0.35
			wheel.damping_relaxation = 0.45
			wheel.use_as_steering = axle == 0
			wheel.use_as_traction = axle == 1
			vehicle.add_child(wheel)

	# Allow suspension to settle before measuring.
	for frame in range(90):
		await process_frame

	# Acceleration test.
	vehicle.engine_force = 45.0
	vehicle.brake = 0.0
	vehicle.steering = 0.0
	for frame in range(180):
		await process_frame
	var acceleration_speed := vehicle.linear_velocity.length()

	# Braking test from the attained speed.
	vehicle.engine_force = 0.0
	vehicle.brake = 30.0
	for frame in range(120):
		await process_frame
	var braking_speed := vehicle.linear_velocity.length()

	# Steering response test at low throttle.
	vehicle.brake = 0.0
	vehicle.engine_force = 25.0
	vehicle.steering = 0.28
	for frame in range(120):
		await process_frame
	var steering_yaw_rate := absf(vehicle.angular_velocity.y)

	print("ASTRION VehicleBody3D baseline: accel_speed=%.3f m/s brake_speed=%.3f m/s yaw_rate=%.4f rad/s" % [
		acceleration_speed, braking_speed, steering_yaw_rate
	])

	if acceleration_speed < 1.0:
		push_error("ASTRION VehicleBody3D benchmark failed: insufficient acceleration.")
		quit(1)
		return
	if braking_speed > acceleration_speed * 0.85:
		push_error("ASTRION VehicleBody3D benchmark failed: brakes did not reduce speed sufficiently.")
		quit(1)
		return
	if steering_yaw_rate < 0.01:
		push_error("ASTRION VehicleBody3D benchmark failed: front steering produced no measurable yaw.")
		quit(1)
		return

	print("ASTRION VehicleBody3D benchmark passed: acceleration, braking and steering response.")
	vehicle.queue_free()
	test_world.queue_free()
	quit(0)
