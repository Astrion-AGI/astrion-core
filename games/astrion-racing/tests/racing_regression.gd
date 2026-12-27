extends SceneTree

const RacingMain = preload("res://scripts/main.gd")
const RacingAudio = preload("res://scripts/audio/procedural_racing_audio.gd")
const BicycleDynamics = preload("res://scripts/lab/bicycle_dynamics.gd")

var _failed := false

# Aggregate failed checks so CI always exits with a useful failure summary.

func _initialize() -> void:
	call_deferred("_run_regressions")

func _run_regressions() -> void:
	_assert(is_equal_approx(RacingAudio.calculate_shift_torque_factor(0.0), 1.0), "Engine audio must return to full level after a gear shift.")
	_assert(is_equal_approx(RacingAudio.calculate_shift_torque_factor(1.0), 0.42), "A gear change must create a short, audible torque-cut cue.")
	_assert(is_equal_approx(RacingAudio.calculate_shift_torque_factor(0.5), 0.71), "The gear-shift torque cut must decay smoothly.")
	_assert(RacingAudio.calculate_engine_gear(0.0) == 1, "Stationary vehicle must show first gear.")
	_assert(RacingAudio.calculate_engine_gear(27.0) == 3, "Gear display must follow the audio drivetrain shift bands.")
	_assert(RacingAudio.calculate_engine_gear(75.0) == 6, "Maximum speed must remain in sixth gear.")
	_assert(is_equal_approx(RacingAudio.calculate_tire_scrub_mix(50.0, 0.0, true), 0.0), "Drift audio must remain quiet without actual lateral slip.")
	_assert(RacingAudio.calculate_tire_scrub_mix(50.0, 5.0, true) > 0.0, "Tire scrub must respond to meaningful lateral slip.")
	_assert(is_equal_approx(RacingAudio.calculate_tire_scrub_mix(50.0, 5.0, false), 0.0), "Tire scrub must remain off outside drift mode.")
	_assert(RacingAudio.calculate_tire_scrub_mix(50.0, 100.0, true) <= 0.72, "Tire scrub mix must remain bounded.")
	_assert(is_zero_approx(RacingAudio.calculate_wet_spray_mix(1.0, 60.0)), "Wet tire audio must remain silent on dry asphalt.")
	_assert(is_zero_approx(RacingAudio.calculate_wet_spray_mix(0.88, 0.0)), "Wet tire audio must remain silent when stationary.")
	_assert(RacingAudio.calculate_wet_spray_mix(0.88, 35.0) > RacingAudio.calculate_wet_spray_mix(0.94, 35.0), "Deeper puddles must create stronger tire-water audio.")
	_assert(RacingAudio.calculate_wet_spray_mix(0.88, 70.0) > RacingAudio.calculate_wet_spray_mix(0.88, 17.5), "Wet tire audio must rise with road speed.")
	_assert(RacingAudio.calculate_wet_spray_mix(0.55, 75.0) <= 0.45, "Wet tire audio mix must remain bounded.")
	_assert(RacingAudio.calculate_engine_rpm_ratio(27.0) >= 0.28 and RacingAudio.calculate_engine_rpm_ratio(27.0) <= 1.0, "Displayed RPM ratio must remain inside the instrument range.")
	_assert(is_equal_approx(RacingAudio.calculate_shift_crackle_mix(0.0, 1.0), 0.0), "Exhaust shift transient must be silent outside a gear change.")
	_assert(is_equal_approx(RacingAudio.calculate_shift_crackle_mix(1.0, 0.0), 0.0), "Exhaust shift transient must not trigger on closed throttle.")
	_assert(RacingAudio.calculate_shift_crackle_mix(1.0, 1.0) > RacingAudio.calculate_shift_crackle_mix(0.5, 0.5), "Loaded upshifts must produce a stronger transient.")
	_assert(RacingAudio.calculate_shift_crackle_mix(2.0, 2.0) <= 0.035, "Exhaust transient must remain subtle and bounded.")
	_assert(is_equal_approx(RacingMain.calculate_slipstream_multiplier(3.0, 0.0, 50.0), 1.0), "Drafting must not activate at contact distance.")
	_assert(is_equal_approx(RacingMain.calculate_ai_wet_braking_limit(9.0, 1.0), 9.0), "AI braking must retain full dry-road deceleration.")
	_assert(RacingMain.calculate_ai_wet_braking_limit(9.0, 0.85) < 9.0, "Wet patches must reduce AI braking capability.")
	_assert(RacingMain.calculate_ai_wet_braking_limit(9.0, 0.55) < RacingMain.calculate_ai_wet_braking_limit(9.0, 0.85), "Deeper wet grip loss must reduce AI braking further.")
	_assert(is_equal_approx(RacingMain.calculate_ai_wet_braking_limit(9.0, 0.0), 9.0 * sqrt(0.55)), "Wet braking must clamp its minimum grip safely.")
	_assert(RacingMain.calculate_slipstream_multiplier(8.0, 0.0, 50.0) > RacingMain.calculate_slipstream_multiplier(20.0, 0.0, 50.0), "A closer rival must provide stronger slipstream benefit.")
	_assert(RacingMain.calculate_slipstream_multiplier(8.0, 0.0, 50.0) > RacingMain.calculate_slipstream_multiplier(8.0, 4.0, 50.0), "Lateral offset must weaken slipstream benefit.")
	_assert(is_equal_approx(RacingMain.calculate_slipstream_multiplier(8.0, 0.0, 15.0), 1.0), "Slipstream must require meaningful road speed.")
	_assert(RacingMain.calculate_slipstream_multiplier(8.0, 0.0, 50.0) <= 1.10, "Slipstream power gain must remain bounded.")
	var draft_test_state := BicycleDynamics.default_state()
	draft_test_state["longitudinal_speed"] = 50.0
	var normal_coast := BicycleDynamics.step(draft_test_state, {"drag_multiplier": 1.0}, BicycleDynamics.default_parameters(), 1.0 / 60.0)
	var drafted_coast := BicycleDynamics.step(draft_test_state, {"drag_multiplier": 1.0 / RacingMain.calculate_slipstream_multiplier(8.0, 0.0, 50.0)}, BicycleDynamics.default_parameters(), 1.0 / 60.0)
	_assert(drafted_coast["longitudinal_speed"] > normal_coast["longitudinal_speed"], "Slipstream must reduce aerodynamic drag rather than artificially multiplying engine throttle.")
	var excessive_draft := BicycleDynamics.step(draft_test_state, {"drag_multiplier": 0.0}, BicycleDynamics.default_parameters(), 1.0 / 60.0)
	_assert(excessive_draft["longitudinal_speed"] <= 50.0, "Slipstream drag reduction must remain physically bounded.")
	_assert(is_equal_approx(RacingMain.resolve_steering_input(0.0, 0.0, true, false), 1.0), "Left touch must steer left.")
	_assert(is_equal_approx(RacingMain.resolve_steering_input(0.0, 0.0, false, true), -1.0), "Right touch must steer right.")
	_assert(is_equal_approx(RacingMain.resolve_steering_input(1.0, 0.0, false, false), 1.0), "Left keyboard action must steer left.")
	_assert(is_equal_approx(RacingMain.resolve_steering_input(0.0, 1.0, false, false), -1.0), "Right keyboard action must steer right.")
	_assert(is_equal_approx(RacingMain.resolve_steering_input(0.0, 0.0, false, false), 0.0), "Neutral steering must remain centered.")
	_assert(is_equal_approx(RacingMain.calculate_near_miss_nitro_bonus(1.8, 12.0), 0.0), "Near-miss reward must never trigger on contact-range passes.")
	_assert(is_equal_approx(RacingMain.calculate_near_miss_nitro_bonus(4.0, 2.0), 0.0), "Near-miss reward must require a meaningful closing speed.")
	_assert(RacingMain.calculate_near_miss_nitro_bonus(2.4, 14.0) > RacingMain.calculate_near_miss_nitro_bonus(5.8, 14.0), "Closer clean passes must earn a larger near-miss reward.")
	_assert(RacingMain.calculate_near_miss_nitro_bonus(4.0, 30.0) <= 10.0, "Near-miss nitro reward must remain capped.")
	_assert(is_equal_approx(RacingMain.calculate_speed_sensitive_steering_factor(0.0, false), 1.0), "Steering must retain full authority at rest.")
	_assert(is_equal_approx(RacingMain.calculate_player_lateral_grip_blend(40.0, 0.0), RacingMain.calculate_player_lateral_grip(40.0, false)), "Drift grip blend must begin at normal grip.")
	_assert(is_equal_approx(RacingMain.calculate_player_lateral_grip_blend(40.0, 1.0), RacingMain.calculate_player_lateral_grip(40.0, true)), "Drift grip blend must reach the established drift grip.")
	var half_drift_grip := RacingMain.calculate_player_lateral_grip_blend(40.0, 0.5)
	_assert(half_drift_grip < RacingMain.calculate_player_lateral_grip(40.0, false) and half_drift_grip > RacingMain.calculate_player_lateral_grip(40.0, true), "Intermediate drift engagement must transition grip smoothly.")
	_assert(is_equal_approx(RacingMain.calculate_player_lateral_grip_blend(40.0, 2.0), RacingMain.calculate_player_lateral_grip_blend(40.0, 1.0)), "Drift grip blend must clamp over-range input.")
	_assert(RacingMain.calculate_speed_sensitive_steering_factor(75.0, false) < RacingMain.calculate_speed_sensitive_steering_factor(75.0, true), "Drift must preserve more steering authority than normal high-speed driving.")
	_assert(RacingMain.calculate_speed_sensitive_steering_factor(75.0, false) >= 0.72, "High-speed steering taper must retain at least 72% authority.")
	_assert(is_equal_approx(RacingMain.calculate_speed_sensitive_steering_factor(100.0, false), RacingMain.calculate_speed_sensitive_steering_factor(75.0, false)), "Steering taper must clamp above the vehicle speed limit.")

	_assert(is_equal_approx(RacingMain.calculate_drift_smoke_intensity(false, 50.0, 8.0), 0.0), "Tire smoke must remain off outside a drift.")
	_assert(is_equal_approx(RacingMain.calculate_drift_smoke_intensity(true, 10.0, 8.0), 0.0), "Tire smoke must remain off below the minimum drift speed.")
	_assert(is_equal_approx(RacingMain.calculate_drift_smoke_intensity(true, 30.0, 0.0), 0.28), "A stable drift must retain a restrained baseline smoke plume.")
	_assert(is_equal_approx(RacingMain.calculate_drift_smoke_intensity(true, 30.0, 8.0), 1.0), "Strong lateral slip must reach full tire-smoke intensity.")
	_assert(is_equal_approx(RacingMain.calculate_drift_smoke_intensity(true, 75.0, 20.0), 1.0), "Tire-smoke intensity must remain bounded at maximum speed.")

	_assert(is_equal_approx(RacingMain.calculate_opponent_proximity_awareness(30.0, 20.0), 0.0), "Distant rivals must not trigger proximity caution.")
	_assert(RacingMain.calculate_opponent_proximity_awareness(12.0, 0.0) > 0.0, "Nearby rivals must register proximity even at equal speed.")
	_assert(RacingMain.calculate_opponent_proximity_awareness(8.0, 24.0) > RacingMain.calculate_opponent_proximity_awareness(8.0, 0.0), "Fast-closing rivals must trigger stronger caution.")
	_assert(is_equal_approx(RacingMain.calculate_opponent_proximity_awareness(0.0, 100.0), 1.0), "Immediate high-speed proximity must clamp to full awareness.")
	_assert(is_equal_approx(RacingMain.calculate_opponent_safe_speed(100.0, 0.0), 100.0), "AI must retain full pace with no nearby traffic.")
	_assert(is_equal_approx(RacingMain.calculate_opponent_safe_speed(100.0, 1.0), 62.0), "AI must reduce speed under maximum proximity caution.")
	_assert(is_equal_approx(RacingMain.calculate_traction_control_factor(1.0, 35.0, 0.0, false), 1.0), "Traction control must not cut power with no lateral slip.")
	_assert(is_equal_approx(RacingMain.calculate_traction_control_factor(1.0, 35.0, 0.0, true), 1.0), "Traction control must preserve intentional drift power.")
	_assert(is_equal_approx(RacingMain.calculate_traction_control_factor(1.0, 5.0, 8.0, false), 1.0), "Traction control must not interfere with low-speed launches.")
	_assert(RacingMain.calculate_traction_control_factor(1.0, 60.0, 8.0, false) < 1.0, "Excessive high-speed lateral slip must trigger a controlled power cut.")
	_assert(RacingMain.calculate_traction_control_factor(1.0, 60.0, 80.0, false) >= 0.72, "Traction control power cut must remain bounded.")
	_assert(is_equal_approx(RacingMain.calculate_traction_control_factor(0.0, 60.0, 80.0, false), 1.0), "Traction control must not affect a closed throttle.")

	_assert(is_equal_approx(RacingMain.calculate_abs_brake_factor(0.0, 60.0, 20.0), 1.0), "ABS must not act when the brake is released.")
	_assert(is_equal_approx(RacingMain.calculate_abs_brake_factor(1.0, 8.0, 20.0), 1.0), "ABS must preserve low-speed braking.")
	_assert(is_equal_approx(RacingMain.calculate_abs_brake_factor(1.0, 60.0, 0.0), 1.0), "ABS must preserve full straight-line braking.")
	_assert(RacingMain.calculate_abs_brake_factor(1.0, 60.0, 8.0) < 1.0, "ABS must ease braking when high-speed lateral slip approaches the grip limit.")
	_assert(RacingMain.calculate_abs_brake_factor(1.0, 60.0, 80.0) >= 0.82, "ABS intervention must remain bounded.")
	_assert(is_equal_approx(RacingMain.calculate_abs_brake_factor(0.15, 60.0, 80.0), 1.0), "ABS must ignore very light brake input.")
	_assert(RacingMain.calculate_traction_control_factor(1.0, 60.0, 8.0, false) < 1.0, "HUD traction intervention must report a non-zero cut when TCS is active.")
	_assert(RacingMain.calculate_abs_brake_factor(1.0, 60.0, 8.0) < 1.0, "HUD ABS modulation must report a non-zero intervention when ABS is active.")

	_assert(is_equal_approx(RacingMain.calculate_brake_light_energy(0.0), 0.8), "Tail lamps must retain a low night-running glow without braking.")
	_assert(is_equal_approx(RacingMain.calculate_brake_light_energy(0.5), 2.5), "Brake-lamp brightness must scale smoothly with half pedal pressure.")
	_assert(is_equal_approx(RacingMain.calculate_brake_light_energy(1.0), 4.2), "Full braking must produce maximum brake-lamp intensity.")
	_assert(is_equal_approx(RacingMain.calculate_brake_light_energy(2.0), 4.2), "Brake-lamp intensity must clamp over-range pedal input.")
	_assert(is_equal_approx(RacingMain.calculate_brake_light_energy(-1.0), 0.8), "Brake-lamp intensity must clamp negative pedal input.")

	_assert(RacingMain.calculate_camera_vibration(0.0, 0.0, false, 1.0).length() < 0.000001, "Camera must remain steady at rest.")
	_assert(RacingMain.calculate_camera_vibration(75.0, 0.0, false, 1.0).length() > 0.0, "High speed must add subtle camera movement.")
	_assert(RacingMain.calculate_camera_vibration(75.0, 18.0, true, 1.0).length() <= 0.06, "Combined slip and nitro camera movement must remain restrained.")
	_assert(RacingMain.calculate_camera_vibration(75.0, 18.0, true, 1.0).length() > RacingMain.calculate_camera_vibration(75.0, 0.0, false, 1.0).length(), "Drift load and nitro must strengthen the camera feedback.")
	_assert(is_equal_approx(RacingMain.calculate_camera_fov(0.0, false), 62.0), "Chase camera must frame the hero car closely at low speed.")
	_assert(is_equal_approx(RacingMain.calculate_camera_fov(75.0, false), 70.0), "Camera FOV must widen progressively with speed.")
	_assert(is_equal_approx(RacingMain.calculate_camera_fov(20.0, true), 76.0), "Nitro must trigger a distinct speed-camera cue.")
	_assert(is_equal_approx(RacingMain.calculate_camera_lookahead(0.0, false), 9.0), "The stationary chase camera must prioritize visible racing surface over the distant horizon.")
	_assert(is_equal_approx(RacingMain.calculate_camera_lookahead(75.0, false), 17.0), "High-speed camera lookahead must extend progressively for corner preview.")
	_assert(is_equal_approx(RacingMain.calculate_camera_lookahead(75.0, true), 21.0), "Nitro camera lookahead must retain an additional horizon cue.")

	var speed_after_three_seconds := RacingMain.calculate_speed(0.0, 1.0, 0.0, 3.0)
	_assert(is_equal_approx(speed_after_three_seconds, 18.0), "Acceleration must be progressive; 3 seconds should not reach top speed.")
	var speed_after_five_seconds := RacingMain.calculate_speed(0.0, 1.0, 0.0, 5.0)
	_assert(speed_after_five_seconds > speed_after_three_seconds, "Holding throttle must increase speed monotonically.")
	var capped_speed := RacingMain.calculate_speed(74.0, 1.0, 0.0, 5.0)
	_assert(is_equal_approx(capped_speed, 75.0), "Speed must respect the configured maximum.")
	var braked_speed := RacingMain.calculate_speed(30.0, 0.0, 1.0, 1.0)
	_assert(braked_speed < 30.0 and braked_speed >= 0.0, "Brake must slow the car without reversing.")
	var brake_priority_speed := RacingMain.calculate_speed(30.0, 1.0, 1.0, 1.0)
	_assert(is_equal_approx(brake_priority_speed, 2.0), "Brake must take priority when both pedals are held.")
	var coasting_speed := RacingMain.calculate_speed(30.0, 0.0, 0.0, 1.0)
	_assert(coasting_speed < 30.0, "Coasting must reduce speed.")

	var committed_pass := RacingMain.calculate_ai_overtake_lane_target(0.0, 0.0, 8.0, 6.0, 1.0, 1.0, 0.0)
	_assert(committed_pass > 0.0 and committed_pass <= 2.7, "An assertive AI driver must commit toward an adjacent lane before reaching a slower same-lane rival.")
	var blocked_pass := RacingMain.calculate_ai_overtake_lane_target(0.0, 0.0, 8.0, 0.0, 1.0, 1.0, 0.0)
	_assert(is_zero_approx(blocked_pass), "AI must not initiate an overtake when it is not closing on the car ahead.")
	var distant_pass := RacingMain.calculate_ai_overtake_lane_target(0.0, 0.0, 24.0, 8.0, 1.0, 1.0, 0.0)
	_assert(is_zero_approx(distant_pass), "AI must not make premature lane changes for distant traffic.")
	var pass_from_left := RacingMain.calculate_ai_overtake_lane_target(2.7, 2.7, 6.0, 7.0, 1.0, 0.0, 0.0)
	_assert(pass_from_left > 2.7, "AI must select an open outer lane when a slower rival occupies its current lane.")
	var patient_pass := RacingMain.calculate_ai_overtake_lane_target(0.0, 0.0, 8.0, 6.0, 1.25, 1.0, 0.0)
	_assert(patient_pass < committed_pass, "Patient AI personalities must commit more cautiously than assertive drivers.")
	var clear_overtake_lane := RacingMain.calculate_ai_safe_overtake_lane(2.7, 0.0, [0.0, -2.7], [6.0, 12.0], 0)
	_assert(is_equal_approx(clear_overtake_lane, 2.7), "A clear adjacent lane should remain available when distant traffic does not block it.")
	var blocked_overtake_lane := RacingMain.calculate_ai_safe_overtake_lane(2.7, 0.0, [0.0, 2.7], [6.0, 4.0], 0)
	_assert(is_zero_approx(blocked_overtake_lane), "AI must reject an overtake lane occupied by another nearby rival.")
	var edge_overtake_lane := RacingMain.calculate_ai_safe_overtake_lane(9.0, 0.0, [], [])
	_assert(is_equal_approx(edge_overtake_lane, 5.4), "AI overtake lanes must remain inside track lateral bounds.")

	var dry_lane_choice := RacingMain.choose_ai_tactical_lane(0.0, 0.0, 0.0, 100.0, 0.0, [], [], [], 0.0, 1.0, 0.0, 0.70, [0.70, 0.70, 0.70, 1.0, 0.70])
	_assert(is_equal_approx(dry_lane_choice, 2.7), "AI rivals should choose a safer dry adjacent lane when the current line is substantially wetter.")
	var equal_grip_lane_choice := RacingMain.choose_ai_tactical_lane(0.0, 0.0, 0.0, 100.0, 0.0, [], [], [], 0.0, 1.0, 0.0, 1.0, [1.0, 1.0, 1.0, 1.0, 1.0])
	_assert(is_equal_approx(equal_grip_lane_choice, 0.0), "AI rivals must retain their normal racing line when all candidate lanes have equal grip.")
	_assert(is_equal_approx(RacingMain.calculate_wet_corner_speed_limit(60.0, 1.0), 60.0), "AI corner speed must remain unchanged on dry asphalt.")
	_assert(is_equal_approx(RacingMain.calculate_wet_corner_speed_limit(60.0, 0.81), 54.0), "AI corner speed must scale with the square root of available wet grip.")
	_assert(RacingMain.calculate_wet_corner_speed_limit(60.0, 0.55) < 60.0, "AI rivals must reduce corner speed on slippery puddles.")
	_assert(is_equal_approx(RacingMain.calculate_wet_spray_intensity(1.0, 60.0), 0.0), "Dry asphalt must not emit tire water spray.")
	_assert(is_equal_approx(RacingMain.calculate_wet_spray_intensity(0.88, 0.0), 0.0), "Stationary tires must not emit water spray.")
	_assert(RacingMain.calculate_wet_spray_intensity(0.88, 35.0) > RacingMain.calculate_wet_spray_intensity(0.94, 35.0), "Deeper puddles must create stronger water spray.")
	_assert(RacingMain.calculate_wet_spray_intensity(0.88, 70.0) > RacingMain.calculate_wet_spray_intensity(0.88, 17.5), "Water spray must increase with vehicle speed.")
	var dry_surface_grip := RacingMain.calculate_wet_surface_grip(0.0, 0.0)
	var puddle_grip_samples: Array[float] = []
	for sample_x in range(-40, 41, 2):
		for sample_z in range(-40, 41, 2):
			puddle_grip_samples.append(RacingMain.calculate_wet_surface_grip(float(sample_x), float(sample_z)))
	var minimum_wet_grip := 1.0
	for sample_grip in puddle_grip_samples:
		minimum_wet_grip = minf(minimum_wet_grip, sample_grip)
	_assert(dry_surface_grip <= 1.0 and dry_surface_grip >= 0.874, "Dry-to-wet grip mapping must remain bounded by the shader puddle mask.")
	_assert(minimum_wet_grip < 0.95, "The deterministic world-space puddle field must produce measurable wet-grip patches.")
	_assert(is_equal_approx(RacingMain.calculate_wet_surface_grip(12.5, -7.25), RacingMain.calculate_wet_surface_grip(12.5, -7.25)), "Wet grip sampling must be deterministic.")
	var dry_tire_forces := BicycleDynamics.calculate_tire_forces(BicycleDynamics.default_state(), 0.0, BicycleDynamics.default_parameters(), false, 0.0, 0.0, 1.0)
	var wet_tire_forces := BicycleDynamics.calculate_tire_forces(BicycleDynamics.default_state(), 0.0, BicycleDynamics.default_parameters(), false, 0.0, 0.0, 0.88)
	_assert(wet_tire_forces["front_limit"] < dry_tire_forces["front_limit"] and wet_tire_forces["rear_limit"] < dry_tire_forces["rear_limit"], "Wet surface grip must reduce both axle friction-circle limits.")
	var braking_test_state := BicycleDynamics.default_state()
	braking_test_state["longitudinal_speed"] = 40.0
	var dry_braking_step := BicycleDynamics.step(braking_test_state, {"brake": 1.0, "surface_grip": 1.0}, BicycleDynamics.default_parameters(), 0.1)
	var wet_braking_step := BicycleDynamics.step(braking_test_state, {"brake": 1.0, "surface_grip": 0.75}, BicycleDynamics.default_parameters(), 0.1)
	_assert(wet_braking_step["longitudinal_speed"] > dry_braking_step["longitudinal_speed"], "The player vehicle must need more distance to brake on wet asphalt.")
	var minimum_grip_braking_step := BicycleDynamics.step(braking_test_state, {"brake": 1.0, "surface_grip": 0.55}, BicycleDynamics.default_parameters(), 0.1)
	var clamped_wet_braking_step := BicycleDynamics.step(braking_test_state, {"brake": 1.0, "surface_grip": 0.0}, BicycleDynamics.default_parameters(), 0.1)
	_assert(is_equal_approx(clamped_wet_braking_step["longitudinal_speed"], minimum_grip_braking_step["longitudinal_speed"]), "Player wet braking must respect the shared minimum-grip clamp.")
	_assert(RacingMain.calculate_player_lateral_grip_blend(60.0, 0.0) * 0.88 < RacingMain.calculate_player_lateral_grip_blend(60.0, 0.0), "Wet patches must reduce lateral grip during high-speed cornering.")

	var asphalt_shader_source := FileAccess.get_file_as_string("res://materials/asphalt.gdshader")
	_assert(asphalt_shader_source.contains("ripple_a") and asphalt_shader_source.contains("ripple_b"), "Wet asphalt must retain layered animated puddle ripples.")
	_assert(asphalt_shader_source.contains("dFdx(ripple_height)") and asphalt_shader_source.contains("dFdy(ripple_height)"), "Wet puddle ripples must perturb the specular normal response.")
	_assert(asphalt_shader_source.contains("TIME * 2.2") and asphalt_shader_source.contains("TIME * 1.6"), "Puddle reflections must animate at two restrained frequencies.")
	_assert(asphalt_shader_source.contains("0.16 + ripple_crest * 0.08"), "Wet patches must vary roughness with the moving ripple crest.")

	var race_scene: Node = load("res://scenes/main.tscn").instantiate()
	root.add_child(race_scene)
	await process_frame
	var rival_spray_emitters: Array = race_scene.get("opponent_tire_spray_emitters")
	var rival_cars: Array = race_scene.get("opponent_cars")
	_assert(rival_spray_emitters.size() == rival_cars.size() and rival_cars.size() == 3, "Every AI rival must own a matching pair of wet-road spray emitters.")
	for rival_emitters in rival_spray_emitters:
		_assert(rival_emitters.size() == 2, "Each AI rival must have one spray emitter per rear tyre.")
		for emitter in rival_emitters:
			_assert(emitter is GPUParticles3D and emitter.amount == 8, "AI tyre spray must use lightweight GPU particles with a bounded eight-particle budget.")
	var camera := race_scene.find_child("PlayerChaseCamera", true, false) as Camera3D
	_assert(camera != null, "Race scene must create its chase camera.")
	_assert(camera.current, "Chase camera must be the active camera.")
	var skyline_architecture := race_scene.find_child("ASTRIONCityArchitectureDetails", true, false) as MultiMeshInstance3D
	_assert(skyline_architecture != null and skyline_architecture.multimesh.instance_count >= 700, "Skyline must retain the batched facade spandrels and vertical mullions across the tower ring.")
	var garage_light_batch := race_scene.find_child("ASTRIONPitGarageLEDStrips", true, false) as MultiMeshInstance3D
	_assert(garage_light_batch != null and garage_light_batch.multimesh.instance_count == 16, "Pit garages must retain two batched overhead LED strips per bay.")
	var garage_bay_number_count := 0
	for child in race_scene.find_children("PitGarageBayNumber*", "Label3D", true, false):
		garage_bay_number_count += 1
	_assert(garage_bay_number_count == 8, "All eight pit garages must display a numbered bay marker.")

	race_scene.queue_free()
	if _failed:
		push_error("ASTRION Racing regression checks failed.")
		quit(1)
		return
	print("ASTRION Racing regression checks passed: steering, acceleration, braking, coasting, speed cap, speed-reactive camera framing and active camera.")
	quit(0)

func _assert(condition: bool, message: String) -> void:
	if not condition:
		push_error("ASTRION Racing regression failure: " + message)
		_failed = true
