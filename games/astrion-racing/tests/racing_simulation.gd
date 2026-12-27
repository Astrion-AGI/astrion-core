extends SceneTree

## Deterministic, headless whole-race simulation.
## This exercises the real scene script without requiring a phone or downloading an APK.

const STEP := 1.0 / 60.0
const SIMULATION_STEP := 0.1
const SIMULATION_SECONDS := 3.0
const RacingMain = preload("res://scripts/main.gd")

var _failed := false
var _last_checkpoint_msec: int = 0

func _initialize() -> void:
	call_deferred("_run_simulation")

func _run_simulation() -> void:
	_last_checkpoint_msec = Time.get_ticks_msec()
	_simulation_started_msec = _last_checkpoint_msec
	_assert(RacingMain.resolve_auto_quality_for_platform(true) == 2, "Android Auto quality must start on Balanced rather than the reduced Performance preset.")
	_assert(RacingMain.resolve_auto_quality_for_platform(false) == 2, "Desktop Auto quality must retain the Balanced baseline.")
	_assert(is_equal_approx(RacingMain.calculate_camera_lookahead(0.0, false), 9.0), "The chase camera must retain a stable baseline road preview at rest.")
	_assert(RacingMain.calculate_camera_lookahead(75.0, false) > RacingMain.calculate_camera_lookahead(20.0, false), "The chase camera must reveal more road as vehicle speed rises.")
	_assert(RacingMain.calculate_camera_lookahead(75.0, true) > RacingMain.calculate_camera_lookahead(75.0, false), "Nitro must extend the chase camera horizon for high-speed visibility.")
	_assert(RacingMain.calculate_chassis_pitch(8.0) > 0.0, "Acceleration must produce a subtle rearward weight-transfer pitch cue.")
	_assert(RacingMain.calculate_chassis_pitch(-20.0) < 0.0, "Braking must produce a forward weight-transfer pitch cue.")
	_assert(RacingMain.calculate_chassis_roll(0.7, 0.0) < 0.0, "Left steering must produce an outward body-roll cue.")
	_assert(absf(RacingMain.calculate_chassis_roll(1.0, 20.0)) <= 0.075, "Chassis roll must remain inside its visual stability envelope.")
	_assert(RacingMain.calculate_ai_chassis_roll(2.0) > 0.0, "AI rivals must lean into positive lane transitions.")
	_assert(RacingMain.calculate_ai_chassis_roll(-2.0) < 0.0, "AI rivals must lean into negative lane transitions.")
	_assert(absf(RacingMain.calculate_ai_chassis_roll(100.0)) <= 0.055, "AI chassis roll must remain inside a restrained high-speed visual envelope.")
	_assert(is_equal_approx(RacingMain.calculate_ai_chassis_roll(2.0), RacingMain.calculate_ai_chassis_roll(2.0)), "AI chassis roll must remain deterministic for identical lane motion.")
	_assert(RacingMain.calculate_ai_front_wheel_steer(2.0) < 0.0, "AI front wheels must steer into positive lane transitions.")
	_assert(RacingMain.calculate_ai_front_wheel_steer(-2.0) > 0.0, "AI front wheels must steer into negative lane transitions.")
	_assert(absf(RacingMain.calculate_ai_front_wheel_steer(100.0)) <= 0.12, "AI front-wheel steering must remain inside its visual envelope.")
	_assert(not RacingMain.should_emit_drift_smoke(false, 60.0), "Tire smoke must remain off outside drift mode.")
	_assert(not RacingMain.should_emit_drift_smoke(true, 8.0), "Tire smoke must remain off at low speed.")
	_assert(RacingMain.should_emit_drift_smoke(true, 24.0), "Tire smoke must activate for a sustained high-speed drift.")
	_checkpoint("static controller assertions passed; constructing the full race scene.")
	var race: Variant = load("res://scenes/main.tscn").instantiate()
	root.add_child(race)
	race.set_process(false)
	_checkpoint("full race scene instantiated; beginning node and visual assertions.")

	_assert(race.car != null, "Player vehicle must be constructed.")
	_assert(race.camera != null and race.camera.current, "A live chase camera must be active.")
	_assert(race.opponent_cars.size() == 3, "The baseline race must contain three opponents.")
	_assert(race.opponent_driver_performance.size() == race.opponent_cars.size() and race.opponent_speed_profiles.size() == race.opponent_cars.size(), "AI driver capabilities and cyclic speed profiles must be prepared once and cached for the race.")
	_assert(race.opponent_brake_light_materials.size() == 3, "Every AI rival must expose an independently controlled brake-light material.")
	var ai_brake_material_ids: Array[int] = []
	for brake_material in race.opponent_brake_light_materials:
		ai_brake_material_ids.append(brake_material.get_instance_id())
	ai_brake_material_ids.sort()
	_assert(ai_brake_material_ids.size() == 3 and ai_brake_material_ids[0] != ai_brake_material_ids[1] and ai_brake_material_ids[1] != ai_brake_material_ids[2], "Each rival must own a unique brake-light material so one car cannot change another car's lamps.")
	var forward_at_zero: Vector3 = race._oval_tangent(0.0)
	var left_at_zero: Vector3 = race._oval_side(0.0)
	_assert(left_at_zero.dot(Vector3.UP.cross(forward_at_zero)) > 0.99, "The track side vector must point to the driver's left.")
	_assert(race.difficulty_button != null and race.difficulty_button.text == "AI: NORMAL", "The default AI difficulty must be clearly shown.")
	_assert(race.difficulty_button.has_theme_stylebox_override("normal"), "The AI control must use the premium glass HUD button treatment.")
	_assert(race.find_child("RaceTelemetryPanel", true, false) != null, "The race telemetry must be grouped in a named HUD panel.")
	_assert(race.find_child("NitroGauge", true, false) is ProgressBar, "Nitro charge must have a live visual gauge.")
	_assert(race.find_child("DamageGauge", true, false) is ProgressBar, "Vehicle damage must have a live visual gauge.")
	var minimap = race.find_child("RaceMinimap", true, false)
	_assert(minimap is Control, "The live circuit minimap must be present in the HUD.")
	_assert(minimap.get_script() == preload("res://scripts/ui/race_minimap.gd"), "The minimap must use the tested lightweight circuit renderer.")
	minimap.call("set_race_state", 1.25, [0.5, 2.0, 4.5])
	_assert(minimap.player_progress == 1.25 and minimap.rival_progress.size() == 3, "The minimap must receive player and rival race progress.")
	_assert(minimap._cached_outer.size() == 97 and minimap._cached_inner.size() == 97, "The minimap must precompute its static circuit geometry.")
	var cached_track_size: Vector2 = minimap._cached_size
	minimap.call("set_race_state", 2.0, [1.0, 3.0, 5.0])
	_assert(minimap._cached_size == cached_track_size and minimap._cached_outer.size() == 97, "Race-state updates must reuse cached circuit geometry instead of rebuilding it every frame.")
	_assert(race.difficulty_button.get_theme_color("font_color") == Color(0.88, 0.95, 1.0), "HUD controls must retain high-contrast cool-white typography.")
	_assert(race.opponent_speeds == [48.0, 52.0, 56.0] and is_equal_approx(race.ai_tactical_aggression, 0.75), "Normal AI must preserve standard speeds and balanced tactical aggression.")
	var ai_lane_sample := RacingMain.calculate_ai_lane_offset(-3.4, 1.25, 0.0)
	_assert(is_equal_approx(ai_lane_sample, RacingMain.calculate_ai_lane_offset(-3.4, 1.25, 0.0)), "AI racing-line decisions must be deterministic for the same race state.")
	_assert(absf(ai_lane_sample + 3.4) <= 0.42, "AI racing-line variation must stay inside its safe lane envelope.")
	_assert(not is_equal_approx(ai_lane_sample, -3.4), "AI opponents must make subtle racing-line adjustments instead of remaining on fixed rails.")
	var tight_apex_offset := RacingMain.calculate_ai_apex_offset(0.0)
	var broad_apex_offset := RacingMain.calculate_ai_apex_offset(PI * 0.5)
	_assert(tight_apex_offset < broad_apex_offset and tight_apex_offset < 0.0, "AI racing lines must favor the inside apex more strongly through tighter bends.")
	_assert(absf(broad_apex_offset) < 0.001, "AI apex bias must fade on the oval's broadest arcs.")
	_assert(is_equal_approx(tight_apex_offset, RacingMain.calculate_ai_apex_offset(TAU)), "AI apex planning must remain deterministic across lap wraparound.")
	_assert(is_equal_approx(RacingMain.resolve_steering_input(1.0, 0.0, false, false), 1.0), "Keyboard left input must resolve to positive, driver-left steering.")
	_assert(is_equal_approx(RacingMain.resolve_steering_input(0.0, 1.0, false, false), -1.0), "Keyboard right input must resolve to negative, driver-right steering.")
	_assert(is_equal_approx(RacingMain.resolve_steering_input(0.0, 0.0, true, false), 1.0), "Touch left input must resolve to positive, driver-left steering.")
	_assert(is_equal_approx(RacingMain.resolve_steering_input(0.0, 0.0, false, true), -1.0), "Touch right input must resolve to negative, driver-right steering.")
	_assert(is_equal_approx(RacingMain.resolve_steering_input(0.0, 0.0, true, true), 0.0), "Simultaneous left and right touch input must cancel without steering bias.")
	_assert(is_equal_approx(RacingMain.calculate_player_lateral_target_velocity(1.0, 0.0, false), 0.0), "A stationary car must not generate artificial lateral velocity from steering input.")
	_assert(RacingMain.calculate_player_lateral_target_velocity(1.0, 40.0, false) > RacingMain.calculate_player_lateral_target_velocity(1.0, 20.0, false), "Normal lateral response must scale with vehicle speed.")
	_assert(is_equal_approx(RacingMain.calculate_player_lateral_target_velocity(1.0, 75.0, false), 4.68), "Normal top-speed lateral response must preserve the validated handling envelope.")
	_assert(RacingMain.calculate_player_lateral_target_velocity(1.0, 75.0, true) > RacingMain.calculate_player_lateral_target_velocity(1.0, 75.0, false), "Drift mode must permit a larger controlled lateral slide.")
	_assert(is_equal_approx(RacingMain.calculate_player_lateral_target_velocity(2.0, 75.0, false), 4.68), "Lateral response must clamp steering input to its normalized range.")
	_assert(is_equal_approx(RacingMain.calculate_player_lateral_grip(0.0, false), 1.0), "Normal tire grip must be strongest at low speed.")
	_assert(RacingMain.calculate_player_lateral_grip(75.0, false) < RacingMain.calculate_player_lateral_grip(20.0, false), "Normal tire grip must ease down progressively at high speed.")
	_assert(RacingMain.calculate_player_lateral_grip(75.0, true) < RacingMain.calculate_player_lateral_grip(75.0, false), "Drift must reduce tire grip below normal high-speed cornering.")
	_assert(is_equal_approx(RacingMain.calculate_player_lateral_grip(75.0, true), 0.42), "Drift grip must remain inside its controlled high-speed target.")
	_assert(is_equal_approx(RacingMain.calculate_player_lateral_grip(75.0, false, 0.0), 0.86), "Unbraked high-speed cornering must retain its baseline grip.")
	_assert(RacingMain.calculate_player_lateral_grip(75.0, false, 0.5) < RacingMain.calculate_player_lateral_grip(75.0, false, 0.0), "Harder braking must consume some lateral tire grip.")
	_assert(RacingMain.calculate_player_lateral_grip(75.0, false, 1.0) < RacingMain.calculate_player_lateral_grip(75.0, false, 0.5), "Maximum braking must reduce lateral grip more than partial braking.")
	_assert(is_equal_approx(RacingMain.calculate_player_lateral_grip(75.0, false, 2.0), RacingMain.calculate_player_lateral_grip(75.0, false, 1.0)), "Brake demand must clamp to its normalized range.")
	_assert(is_equal_approx(RacingMain.calculate_countersteer_recovery_multiplier(-1.0, 3.0, true), 1.3), "Countersteering must increase drift recovery response.")
	_assert(is_equal_approx(RacingMain.calculate_countersteer_recovery_multiplier(1.0, 3.0, true), 1.0), "Steering into the slide must not trigger countersteer recovery assist.")
	_assert(is_equal_approx(RacingMain.calculate_countersteer_recovery_multiplier(-1.0, 3.0, false), 1.0), "Countersteer assist must remain drift-specific.")
	_assert(is_equal_approx(RacingMain.calculate_countersteer_recovery_multiplier(-1.0, 0.2, true), 1.0), "Countersteer assist must ignore negligible lateral motion.")
	var no_nearby_cars: Array[float] = []
	var blocked_middle_lane: Array[float] = [0.0]
	_assert(RacingMain.calculate_ai_lane_conflict_penalty(0.0, 0.0, 0.0) > RacingMain.calculate_ai_lane_conflict_penalty(0.0, 0.0, 10.0), "AI lane conflicts must become less important as longitudinal separation grows.")
	_assert(RacingMain.calculate_ai_lane_conflict_penalty(0.0, 0.0, 5.0, 12.0) > RacingMain.calculate_ai_lane_conflict_penalty(0.0, 0.0, 5.0, -12.0), "AI lane planning must prioritize converging traffic over cars pulling away.")
	_assert(RacingMain.calculate_ai_lane_conflict_penalty(0.0, 0.0, -5.0, -12.0) > RacingMain.calculate_ai_lane_conflict_penalty(0.0, 0.0, -5.0, 12.0), "AI lane planning must detect a faster rival approaching from behind, but ignore one falling back.")
	_assert(RacingMain.calculate_ai_lane_conflict_penalty(0.0, 0.0, -5.0, 12.0) == 0.0, "A faster AI car pulling away behind must not trigger an unnecessary lane change.")
	_assert(RacingMain.calculate_ai_lane_conflict_penalty(0.0, 0.0, 5.0, -12.0) == 0.0, "A slower car ahead that is pulling away must not trigger an unnecessary lane change.")
	_assert(RacingMain.calculate_ai_lane_conflict_penalty(0.0, 0.0, 3.0, 12.0) > RacingMain.calculate_ai_lane_conflict_penalty(0.0, 0.0, 9.0, 12.0), "AI lane planning must prioritize the shorter time-to-contact when closing speeds match.")
	_assert(RacingMain.calculate_ai_lane_conflict_penalty(0.0, 0.0, 14.0) == 0.0, "Distant traffic must not reserve a lane outside the safety horizon.")
	_assert(RacingMain.calculate_ai_lane_conflict_penalty(0.0, 3.0, 0.0) == 0.0, "Traffic in a safely separated lane must not block a candidate.")
	_assert(not RacingMain.should_switch_ai_lane(10.0, 8.0), "AI must ignore small lane-score improvements to avoid weaving.")
	_assert(RacingMain.should_switch_ai_lane(20.0, 8.0), "AI must still change lanes when the safety improvement is decisive.")
	var lane_hysteresis_hold := RacingMain.choose_ai_tactical_lane(0.0, 1.0, 0.8, 20.0, 0.0, no_nearby_cars)
	_assert(is_equal_approx(lane_hysteresis_hold, 1.0), "AI must retain a safe current lane instead of snapping to a nearby grid lane for a marginal score difference.")
	var tactical_lane := RacingMain.choose_ai_tactical_lane(0.0, 0.0, 0.8, 0.0, 0.0, no_nearby_cars)
	_assert(is_equal_approx(tactical_lane, RacingMain.choose_ai_tactical_lane(0.0, 0.0, 0.8, 0.0, 0.0, no_nearby_cars)), "Tactical lane selection must be deterministic for an identical race state.")
	var safe_lane := RacingMain.choose_ai_tactical_lane(0.0, 0.0, 0.8, 0.0, 0.0, blocked_middle_lane)
	_assert(absf(safe_lane) >= 2.7, "AI must choose an unoccupied lane instead of following a nearby opponent into the same space.")
	var congested_lanes: Array[float] = [-2.7, 0.0, 2.7]
	var outer_escape_lane := RacingMain.choose_ai_tactical_lane(0.0, 0.0, 0.8, 0.0, 0.0, congested_lanes)
	_assert(absf(outer_escape_lane) >= 5.4, "AI must evaluate several nearby rivals together and use a clear outer lane when the middle three lanes are occupied.")
	var player_draft_lane := RacingMain.choose_ai_tactical_lane(-3.4, -3.4, 1.2, 15.0, -3.4, no_nearby_cars)
	_assert(absf(player_draft_lane + 3.4) < 1.0, "AI should hold the slipstream lane while safely drafting behind the player.")
	var player_avoidance_lane := RacingMain.choose_ai_tactical_lane(-3.4, -3.4, 1.2, 8.0, -3.4, no_nearby_cars, [], [], 12.0)
	_assert(absf(player_avoidance_lane + 3.4) >= 2.0, "AI must move off-line when closing on the player in the same lane.")
	var player_pulling_away_lane := RacingMain.choose_ai_tactical_lane(-3.4, -3.4, 1.2, 8.0, -3.4, no_nearby_cars, [], [], -12.0)
	_assert(absf(player_pulling_away_lane + 3.4) < 1.0, "AI should not abandon a safe slipstream when the player is pulling away.")
	_assert(absf(safe_lane) <= 5.4 and absf(player_avoidance_lane) <= 5.4, "Tactical lane selection must remain inside the circuit's safe racing envelope.")
	_assert(RacingMain.calculate_ai_draft_bonus(10.0, 0.8) > 0.0 and RacingMain.calculate_ai_draft_bonus(22.0, 0.8) == 0.0, "AI must gain a bounded drafting benefit only in the correct distance window.")
	_assert(RacingMain.calculate_ai_overtake_bonus(5.0, 3.0) > 0.0 and RacingMain.calculate_ai_overtake_bonus(5.0, 0.5) == 0.0, "AI must receive an overtake boost only when a safe adjacent lane is available.")
	_assert(RacingMain.calculate_ai_traffic_brake(5.0, 0.8, 12.0) > 0.0, "AI must brake when closing rapidly on a car directly ahead in the same lane.")
	_assert(RacingMain.calculate_ai_traffic_brake(5.0, 3.0, 12.0) == 0.0, "AI must not brake for traffic in a safely separated adjacent lane.")
	_assert(RacingMain.calculate_ai_traffic_brake(5.0, 0.8, -4.0) == 0.0, "AI must not brake when the lead car is pulling away.")
	_assert(RacingMain.calculate_ai_traffic_brake(20.0, 0.8, 24.0) > 0.0, "AI traffic braking must begin early enough for high-speed closing traffic.")
	_assert(RacingMain.calculate_ai_traffic_brake(50.0, 0.8, 24.0) == 0.0, "AI traffic braking must remain inactive beyond its capped high-speed detection horizon.")
	_assert(RacingMain.calculate_ai_traffic_braking_distance(24.0, 9.0) > RacingMain.calculate_ai_traffic_braking_distance(12.0, 9.0), "AI stopping distance must grow with closing speed.")
	_assert(is_equal_approx(RacingMain.calculate_ai_traffic_braking_distance(12.0, 9.0), 10.5), "AI stopping distance must include the safety buffer after physical braking distance.")
	_assert(RacingMain.calculate_ai_traffic_brake(11.0, 0.8, 16.0) > RacingMain.calculate_ai_traffic_brake(11.0, 0.8, 8.0), "AI traffic braking must increase with the square of closing speed.")
	_assert(RacingMain.calculate_ai_traffic_brake(4.0, 0.8, 8.0) > RacingMain.calculate_ai_traffic_brake(10.0, 0.8, 8.0), "AI traffic braking must increase as the available stopping distance shrinks.")
	_assert(RacingMain.calculate_ai_traffic_brake(5.0, 0.8, 12.0, 0.0) == 0.0, "AI traffic braking must fail safe when the braking capability is disabled.")
	_assert(RacingMain.calculate_ai_traffic_brake(11.0, 0.8, 4.0, 9.0, 5.0) > RacingMain.calculate_ai_traffic_brake(11.0, 0.8, 4.0, 9.0, 1.0), "AI traffic braking must respect a larger safety buffer.")
	var tight_corner_speed := RacingMain.calculate_ai_corner_speed_limit(0.0)
	var broad_corner_speed := RacingMain.calculate_ai_corner_speed_limit(PI * 0.5)
	_assert(tight_corner_speed > 0.0 and tight_corner_speed < broad_corner_speed, "AI corner speed must respond to the oval's tighter and broader curvature zones.")
	_assert(is_equal_approx(tight_corner_speed, RacingMain.calculate_ai_corner_speed_limit(TAU)), "AI corner-speed planning must repeat deterministically after one lap.")
	_assert(RacingMain.calculate_ai_corner_speed_limit(0.0, 0.0) == 0.0, "A disabled lateral-acceleration envelope must produce a safe zero target.")
	_assert(is_equal_approx(RacingMain.calculate_ai_corner_brake(42.0, 42.0), 0.0), "AI corner brake feedback must stay off when speed is within the corner limit.")
	_assert(is_equal_approx(RacingMain.calculate_ai_corner_brake(50.0, 42.0), 8.0), "AI corner brake feedback must scale with speed above the corner limit.")
	_assert(is_equal_approx(RacingMain.calculate_ai_speed_response(50.0, 40.0, 8.0, 9.2), 9.2), "AI deceleration must use the individual driver's braking capability.")
	_assert(is_equal_approx(RacingMain.calculate_ai_speed_response(40.0, 50.0, 8.0, 9.2), 2.56), "AI acceleration must use the individual driver's power capability.")
	_assert(is_equal_approx(RacingMain.calculate_ai_speed_response(40.0, 50.0, -2.0, 0.0), 0.0), "AI speed response must safely clamp invalid negative performance values.")
	_assert(is_equal_approx(RacingMain.calculate_ai_target_speed(56.0, 3.0, 1.8, 0.75, 0.0, 64.0, 70.0), 59.6), "AI drafting and clean overtaking must increase pace without exceeding driver limits.")
	_assert(is_equal_approx(RacingMain.calculate_ai_target_speed(56.0, 3.0, 1.8, 0.75, 0.0, 58.0, 70.0), 58.0), "AI tactical boosts must never exceed an individual driver's configured top speed.")
	_assert(is_equal_approx(RacingMain.calculate_ai_target_speed(56.0, 3.0, 1.8, 0.75, 0.0, 64.0, 42.0), 42.0), "AI tactical boosts must never override the upcoming corner speed limit.")
	_assert(is_equal_approx(RacingMain.calculate_ai_target_speed(56.0, 3.0, 1.8, 0.75, 20.0, 64.0, 70.0), 39.6), "AI traffic braking must take priority over drafting and overtake boosts.")
	_assert(is_equal_approx(RacingMain.calculate_ai_target_speed(56.0, 3.0, 1.8, 0.75, 0.0, 0.0, 70.0), 0.0), "AI target-speed planning must safely respect disabled powertrain limits.")
	_assert(RacingMain.should_activate_ai_nitro(20.0, 3.0, 60.0, 0.0, 48.0, 100.0), "AI rivals must use nitro to chase a reachable player on a clear straight.")
	_assert(not RacingMain.should_activate_ai_nitro(7.0, 3.0, 60.0, 0.0, 48.0, 100.0), "AI nitro must not be wasted when the target is too close for a useful burst.")
	_assert(not RacingMain.should_activate_ai_nitro(20.0, 1.0, 60.0, 0.0, 48.0, 100.0), "AI nitro must wait until an adjacent passing lane is available.")
	_assert(not RacingMain.should_activate_ai_nitro(20.0, 3.0, 56.0, 0.0, 48.0, 100.0), "AI nitro must be withheld before a tighter corner.")
	_assert(not RacingMain.should_activate_ai_nitro(20.0, 3.0, 60.0, 3.0, 48.0, 100.0), "AI nitro must not override a traffic-braking demand.")
	_assert(not RacingMain.should_activate_ai_nitro(20.0, 3.0, 60.0, 0.0, 48.0, 0.0), "AI nitro must remain unavailable when its charge is depleted.")
	_assert(RacingMain.should_activate_ai_nitro(7.0, 2.0, 55.0, 2.0, 32.0, 4.0, true), "An active AI nitro burst must continue through small target-gap and charge changes.")
	_assert(not RacingMain.should_activate_ai_nitro(7.0, 2.0, 55.0, 2.0, 32.0, 4.0, false), "AI nitro must retain stricter launch gates before committing to a burst.")
	_assert(not RacingMain.should_activate_ai_nitro(7.0, 2.0, 52.0, 2.0, 32.0, 4.0, true), "An active AI nitro burst must release before a tighter corner.")
	_assert(not RacingMain.should_activate_ai_nitro(7.0, 2.0, 55.0, 3.5, 32.0, 4.0, true), "An active AI nitro burst must release when traffic braking becomes urgent.")
	_assert(not RacingMain.should_activate_ai_nitro(7.0, 2.0, 55.0, 2.0, 32.0, 0.5, true), "An active AI nitro burst must stop when its reserve is exhausted.")
	_assert(is_equal_approx(RacingMain.calculate_ai_nitro_charge(100.0, true, 2.0), 50.0), "AI nitro must drain at a predictable rate during a boost.")
	_assert(is_equal_approx(RacingMain.calculate_ai_nitro_charge(50.0, false, 2.0), 64.0), "AI nitro must recharge gradually while not boosting.")
	_assert(is_equal_approx(RacingMain.calculate_ai_nitro_charge(98.0, false, 2.0), 100.0), "AI nitro recharge must remain capped at full charge.")
	_assert(is_equal_approx(RacingMain.calculate_ai_nitro_corner_speed_limit(62.0, 62.0, true), 69.44), "AI nitro must raise the straight-line speed envelope above the normal profile cap.")
	_assert(is_equal_approx(RacingMain.calculate_ai_nitro_corner_speed_limit(48.0, 62.0, true), 48.0), "AI nitro must never erase a genuine corner-speed restriction.")
	_assert(is_equal_approx(RacingMain.calculate_ai_nitro_corner_speed_limit(62.0, 62.0, false), 62.0), "AI rivals must retain their normal profile speed cap when nitro is inactive.")
	_assert(RacingMain.calculate_ai_lane_change_rate(0.0, 0.5) > RacingMain.calculate_ai_lane_change_rate(75.0, 0.5), "AI lateral transitions must become calmer at high speed.")
	_assert(RacingMain.calculate_ai_lane_change_rate(40.0, 1.0) > RacingMain.calculate_ai_lane_change_rate(40.0, 0.0), "More aggressive AI drivers may change lanes faster than cautious rivals.")
	_assert(is_equal_approx(RacingMain.calculate_ai_lane_change_rate(1000.0, 2.0), 2.53), "AI lane-change response must clamp speed and aggression to safe bounds.")
	_assert(is_equal_approx(RacingMain.calculate_ai_corner_brake(80.0, 42.0), 14.0), "AI corner brake feedback must clamp to the lamp controller maximum.")
	var precision_driver := RacingMain.calculate_ai_driver_performance(0)
	var balanced_driver := RacingMain.calculate_ai_driver_performance(1)
	var aggressive_driver := RacingMain.calculate_ai_driver_performance(2)
	_assert(precision_driver != balanced_driver and balanced_driver != aggressive_driver, "AI rivals must have distinct deterministic vehicle-control profiles.")
	_assert(precision_driver["lateral_acceleration"] < balanced_driver["lateral_acceleration"] and balanced_driver["lateral_acceleration"] < aggressive_driver["lateral_acceleration"], "AI driver cornering confidence must scale from precision to aggressive.")
	_assert(RacingMain.calculate_ai_driver_aggression(0.75, 0) < RacingMain.calculate_ai_driver_aggression(0.75, 1) and RacingMain.calculate_ai_driver_aggression(0.75, 1) < RacingMain.calculate_ai_driver_aggression(0.75, 2), "AI tactical aggression must distinguish the three rival personalities.")
	_assert(RacingMain.calculate_ai_driver_apex_shift(0) < RacingMain.calculate_ai_driver_apex_shift(1) and RacingMain.calculate_ai_driver_apex_shift(1) < RacingMain.calculate_ai_driver_apex_shift(2), "AI rivals must use distinct deterministic apex preferences.")
	var driver_skill_early := RacingMain.calculate_ai_skill_factor(0.0, 0)
	var driver_skill_peak := RacingMain.calculate_ai_skill_factor(25.0, 0)
	var driver_skill_low := RacingMain.calculate_ai_skill_factor(75.0, 0)
	_assert(is_equal_approx(driver_skill_early, RacingMain.calculate_ai_skill_factor(0.0, 0)), "AI driver pace rhythms must be deterministic for identical race time and driver.")
	_assert(is_equal_approx(driver_skill_peak, 1.0) and is_equal_approx(driver_skill_low, 0.98), "AI driver pace rhythm must remain subtle and inside its defined skill envelope.")
	_assert(driver_skill_peak > driver_skill_early and driver_skill_early > driver_skill_low, "AI driver skill must vary gradually over the race instead of using static rival speeds.")
	_assert(not is_equal_approx(driver_skill_early, RacingMain.calculate_ai_skill_factor(0.0, 1)), "Different AI drivers must have distinct pace-rhythm phases.")
	var precision_profile := RacingMain.calculate_ai_cyclic_speed_profile(128, precision_driver["lateral_acceleration"], precision_driver["acceleration"], precision_driver["braking"], precision_driver["top_speed"])
	var aggressive_profile := RacingMain.calculate_ai_cyclic_speed_profile(128, aggressive_driver["lateral_acceleration"], aggressive_driver["acceleration"], aggressive_driver["braking"], aggressive_driver["top_speed"])
	_assert(precision_profile[0] < aggressive_profile[0], "The more confident rival must carry a higher deterministic speed through the same tight corner.")
	var speed_profile := RacingMain.calculate_ai_cyclic_speed_profile(128, 24.0, 8.0, 9.0, 62.0)
	var repeated_speed_profile := RacingMain.calculate_ai_cyclic_speed_profile(128, 24.0, 8.0, 9.0, 62.0)
	_assert(speed_profile.size() == 128, "AI speed planning must create a bounded 128-sample closed-lap profile.")
	_assert(speed_profile == repeated_speed_profile, "AI speed profiles must be deterministic for identical track and vehicle limits.")
	var curve_limits_valid := true
	var acceleration_envelope_valid := true
	var braking_envelope_valid := true
	for profile_index in range(speed_profile.size()):
		var profile_angle := TAU * float(profile_index) / float(speed_profile.size())
		var next_profile_index := (profile_index + 1) % speed_profile.size()
		var segment_distance := RacingMain.calculate_ai_profile_segment_distance(profile_angle, speed_profile.size())
		var current_speed_squared := speed_profile[profile_index] * speed_profile[profile_index]
		var next_speed_squared := speed_profile[next_profile_index] * speed_profile[next_profile_index]
		if speed_profile[profile_index] > RacingMain.calculate_ai_corner_speed_limit(profile_angle) + 0.001 or speed_profile[profile_index] > 62.001:
			curve_limits_valid = false
		if next_speed_squared > current_speed_squared + 2.0 * 8.0 * segment_distance + 0.02:
			acceleration_envelope_valid = false
		if current_speed_squared > next_speed_squared + 2.0 * 9.0 * segment_distance + 0.02:
			braking_envelope_valid = false
	_assert(curve_limits_valid, "AI speed profiles must respect every local curvature and top-speed cap.")
	_assert(acceleration_envelope_valid, "AI speed profiles must respect the forward acceleration envelope, including lap wraparound.")
	_assert(braking_envelope_valid, "AI speed profiles must respect the backward braking envelope, including lap wraparound.")
	_assert(is_equal_approx(RacingMain.sample_ai_speed_profile(speed_profile, 0.0), RacingMain.sample_ai_speed_profile(speed_profile, TAU)), "AI speed-profile sampling must wrap deterministically at the start/finish line.")
	var profile_sample_angle := TAU * 0.5 / float(speed_profile.size())
	var profile_midpoint := RacingMain.sample_ai_speed_profile(speed_profile, profile_sample_angle)
	_assert(is_equal_approx(profile_midpoint, (speed_profile[0] + speed_profile[1]) * 0.5), "AI speed-profile sampling must interpolate smoothly between adjacent curvature samples.")
	var profile_wrap_midpoint := RacingMain.sample_ai_speed_profile(speed_profile, TAU - profile_sample_angle)
	_assert(is_equal_approx(profile_wrap_midpoint, (speed_profile[speed_profile.size() - 1] + speed_profile[0]) * 0.5), "AI speed-profile interpolation must remain continuous across the start/finish wrap.")
	_assert(RacingMain.sample_ai_speed_profile([], 0.0) == 0.0, "AI speed-profile sampling must fail safely when no profile is available.")
	_assert(is_equal_approx(RacingMain.calculate_ai_brake_light_intensity(0.0), 1.8), "AI tail lamps must retain their normal night-running intensity.")
	_assert(is_equal_approx(RacingMain.calculate_ai_brake_light_intensity(-5.0), 1.8), "Negative braking inputs must not dim AI tail lamps below their normal intensity.")
	_assert(is_equal_approx(RacingMain.calculate_ai_brake_light_intensity(28.0), 5.6), "AI brake-light intensity must saturate at its defined maximum instead of growing without bound.")
	_assert(RacingMain.calculate_ai_brake_light_intensity(14.0) > RacingMain.calculate_ai_brake_light_intensity(3.5), "AI brake lamps must brighten proportionally to the traffic braking response.")
	race._set_difficulty(0)
	_assert(race.opponent_speeds == [40.0, 44.0, 48.0] and race.difficulty_button.text == "AI: EASY" and is_equal_approx(race.ai_tactical_aggression, 0.45), "Easy difficulty must lower opponent speeds and tactical aggression.")
	race._set_difficulty(2)
	_assert(race.opponent_speeds == [54.0, 58.0, 62.0] and race.difficulty_button.text == "AI: HARD" and is_equal_approx(race.ai_tactical_aggression, 1.0), "Hard difficulty must raise opponent speeds and tactical aggression.")
	race._set_difficulty(1)
	_assert(race.player_wheel_spin_pivots.size() == 4, "The detailed hero car must expose four complete wheel assemblies for rolling animation.")
	_assert(race.player_front_wheel_pivots.size() == 2, "The imported hero car must steer both front wheel assemblies.")
	_assert(race.player_brake_lights.size() == 2 and race.player_brake_light_material != null, "The imported hero car must expose two reactive brake lamps.")
	_assert(race.tire_smoke_emitters.size() == 2, "The player vehicle must expose two bounded rear tire-smoke emitters.")
	_assert(race.car.find_children("*", "SpotLight3D", true, false).size() == 2, "The hero car must have twin forward-facing headlights.")
	var left_rim_light := race.car.find_child("ASTRIONHeroRimLightLeft", true, false) as OmniLight3D
	var right_rim_light := race.car.find_child("ASTRIONHeroRimLightRight", true, false) as OmniLight3D
	_assert(left_rim_light != null and right_rim_light != null, "The hero vehicle must have paired body-side rim lights.")
	_assert(left_rim_light.light_energy <= 1.2 and right_rim_light.light_energy <= 1.2 and left_rim_light.omni_range >= 5.0 and right_rim_light.omni_range >= 5.0 and not left_rim_light.shadow_enabled and not right_rim_light.shadow_enabled, "Hero rim lighting must stay broad, low-power and mobile-friendly.")
	var hero_vehicle := race.car.find_child("ASTRION_SPECTRAL_GT_RS", true, false) as Node3D
	var spectral_paint_surfaces := 0
	_checkpoint("hero vehicle hierarchy assertions passed; inspecting detailed paint surfaces.")
	for paint_node in hero_vehicle.find_children("*", "MeshInstance3D", true, false):
		var paint_mesh := paint_node as MeshInstance3D
		if paint_mesh.mesh == null:
			continue
		for surface_index in range(paint_mesh.mesh.get_surface_count()):
			var paint_material := paint_mesh.get_active_material(surface_index) as StandardMaterial3D
			if paint_material != null and paint_material.resource_name == "Spectral Blue — Clearcoat":
				spectral_paint_surfaces += 1
				_assert(paint_material.albedo_color.r >= 0.05 and paint_material.albedo_color.g >= 0.2 and paint_material.albedo_color.b >= 0.55 and paint_material.clearcoat_enabled, "Hero blue paint must retain a readable metallic clearcoat finish under night lighting.")
	_assert(spectral_paint_surfaces > 0, "The imported hero car must expose tuned blue paint surfaces.")
	var smoked_glass_surfaces := 0
	var dark_cockpit_leather_surfaces := 0
	for glass_node in hero_vehicle.find_children("*", "MeshInstance3D", true, false):
		var glass_mesh := glass_node as MeshInstance3D
		if glass_mesh.mesh == null:
			continue