extends SceneTree

const RacingMain = preload("res://scripts/main.gd")
var _failed := false

func _expect(condition: bool, message: String) -> void:
	if _failed:
		return
	if not condition:
		_failed = true
		push_error("Assertion failed: " + message)
		quit(1)

func _initialize() -> void:
	call_deferred("_run_regressions")

func _run_regressions() -> void:
	_expect(is_equal_approx(RacingMain.resolve_steering_input(0.0, 0.0, true, false), 1.0), "Left touch must steer left.")
	_expect(is_equal_approx(RacingMain.resolve_steering_input(0.0, 0.0, false, true), -1.0), "Right touch must steer right.")
	_expect(is_equal_approx(RacingMain.resolve_steering_input(1.0, 0.0, false, false), 1.0), "Left keyboard action must steer left.")
	_expect(is_equal_approx(RacingMain.resolve_steering_input(0.0, 1.0, false, false), -1.0), "Right keyboard action must steer right.")
	_expect(is_equal_approx(RacingMain.resolve_steering_input(0.0, 0.0, false, false), 0.0), "Neutral steering must remain centered.")

	var speed_after_three_seconds := RacingMain.calculate_speed(0.0, 1.0, 0.0, 3.0)
	_expect(is_equal_approx(speed_after_three_seconds, 18.0), "Acceleration must be progressive; 3 seconds should not reach top speed.")
	var speed_after_five_seconds := RacingMain.calculate_speed(0.0, 1.0, 0.0, 5.0)
	_expect(speed_after_five_seconds > speed_after_three_seconds, "Holding throttle must increase speed monotonically.")
	var capped_speed := RacingMain.calculate_speed(74.0, 1.0, 0.0, 5.0)
	_expect(is_equal_approx(capped_speed, 75.0), "Speed must respect the configured maximum.")
	var braked_speed := RacingMain.calculate_speed(30.0, 0.0, 1.0, 1.0)
	_expect(braked_speed < 30.0 and braked_speed >= 0.0, "Brake must slow the car without reversing.")
	var brake_priority_speed := RacingMain.calculate_speed(30.0, 1.0, 1.0, 1.0)
	_expect(is_equal_approx(brake_priority_speed, 2.0), "Brake must take priority when both pedals are held.")
	var coasting_speed := RacingMain.calculate_speed(30.0, 0.0, 0.0, 1.0)
	_expect(coasting_speed < 30.0, "Coasting must reduce speed.")

	var race_scene: Node = load("res://scenes/main.tscn").instantiate()
	root.add_child(race_scene)
	await process_frame
	var camera := race_scene.find_child("PlayerChaseCamera", true, false) as Camera3D
	_expect(camera != null, "Race scene must create its chase camera.")
	_expect(camera.current, "Chase camera must be the active camera.")
	_expect(is_equal_approx(camera.fov, 60.0), "Hero-car camera must retain the tighter cinematic field of view.")
	_expect(camera.position.distance_to(Vector3.ZERO) < 12.0, "Hero-car camera must keep a close chase framing.")
	_expect(camera.position.x > 1.5, "Hero-car camera must retain the three-quarter rear showcase angle.")

	var hero_body := race_scene.find_child("ASTRION_GT_ContinuousSculptedBody", true, false) as MeshInstance3D
	_expect(hero_body != null and hero_body.mesh != null, "Hero GT must use its continuous sculpted body mesh.")
	_expect(hero_body.mesh.get_surface_count() == 1, "Hero GT body must remain a single draw surface.")
	_expect(race_scene.find_child("PanoramicFrontWindshield", true, false) is MeshInstance3D, "Hero GT must have a dedicated panoramic windshield.")
	_expect(race_scene.find_child("RearHatchGlass", true, false) is MeshInstance3D, "Hero GT must have a dedicated rear glass panel.")
	_expect(race_scene.find_child("DriverSideQuarterGlass", true, false) is MeshInstance3D, "Hero GT must have driver-side glazing.")
	_expect(race_scene.find_child("PassengerSideQuarterGlass", true, false) is MeshInstance3D, "Hero GT must have passenger-side glazing.")
	_expect(race_scene.find_child("GTBucketSeatBase", true, false) is MeshInstance3D, "Hero GT must expose a detailed cockpit seat.")
	_expect(race_scene.find_child("GTWraparoundDashboard", true, false) is MeshInstance3D, "Hero GT must include a wraparound cockpit dashboard.")
	_expect(race_scene.find_child("GTLeatherSteeringWheel", true, false) is MeshInstance3D, "Hero GT must include a visible steering wheel.")
	_expect(race_scene.find_child("ASTRIONRearBadge", true, false) is Label3D, "Hero GT must carry its original ASTRION rear identity.")
	_expect(race_scene.find_child("ASTRIONRearPlate", true, false) is MeshInstance3D, "Hero GT must include a finished rear plate.")
	var hero_car := race_scene.find_child("ASTRIONHeroGT", true, false) as Node3D
	_expect(hero_car != null, "Race scene must expose the player hero GT root.")
	var left_headlamp: SpotLight3D = hero_car.find_child("AdaptiveLEDHeadlampLeft", true, false) as SpotLight3D if hero_car != null else null
	var right_headlamp: SpotLight3D = hero_car.find_child("AdaptiveLEDHeadlampRight", true, false) as SpotLight3D if hero_car != null else null
	_expect(left_headlamp != null and right_headlamp != null, "Hero GT must have left and right functional adaptive LED headlamps.")
	if left_headlamp != null:
		_expect(not left_headlamp.shadow_enabled, "Mobile left headlamp must not allocate a real-time shadow map.")
	if right_headlamp != null:
		_expect(not right_headlamp.shadow_enabled, "Mobile right headlamp must not allocate a real-time shadow map.")
	var wheel_batches := race_scene.find_children("ForgedTenSpokeWheelBatch", "MultiMeshInstance3D", true, false)
	_expect(wheel_batches.size() == 4, "Hero GT must expose four batched forged wheel faces.")
	for wheel_batch in wheel_batches:
		var batch := wheel_batch as MultiMeshInstance3D
		_expect(batch.multimesh != null and batch.multimesh.instance_count == 10, "Each forged wheel must batch ten spokes.")
	var brake_rotors := race_scene.find_children("VentilatedBrakeRotor", "MeshInstance3D", true, false)
	var brake_calipers := race_scene.find_children("PerformanceBrakeCaliper", "MeshInstance3D", true, false)
	_expect(brake_rotors.size() == 4, "Hero GT must have four visible brake rotors.")
	_expect(brake_calipers.size() == 4, "Hero GT must have four performance brake calipers.")
	var tire_treads := race_scene.find_children("DirectionalTireTread", "MultiMeshInstance3D", true, false)
	_expect(tire_treads.size() == 4, "Hero GT must have four instanced directional tire tread assemblies.")
	for tire_tread in tire_treads:
		var tread_batch := (tire_tread as MultiMeshInstance3D).multimesh
		_expect(tread_batch != null and tread_batch.instance_count == 28, "Each tire must batch 28 tread blocks.")

	if _failed:
		return
	print("ASTRION Racing regression checks passed: controls, cinematic camera, sculpted GT body, panoramic glazing, cockpit, adaptive LED headlamps and forged wheels, brake assemblies and instanced tire tread.")
	race_scene.queue_free()
	quit()
