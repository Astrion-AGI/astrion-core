extends SceneTree

const RacingMain = preload("res://scripts/main.gd")

func _initialize() -> void:
	call_deferred("_run_regressions")

func _run_regressions() -> void:
	assert(is_equal_approx(RacingMain.resolve_steering_input(0.0, 0.0, true, false), 1.0), "Left touch must steer left.")
	assert(is_equal_approx(RacingMain.resolve_steering_input(0.0, 0.0, false, true), -1.0), "Right touch must steer right.")
	assert(is_equal_approx(RacingMain.resolve_steering_input(1.0, 0.0, false, false), 1.0), "Left keyboard action must steer left.")
	assert(is_equal_approx(RacingMain.resolve_steering_input(0.0, 1.0, false, false), -1.0), "Right keyboard action must steer right.")
	assert(is_equal_approx(RacingMain.resolve_steering_input(0.0, 0.0, false, false), 0.0), "Neutral steering must remain centered.")

	assert(is_equal_approx(RacingMain.calculate_camera_fov(0.0, false), 62.0), "Chase camera must frame the hero car closely at low speed.")
	assert(is_equal_approx(RacingMain.calculate_camera_fov(75.0, false), 70.0), "Camera FOV must widen progressively with speed.")
	assert(is_equal_approx(RacingMain.calculate_camera_fov(20.0, true), 76.0), "Nitro must trigger a distinct speed-camera cue.")
	assert(is_equal_approx(RacingMain.calculate_camera_lookahead(0.0, false), 9.0), "The stationary chase camera must prioritize visible racing surface over the distant horizon.")
	assert(is_equal_approx(RacingMain.calculate_camera_lookahead(75.0, false), 17.0), "High-speed camera lookahead must extend progressively for corner preview.")
	assert(is_equal_approx(RacingMain.calculate_camera_lookahead(75.0, true), 21.0), "Nitro camera lookahead must retain an additional horizon cue.")

	var speed_after_three_seconds := RacingMain.calculate_speed(0.0, 1.0, 0.0, 3.0)
	assert(is_equal_approx(speed_after_three_seconds, 18.0), "Acceleration must be progressive; 3 seconds should not reach top speed.")
	var speed_after_five_seconds := RacingMain.calculate_speed(0.0, 1.0, 0.0, 5.0)
	assert(speed_after_five_seconds > speed_after_three_seconds, "Holding throttle must increase speed monotonically.")
	var capped_speed := RacingMain.calculate_speed(74.0, 1.0, 0.0, 5.0)
	assert(is_equal_approx(capped_speed, 75.0), "Speed must respect the configured maximum.")
	var braked_speed := RacingMain.calculate_speed(30.0, 0.0, 1.0, 1.0)
	assert(braked_speed < 30.0 and braked_speed >= 0.0, "Brake must slow the car without reversing.")
	var brake_priority_speed := RacingMain.calculate_speed(30.0, 1.0, 1.0, 1.0)
	assert(is_equal_approx(brake_priority_speed, 2.0), "Brake must take priority when both pedals are held.")
	var coasting_speed := RacingMain.calculate_speed(30.0, 0.0, 0.0, 1.0)
	assert(coasting_speed < 30.0, "Coasting must reduce speed.")

	# Tactical AI must leave a blocked lane when a rival is closing, but avoid
	# unnecessary weaving when traffic is clear or moving away.
	var clear_lane := RacingMain.choose_ai_tactical_lane(0.0, 0.0, 0.0, 40.0, 0.0, [])
	assert(is_zero_approx(clear_lane), "AI must hold its racing line when the road ahead is clear.")
	var closing_rival_lane := RacingMain.choose_ai_tactical_lane(0.0, 0.0, 0.0, 5.0, 0.0, [], [], [], 12.0)
	assert(absf(closing_rival_lane) >= 2.6, "AI must select a separate tactical lane when a rival is close and closing.")
	var receding_rival_lane := RacingMain.choose_ai_tactical_lane(0.0, 0.0, 0.0, 5.0, 0.0, [], [], [], -12.0)
	assert(is_zero_approx(receding_rival_lane), "AI must not weave away from a rival that is pulling away.")
	var blocked_by_two_rivals := RacingMain.choose_ai_tactical_lane(0.0, 0.0, 0.7, 7.0, 0.0, [0.0, 2.7], [6.0, -4.0], [9.0, -3.0], 8.0)
	assert(absf(blocked_by_two_rivals) >= 2.6, "AI must consider multiple rival lanes and choose a safer passing corridor.")
	assert(RacingMain.should_switch_ai_lane(11.0, 5.0), "AI must accept a safety gain at the exact switching threshold.")
	assert(not RacingMain.should_switch_ai_lane(10.99, 5.0), "AI must reject a gain just below the switching threshold.")
	assert(not RacingMain.should_switch_ai_lane(8.0, 5.0), "AI must reject marginal lane changes to prevent weaving.")

	var race_scene: Node = load("res://scenes/main.tscn").instantiate()
	root.add_child(race_scene)
	await process_frame
	var camera := race_scene.find_child("PlayerChaseCamera", true, false) as Camera3D
	assert(camera != null, "Race scene must create its chase camera.")
	assert(camera.current, "Chase camera must be the active camera.")
	var skyline_architecture := race_scene.find_child("ASTRIONCityArchitectureDetails", true, false) as MultiMeshInstance3D
	assert(skyline_architecture != null and skyline_architecture.multimesh.instance_count >= 700, "Skyline must retain the batched facade spandrels and vertical mullions across the tower ring.")

	print("ASTRION Racing regression checks passed: vehicle controls, camera, tactical lane selection, closing/receding traffic, multi-rival passing and lane-change hysteresis.")
	race_scene.queue_free()
	quit()
