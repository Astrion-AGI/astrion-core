extends SceneTree

const RacingMain = preload("res://scripts/main.gd")
const RacingAudio = preload("res://scripts/audio/procedural_racing_audio.gd")

func _initialize() -> void:
	call_deferred("_run_regressions")

func _run_regressions() -> void:
	assert(is_equal_approx(RacingAudio.calculate_shift_torque_factor(0.0), 1.0), "Engine audio must return to full level after a gear shift.")
	assert(is_equal_approx(RacingAudio.calculate_shift_torque_factor(1.0), 0.42), "A gear change must create a short, audible torque-cut cue.")
	assert(is_equal_approx(RacingAudio.calculate_shift_torque_factor(0.5), 0.71), "The gear-shift torque cut must decay smoothly.")
	assert(RacingAudio.calculate_engine_gear(0.0) == 1, "Stationary vehicle must show first gear.")
	assert(RacingAudio.calculate_engine_gear(27.0) == 3, "Gear display must follow the audio drivetrain shift bands.")
	assert(RacingAudio.calculate_engine_gear(75.0) == 6, "Maximum speed must remain in sixth gear.")
	assert(RacingAudio.calculate_engine_rpm_ratio(27.0) >= 0.28 and RacingAudio.calculate_engine_rpm_ratio(27.0) <= 1.0, "Displayed RPM ratio must remain inside the instrument range.")
	assert(is_equal_approx(RacingAudio.calculate_shift_crackle_mix(0.0, 1.0), 0.0), "Exhaust shift transient must be silent outside a gear change.")
	assert(is_equal_approx(RacingAudio.calculate_shift_crackle_mix(1.0, 0.0), 0.0), "Exhaust shift transient must not trigger on closed throttle.")
	assert(RacingAudio.calculate_shift_crackle_mix(1.0, 1.0) > RacingAudio.calculate_shift_crackle_mix(0.5, 0.5), "Loaded upshifts must produce a stronger transient.")
	assert(RacingAudio.calculate_shift_crackle_mix(2.0, 2.0) <= 0.035, "Exhaust transient must remain subtle and bounded.")
	assert(is_equal_approx(RacingMain.resolve_steering_input(0.0, 0.0, true, false), 1.0), "Left touch must steer left.")
	assert(is_equal_approx(RacingMain.resolve_steering_input(0.0, 0.0, false, true), -1.0), "Right touch must steer right.")
	assert(is_equal_approx(RacingMain.resolve_steering_input(1.0, 0.0, false, false), 1.0), "Left keyboard action must steer left.")
	assert(is_equal_approx(RacingMain.resolve_steering_input(0.0, 1.0, false, false), -1.0), "Right keyboard action must steer right.")
	assert(is_equal_approx(RacingMain.resolve_steering_input(0.0, 0.0, false, false), 0.0), "Neutral steering must remain centered.")
	assert(is_equal_approx(RacingMain.calculate_near_miss_nitro_bonus(1.8, 12.0), 0.0), "Near-miss reward must never trigger on contact-range passes.")
	assert(is_equal_approx(RacingMain.calculate_near_miss_nitro_bonus(4.0, 2.0), 0.0), "Near-miss reward must require a meaningful closing speed.")
	assert(RacingMain.calculate_near_miss_nitro_bonus(2.4, 14.0) > RacingMain.calculate_near_miss_nitro_bonus(5.8, 14.0), "Closer clean passes must earn a larger near-miss reward.")
	assert(RacingMain.calculate_near_miss_nitro_bonus(4.0, 30.0) <= 10.0, "Near-miss nitro reward must remain capped.")
	assert(is_equal_approx(RacingMain.calculate_speed_sensitive_steering_factor(0.0, false), 1.0), "Steering must retain full authority at rest.")
	assert(is_equal_approx(RacingMain.calculate_player_lateral_grip_blend(40.0, 0.0), RacingMain.calculate_player_lateral_grip(40.0, false)), "Drift grip blend must begin at normal grip.")
	assert(is_equal_approx(RacingMain.calculate_player_lateral_grip_blend(40.0, 1.0), RacingMain.calculate_player_lateral_grip(40.0, true)), "Drift grip blend must reach the established drift grip.")
	var half_drift_grip := RacingMain.calculate_player_lateral_grip_blend(40.0, 0.5)
	assert(half_drift_grip < RacingMain.calculate_player_lateral_grip(40.0, false) and half_drift_grip > RacingMain.calculate_player_lateral_grip(40.0, true), "Intermediate drift engagement must transition grip smoothly.")
	assert(is_equal_approx(RacingMain.calculate_player_lateral_grip_blend(40.0, 2.0), RacingMain.calculate_player_lateral_grip_blend(40.0, 1.0)), "Drift grip blend must clamp over-range input.")
	assert(RacingMain.calculate_speed_sensitive_steering_factor(75.0, false) < RacingMain.calculate_speed_sensitive_steering_factor(75.0, true), "Drift must preserve more steering authority than normal high-speed driving.")
	assert(RacingMain.calculate_speed_sensitive_steering_factor(75.0, false) >= 0.72, "High-speed steering taper must retain at least 72% authority.")
	assert(is_equal_approx(RacingMain.calculate_speed_sensitive_steering_factor(100.0, false), RacingMain.calculate_speed_sensitive_steering_factor(75.0, false)), "Steering taper must clamp above the vehicle speed limit.")

	assert(is_equal_approx(RacingMain.calculate_drift_smoke_intensity(false, 50.0, 8.0), 0.0), "Tire smoke must remain off outside a drift.")
	assert(is_equal_approx(RacingMain.calculate_drift_smoke_intensity(true, 10.0, 8.0), 0.0), "Tire smoke must remain off below the minimum drift speed.")
	assert(is_equal_approx(RacingMain.calculate_drift_smoke_intensity(true, 30.0, 0.0), 0.28), "A stable drift must retain a restrained baseline smoke plume.")
	assert(is_equal_approx(RacingMain.calculate_drift_smoke_intensity(true, 30.0, 8.0), 1.0), "Strong lateral slip must reach full tire-smoke intensity.")
	assert(is_equal_approx(RacingMain.calculate_drift_smoke_intensity(true, 75.0, 20.0), 1.0), "Tire-smoke intensity must remain bounded at maximum speed.")

	assert(is_equal_approx(RacingMain.calculate_opponent_proximity_awareness(30.0, 20.0), 0.0), "Distant rivals must not trigger proximity caution.")
	assert(RacingMain.calculate_opponent_proximity_awareness(12.0, 0.0) > 0.0, "Nearby rivals must register proximity even at equal speed.")
	assert(RacingMain.calculate_opponent_proximity_awareness(8.0, 24.0) > RacingMain.calculate_opponent_proximity_awareness(8.0, 0.0), "Fast-closing rivals must trigger stronger caution.")
	assert(is_equal_approx(RacingMain.calculate_opponent_proximity_awareness(0.0, 100.0), 1.0), "Immediate high-speed proximity must clamp to full awareness.")
	assert(is_equal_approx(RacingMain.calculate_opponent_safe_speed(100.0, 0.0), 100.0), "AI must retain full pace with no nearby traffic.")
	assert(is_equal_approx(RacingMain.calculate_opponent_safe_speed(100.0, 1.0), 62.0), "AI must reduce speed under maximum proximity caution.")
	assert(is_equal_approx(RacingMain.calculate_traction_control_factor(1.0, 35.0, 0.0, false), 1.0), "Traction control must not cut power with no lateral slip.")
	assert(is_equal_approx(RacingMain.calculate_traction_control_factor(1.0, 35.0, 0.0, true), 1.0), "Traction control must preserve intentional drift power.")
	assert(is_equal_approx(RacingMain.calculate_traction_control_factor(1.0, 5.0, 8.0, false), 1.0), "Traction control must not interfere with low-speed launches.")
	assert(RacingMain.calculate_traction_control_factor(1.0, 60.0, 8.0, false) < 1.0, "Excessive high-speed lateral slip must trigger a controlled power cut.")
	assert(RacingMain.calculate_traction_control_factor(1.0, 60.0, 80.0, false) >= 0.72, "Traction control power cut must remain bounded.")
	assert(is_equal_approx(RacingMain.calculate_traction_control_factor(0.0, 60.0, 80.0, false), 1.0), "Traction control must not affect a closed throttle.")

	assert(is_equal_approx(RacingMain.calculate_abs_brake_factor(0.0, 60.0, 20.0), 1.0), "ABS must not act when the brake is released.")
	assert(is_equal_approx(RacingMain.calculate_abs_brake_factor(1.0, 8.0, 20.0), 1.0), "ABS must preserve low-speed braking.")
	assert(is_equal_approx(RacingMain.calculate_abs_brake_factor(1.0, 60.0, 0.0), 1.0), "ABS must preserve full straight-line braking.")
	assert(RacingMain.calculate_abs_brake_factor(1.0, 60.0, 8.0) < 1.0, "ABS must ease braking when high-speed lateral slip approaches the grip limit.")
	assert(RacingMain.calculate_abs_brake_factor(1.0, 60.0, 80.0) >= 0.82, "ABS intervention must remain bounded.")
	assert(is_equal_approx(RacingMain.calculate_abs_brake_factor(0.15, 60.0, 80.0), 1.0), "ABS must ignore very light brake input.")

	assert(is_equal_approx(RacingMain.calculate_brake_light_energy(0.0), 0.8), "Tail lamps must retain a low night-running glow without braking.")
	assert(is_equal_approx(RacingMain.calculate_brake_light_energy(0.5), 2.5), "Brake-lamp brightness must scale smoothly with half pedal pressure.")
	assert(is_equal_approx(RacingMain.calculate_brake_light_energy(1.0), 4.2), "Full braking must produce maximum brake-lamp intensity.")
	assert(is_equal_approx(RacingMain.calculate_brake_light_energy(2.0), 4.2), "Brake-lamp intensity must clamp over-range pedal input.")
	assert(is_equal_approx(RacingMain.calculate_brake_light_energy(-1.0), 0.8), "Brake-lamp intensity must clamp negative pedal input.")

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

	var race_scene: Node = load("res://scenes/main.tscn").instantiate()
	root.add_child(race_scene)
	await process_frame
	var camera := race_scene.find_child("PlayerChaseCamera", true, false) as Camera3D
	assert(camera != null, "Race scene must create its chase camera.")
	assert(camera.current, "Chase camera must be the active camera.")
	var skyline_architecture := race_scene.find_child("ASTRIONCityArchitectureDetails", true, false) as MultiMeshInstance3D
	assert(skyline_architecture != null and skyline_architecture.multimesh.instance_count >= 700, "Skyline must retain the batched facade spandrels and vertical mullions across the tower ring.")
	var garage_light_batch := race_scene.find_child("ASTRIONPitGarageLEDStrips", true, false) as MultiMeshInstance3D
	assert(garage_light_batch != null and garage_light_batch.multimesh.instance_count == 16, "Pit garages must retain two batched overhead LED strips per bay.")
	var garage_bay_number_count := 0
	for child in race_scene.find_children("PitGarageBayNumber*", "Label3D", true, false):
		garage_bay_number_count += 1
	assert(garage_bay_number_count == 8, "All eight pit garages must display a numbered bay marker.")

	print("ASTRION Racing regression checks passed: steering, acceleration, braking, coasting, speed cap, speed-reactive camera framing and active camera.")
	race_scene.queue_free()
	quit()
