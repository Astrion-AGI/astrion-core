extends Node3D

## Procedural night-city circuit with a detailed hero vehicle, chase camera and touch HUD.
## Original hero vehicle, cinematic night circuit, chase camera and touch HUD.

const ROAD_WIDTH := 18.0
const TRACK_RADIUS_X := 112.0
const TRACK_RADIUS_Z := 158.0
const TRACK_SEGMENTS := 128
const TRACK_ELEVATION_MAJOR := 2.8
const TRACK_ELEVATION_MINOR := 0.9
const TRACK_BANK_AMPLITUDE := 0.055
const ACCELERATION := 6.0 # m/s^2: progressive arcade acceleration
const MAX_SPEED := 75.0 # 270 km/h provisional cap
const RACE_LAPS := 3
const START_COUNTDOWN_SECONDS := 3.0
const BRAKE_POWER := 28.0 # m/s^2; braking stops instead of reversing
const COAST_DECELERATION := 6.0
const STEERING_RATE := 2.0
const TAU := PI * 2.0
const BicycleDynamics = preload("res://scripts/lab/bicycle_dynamics.gd")
const RaceMinimapScript = preload("res://scripts/ui/race_minimap.gd")
const RaceRecordStore = preload("res://scripts/race_record_store.gd")
const RacingAudio = preload("res://scripts/audio/procedural_racing_audio.gd")
const PHYSICS_STEP := 1.0 / 60.0
const CAMERA_BASE_FOV := 62.0
const CAMERA_SPEED_FOV_GAIN := 8.0
const CAMERA_NITRO_FOV := 76.0
const AI_SPEED_PROFILE_SAMPLES := 128
const AI_SPEED_PROFILE_MAX_LATERAL_ACCEL := 24.0
const AI_SPEED_PROFILE_MAX_ACCEL := 8.0
const AI_SPEED_PROFILE_MAX_BRAKE := 9.0
const AI_SPEED_PROFILE_TOP_SPEED := 62.0

var speed := 0.0
var steering := 0.0
var track_angle := 0.0
var lateral_offset := 0.0
var physics_parameters: Dictionary = BicycleDynamics.default_parameters()
var physics_state: Dictionary = BicycleDynamics.default_state()
var physics_accumulator := 0.0
var lateral_velocity := 0.0
var player_drift_blend := 0.0
var draft_multiplier := 1.0
var nitro_charge := 100.0
var damage := 0.0
var collision_cooldown := 0.0
var car: Node3D
var camera: Camera3D
var speed_label: Label
var gear_label: Label
var rpm_gauge: ProgressBar
var assist_label: Label
var lap_label: Label
var race_elapsed := 0.0
var race_started := false
var countdown_remaining := START_COUNTDOWN_SECONDS
var go_flash_remaining := 0.0
var countdown_label: Label
var start_light_meshes: Array[MeshInstance3D] = []
var start_light_red_material: StandardMaterial3D
var start_light_green_material: StandardMaterial3D
var start_lights_green := false
var lap_started_at := 0.0
var completed_laps := 0
var best_lap_time := -1.0
var sector_started_at := 0.0
var sector_times: Array[float] = [-1.0, -1.0, -1.0]
var best_sector_times: Array[float] = [-1.0, -1.0, -1.0]
var sector_label: Label
var world_environment: Environment
var sun: DirectionalLight3D
var pause_button: Button
var difficulty_button: Button
var difficulty_level := 1
var ai_tactical_aggression := 0.75
var paused := false
var touch_accelerate := false
var touch_brake := false
var touch_left := false
var touch_right := false
var touch_drift := false
var touch_nitro := false
var opponent_cars: Array[Node3D] = []
var opponent_angles: Array[float] = []
var opponent_speeds: Array[float] = [48.0, 52.0, 56.0]
const AI_SPEED_PRESETS: Array[Array] = [[40.0, 44.0, 48.0], [48.0, 52.0, 56.0], [54.0, 58.0, 62.0]]
var opponent_offsets: Array[float] = [-3.4, 0.0, 3.4]
var opponent_lane_offsets: Array[float] = []
var opponent_actual_speeds: Array[float] = []
var opponent_nitro_charges: Array[float] = []
var opponent_nitro_active: Array[bool] = []
var opponent_nitro_flames: Array[Array] = []
var opponent_tire_spray_emitters: Array[Array] = []
var opponent_speed_profiles: Array[Array] = []
var opponent_driver_performance: Array[Dictionary] = []
var race_position_label: Label
var nitro_label: Label
var damage_label: Label
var near_miss_label: Label
var near_miss_flash_remaining := 0.0
var previous_opponent_pass_gaps: Array[float] = []
var opponent_near_miss_lap_rewards: Array[int] = []
var nitro_flames: Array[MeshInstance3D] = []
var player_brake_lights: Array[MeshInstance3D] = []
var player_brake_light_material: StandardMaterial3D
var player_chassis_visual: Node3D
var tire_smoke_emitters: Array[GPUParticles3D] = []
var tire_spray_emitters: Array[GPUParticles3D] = []
var current_wet_grip := 1.0
var previous_speed := 0.0
var chassis_pitch := 0.0
var chassis_roll := 0.0
var player_wheel_meshes: Array[MeshInstance3D] = []
var player_wheel_spin_pivots: Array[Node3D] = []
var player_front_wheel_pivots: Array[Node3D] = []
var opponent_wheel_meshes: Array[Array] = []
var opponent_front_wheel_meshes: Array[Array] = []
var opponent_brake_light_materials: Array[StandardMaterial3D] = []
var race_finished := false
var finish_panel: PanelContainer
var finish_label: Label
var _box_material_cache: Dictionary = {}
var nitro_gauge: ProgressBar
var damage_gauge: ProgressBar
var race_minimap: Control
var racing_audio: Node


static func resolve_steering_input(left_action: float, right_action: float, left_touch: bool, right_touch: bool) -> float:
	# Positive steering means left. The oval's side vector points to the driver's left.
	var input_value := left_action - right_action
	input_value += (1.0 if left_touch else 0.0) - (1.0 if right_touch else 0.0)
	return clampf(input_value, -1.0, 1.0)

static func calculate_slipstream_multiplier(distance_ahead: float, lateral_gap: float, vehicle_speed: float) -> float:
	# A rival directly ahead reduces aerodynamic drag; the effect fades with distance and offset.
	if vehicle_speed < 20.0 or distance_ahead < 3.5 or distance_ahead > 25.0 or lateral_gap > 3.8:
		return 1.0
	var distance_factor := 1.0 - clampf((distance_ahead - 3.5) / 21.5, 0.0, 1.0)
	var lateral_factor := 1.0 - clampf(lateral_gap / 3.8, 0.0, 1.0)
	return 1.0 + 0.10 * distance_factor * lateral_factor


static func calculate_camera_fov(vehicle_speed: float, nitro_active: bool) -> float:
	if nitro_active:
		return CAMERA_NITRO_FOV
	return CAMERA_BASE_FOV + clampf(vehicle_speed / MAX_SPEED, 0.0, 1.0) * CAMERA_SPEED_FOV_GAIN

static func calculate_camera_lookahead(vehicle_speed: float, nitro_active: bool) -> float:
	# Extend the road preview as speed rises, with an extra horizon during nitro.
	return 9.0 + clampf(vehicle_speed / MAX_SPEED, 0.0, 1.0) * 8.0 + (4.0 if nitro_active else 0.0)

static func calculate_camera_vibration(vehicle_speed: float, lateral_speed_input: float, nitro_active: bool, elapsed: float) -> Vector2:
	# A tiny speed- and surface-load camera tremor adds velocity without obscuring mobile play.
	var speed_ratio := clampf(vehicle_speed / MAX_SPEED, 0.0, 1.0)
	var slip_ratio := clampf(absf(lateral_speed_input) / 18.0, 0.0, 1.0)
	var amplitude := speed_ratio * 0.026 + slip_ratio * 0.009 + (0.008 if nitro_active else 0.0)
	var x_offset := sin(elapsed * 17.0) * amplitude
	var y_offset := sin(elapsed * 23.0 + 0.7) * amplitude * 0.62
	return Vector2(x_offset, y_offset)


static func calculate_camera_roll(steer_input: float, lateral_velocity_input: float, nitro_active: bool) -> float:
	# Subtle banking sells cornering forces without obscuring the road on mobile.
	var steering_bank := -clampf(steer_input, -1.0, 1.0) * 0.032
	var slip_bank := -clampf(lateral_velocity_input / 22.0, -1.0, 1.0) * 0.026
	return clampf(steering_bank + slip_bank + (-0.008 if nitro_active else 0.0), -0.065, 0.065)

static func calculate_camera_lateral_offset(steer_input: float, lateral_velocity_input: float) -> float:
	# A small counter-shift keeps the car composed in frame during a fast turn.
	return clampf(clampf(steer_input, -1.0, 1.0) * 0.28 + lateral_velocity_input * 0.018, -0.48, 0.48)

static func calculate_camera_follow_height(vehicle_speed: float) -> float:
	return 5.0 + clampf(vehicle_speed / MAX_SPEED, 0.0, 1.0) * 0.42

static func calculate_camera_follow_distance(vehicle_speed: float, nitro_active: bool) -> float:
	return 8.0 + clampf(vehicle_speed / MAX_SPEED, 0.0, 1.0) * 1.15 + (0.45 if nitro_active else 0.0)

static func calculate_player_nitro_charge(current_charge: float, nitro_active: bool, drift_active: bool, vehicle_speed: float, steering_input: float, lateral_velocity_input: float, delta: float) -> float:
	var charge := clampf(current_charge, 0.0, 100.0)
	var elapsed := maxf(delta, 0.0)
	if nitro_active:
		return maxf(charge - 28.0 * elapsed, 0.0)
	var recharge_rate := 10.0
	var meaningful_drift := absf(steering_input) >= 0.18 or absf(lateral_velocity_input) >= 0.75
	# Reward a controlled, meaningful-speed slide, not merely holding the drift button.
	if drift_active and vehicle_speed >= 12.0 and meaningful_drift:
		recharge_rate += lerpf(4.0, 10.0, clampf((vehicle_speed - 12.0) / 38.0, 0.0, 1.0))
	return minf(charge + recharge_rate * elapsed, 100.0)

static func calculate_speed(current_speed: float, throttle: float, brake_input: float, delta: float) -> float:
	# Brake takes priority if both pedals are held.
	if brake_input > 0.0:
		return move_toward(current_speed, 0.0, BRAKE_POWER * brake_input * delta)
	if throttle > 0.0:
		return minf(current_speed + ACCELERATION * throttle * delta, MAX_SPEED)
	return move_toward(current_speed, 0.0, COAST_DECELERATION * delta)

static func calculate_player_lateral_target_velocity(steer_input: float, vehicle_speed: float, drift: bool) -> float:
	# Lateral response scales with road speed instead of allowing full side-slip from rest.
	# The normal top-speed target preserves the previous handling envelope; drift adds a controlled slide.
	var speed_factor := clampf(vehicle_speed, 0.0, MAX_SPEED) * 0.0624
	return clampf(steer_input, -1.0, 1.0) * speed_factor * (1.35 if drift else 1.0)

static func calculate_speed_sensitive_steering_factor(vehicle_speed: float, drift: bool) -> float:
	# Taper steering authority at speed to prevent abrupt lane snaps; drift keeps more yaw freedom.
	var speed_ratio := clampf(vehicle_speed / MAX_SPEED, 0.0, 1.0)
	var high_speed_taper := 0.16 if drift else 0.28
	return 1.0 - pow(speed_ratio, 1.35) * high_speed_taper

static func calculate_traction_control_factor(throttle: float, vehicle_speed: float, lateral_speed_input: float, drift: bool) -> float:
	# A light arcade traction aid trims power only when normal cornering slip grows excessive.
	# Intentional drift remains fully driver-controlled; low-speed launches are unaffected.
	if drift or throttle <= 0.0 or vehicle_speed < 8.0:
		return 1.0
	var reference_slip := maxf(vehicle_speed * 0.045, 0.8)
	var slip_ratio := absf(lateral_speed_input) / reference_slip
	var intervention := clampf((slip_ratio - 1.0) / 0.8, 0.0, 1.0)
	return 1.0 - intervention * 0.28

static func calculate_abs_brake_factor(brake_input: float, vehicle_speed: float, lateral_speed_input: float) -> float:
	# Preserve braking in a straight line; ease pedal force only when cornering slip
	# approaches the tire's lateral grip envelope at meaningful road speed.
	if brake_input <= 0.15 or vehicle_speed < 12.0:
		return 1.0
	var reference_slip := maxf(vehicle_speed * 0.045, 0.8)
	var lateral_demand := absf(lateral_speed_input) / reference_slip
	var intervention := clampf((lateral_demand - 0.85) / 0.9, 0.0, 1.0)
	return 1.0 - intervention * 0.18

static func calculate_player_lateral_grip(vehicle_speed: float, drift: bool, brake_demand: float = 0.0) -> float:
	# Grip eases down progressively at speed, while drift deliberately releases more rear grip.
	# Hard braking consumes part of the tire's combined-force budget, so cornering grip falls smoothly.
	var speed_ratio := clampf(vehicle_speed / MAX_SPEED, 0.0, 1.0)
	var normal_grip := lerpf(1.0, 0.86, speed_ratio)
	var drift_grip := lerpf(0.52, 0.42, speed_ratio)
	var base_grip := drift_grip if drift else normal_grip
	var braking_ratio := clampf(brake_demand, 0.0, 1.0)
	var combined_force_factor := sqrt(maxf(0.25, 1.0 - braking_ratio * braking_ratio * 0.55))
	return base_grip * combined_force_factor

static func _asphalt_hash21(point: Vector2) -> float:
	var sample := Vector2(fposmod(point.x * 123.34, 1.0), fposmod(point.y * 456.21, 1.0))
	var dot_value := sample.dot(sample + Vector2.ONE * 45.32)
	sample += Vector2.ONE * dot_value
	return fposmod(sample.x * sample.y, 1.0)

static func _asphalt_value_noise(point: Vector2) -> float:
	var cell := Vector2(floorf(point.x), floorf(point.y))
	var local := Vector2(point.x - cell.x, point.y - cell.y)
	local = Vector2(local.x * local.x * (3.0 - 2.0 * local.x), local.y * local.y * (3.0 - 2.0 * local.y))
	var a := _asphalt_hash21(cell)
	var b := _asphalt_hash21(cell + Vector2(1.0, 0.0))
	var c := _asphalt_hash21(cell + Vector2(0.0, 1.0))
	var d := _asphalt_hash21(cell + Vector2.ONE)
	return lerpf(lerpf(a, b, local.x), lerpf(c, d, local.x), local.y)

static func calculate_wet_spray_intensity(surface_grip: float, vehicle_speed: float) -> float:
	if vehicle_speed < 8.0:
		return 0.0
	var wet_ratio := clampf((1.0 - clampf(surface_grip, 0.55, 1.0)) / 0.126, 0.0, 1.0)
	var speed_ratio := clampf(vehicle_speed / 35.0, 0.0, 1.0)
	return wet_ratio * speed_ratio

static func calculate_wet_corner_speed_limit(dry_speed_limit: float, surface_grip: float) -> float:
	# Corner speed scales with the square root of available lateral grip.
	return maxf(dry_speed_limit, 0.0) * sqrt(clampf(surface_grip, 0.55, 1.0))

static func calculate_wet_surface_grip(world_x: float, world_z: float) -> float:
	# Match the asphalt shader's world-space puddle field so wet handling lines up
	# with the visible patches instead of relying on a separate random weather map.
	var puddle_noise := _asphalt_value_noise(Vector2(world_x, world_z) * 0.19 + Vector2(17.3, 8.1))
	var mask_position := clampf((puddle_noise - 0.73) / (0.91 - 0.73), 0.0, 1.0)
	var puddle_mask := mask_position * mask_position * (3.0 - 2.0 * mask_position) * 0.42
	return 1.0 - puddle_mask * 0.30

static func calculate_player_lateral_grip_blend(vehicle_speed: float, drift_blend: float, brake_demand: float = 0.0) -> float:
	# Continuous drift engagement avoids an abrupt grip step when the driver taps the drift control.
	var speed_ratio := clampf(vehicle_speed / MAX_SPEED, 0.0, 1.0)
	var normal_grip := lerpf(1.0, 0.86, speed_ratio)
	var drift_grip := lerpf(0.52, 0.42, speed_ratio)
	var base_grip := lerpf(normal_grip, drift_grip, clampf(drift_blend, 0.0, 1.0))
	var braking_ratio := clampf(brake_demand, 0.0, 1.0)
	var combined_force_factor := sqrt(maxf(0.25, 1.0 - braking_ratio * braking_ratio * 0.55))
	return base_grip * combined_force_factor

static func calculate_countersteer_recovery_multiplier(steer_input: float, lateral_velocity_input: float, drift: bool) -> float:
	# During a drift, countersteering should catch the rear slide faster than holding the slide open.
	if not drift or absf(lateral_velocity_input) < 0.4:
		return 1.0
	var steering := clampf(steer_input, -1.0, 1.0)
	if is_zero_approx(steering) or signf(steering) == signf(lateral_velocity_input):
		return 1.0
	return 1.3

static func calculate_ai_lane_offset(base_offset: float, progress_angle: float, phase: float) -> float:
	# Each driver makes a restrained, deterministic racing-line adjustment instead of
	# following a perfectly fixed rail; the narrow amplitude keeps every car in-lane.
	return base_offset + sin(progress_angle * 1.7 + phase) * 0.42

static func calculate_ai_apex_offset(progress_angle: float, maximum_shift: float = 1.1) -> float:
	# Bias the racing line toward the inside at tighter bends, fading out on broad arcs.
	# The track's outward side vector is positive, so the inside apex is negative.
	var angle := progress_angle - PI * 0.5
	var sin_angle := sin(angle)
	var cos_angle := cos(angle)
	var radius_term := pow(pow(TRACK_RADIUS_X, 2.0) * sin_angle * sin_angle + pow(TRACK_RADIUS_Z, 2.0) * cos_angle * cos_angle, 1.5)
	var radius := radius_term / (TRACK_RADIUS_X * TRACK_RADIUS_Z)
	var tight_radius := minf(TRACK_RADIUS_X * TRACK_RADIUS_X / TRACK_RADIUS_Z, TRACK_RADIUS_Z * TRACK_RADIUS_Z / TRACK_RADIUS_X)
	var broad_radius := maxf(TRACK_RADIUS_X * TRACK_RADIUS_X / TRACK_RADIUS_Z, TRACK_RADIUS_Z * TRACK_RADIUS_Z / TRACK_RADIUS_X)
	var corner_weight := clampf((1.0 / maxf(radius, 1.0) - 1.0 / broad_radius) / (1.0 / tight_radius - 1.0 / broad_radius), 0.0, 1.0)
	return -clampf(maximum_shift, 0.0, 1.5) * corner_weight

static func calculate_ai_lane_conflict_penalty(candidate_offset: float, occupied_offset: float, longitudinal_gap: float, relative_closing_speed: float = 0.0, safety_distance: float = 14.0) -> float:
	# The signed gap determines which direction relative speed must point to create convergence.
	if safety_distance <= 0.0 or absf(longitudinal_gap) >= safety_distance:
		return 0.0
	var lateral_weight := 1.0 - clampf((absf(candidate_offset - occupied_offset) - 1.4) / 1.0, 0.0, 1.0)
	var longitudinal_weight := 1.0 - clampf(absf(longitudinal_gap) / safety_distance, 0.0, 1.0)
	var closing_toward := relative_closing_speed * signf(longitudinal_gap)
	var convergence_weight := 0.35
	if closing_toward < -0.5:
		# The gap is increasing: do not force an unnecessary lane change.
		convergence_weight = 0.0
	elif closing_toward > 0.5:
		# Prioritize a genuinely converging rival by its estimated time to contact.
		var time_to_contact := absf(longitudinal_gap) / closing_toward
		var urgency := 1.0 - clampf(time_to_contact / 3.0, 0.0, 1.0)
		convergence_weight = 0.2 + 0.8 * urgency
	return 80.0 * lateral_weight * longitudinal_weight * convergence_weight
static func calculate_ai_lane_candidate_score(candidate: float, base_offset: float, current_offset: float, preferred_side: float, player_gap: float, player_offset: float, nearby_offsets: Array[float], nearby_gaps: Array[float], nearby_closing_speeds: Array[float], player_closing_speed: float, traffic_caution: float = 1.0, side_bias: float = 0.0, surface_grip: float = 1.0) -> float:
	var score := absf(candidate - base_offset) * 0.16 + absf(candidate - current_offset) * 0.34
	# Prefer a drier line only when the grip advantage is large enough to outweigh
	# normal racing-line and traffic costs; this avoids weather-driven lane weaving.
	score += (1.0 - clampf(surface_grip, 0.55, 1.0)) * 45.0
	# A driver's stable passing-side preference is deliberately a soft tie-break,
	# never strong enough to override a clear safety advantage.
	var preferred_lane := preferred_side * 0.35 + clampf(side_bias, -1.0, 1.0) * 0.22
	score += absf(candidate - (base_offset + preferred_lane)) * 0.015
	var caution := clampf(traffic_caution, 0.75, 1.25)
	for nearby_index in range(nearby_offsets.size()):
		var longitudinal_gap := nearby_gaps[nearby_index] if nearby_index < nearby_gaps.size() else 0.0
		var closing_speed := nearby_closing_speeds[nearby_index] if nearby_index < nearby_closing_speeds.size() else 0.0
		score += calculate_ai_lane_conflict_penalty(candidate, nearby_offsets[nearby_index], longitudinal_gap, closing_speed) * caution
	# Treat the player like any other moving rival; ignore traffic that is pulling away.
	score += calculate_ai_lane_conflict_penalty(candidate, player_offset, player_gap, player_closing_speed, 12.0) * caution
	return score

static func should_switch_ai_lane(current_score: float, best_score: float, minimum_improvement: float = 6.0) -> bool:
	# A meaningful safety gain is required before leaving the current lane.
	return current_score - best_score >= maxf(minimum_improvement, 0.0)

static func choose_ai_tactical_lane(base_offset: float, current_offset: float, phase: float, player_gap: float, player_offset: float, nearby_offsets: Array[float], nearby_gaps: Array[float] = [], nearby_closing_speeds: Array[float] = [], player_closing_speed: float = 0.0, traffic_caution: float = 1.0, side_bias: float = 0.0, current_surface_grip: float = 1.0, candidate_surface_grips: Array[float] = []) -> float:
	# Five predictable racing lanes provide passing room without random decisions.
	# A switching margin prevents marginal score changes from causing lane weaving.
	var candidates: Array[float] = [-5.4, -2.7, 0.0, 2.7, 5.4]
	var preferred_side := signf(sin(phase))
	var best_lane := clampf(base_offset, -5.4, 5.4)
	var best_score := INF
	var current_score := calculate_ai_lane_candidate_score(current_offset, base_offset, current_offset, preferred_side, player_gap, player_offset, nearby_offsets, nearby_gaps, nearby_closing_speeds, player_closing_speed, traffic_caution, side_bias, current_surface_grip)
	for candidate_index in range(candidates.size()):
		var candidate := candidates[candidate_index]
		var candidate_grip := candidate_surface_grips[candidate_index] if candidate_index < candidate_surface_grips.size() else 1.0
		var score := calculate_ai_lane_candidate_score(candidate, base_offset, current_offset, preferred_side, player_gap, player_offset, nearby_offsets, nearby_gaps, nearby_closing_speeds, player_closing_speed, traffic_caution, side_bias, candidate_grip)
		if score < best_score:
			best_score = score
			best_lane = candidate
	if not should_switch_ai_lane(current_score, best_score):
		return clampf(current_offset, -5.4, 5.4)
	return best_lane
static func calculate_ai_lane_change_rate(vehicle_speed: float, aggression: float) -> float:
	# Fast rivals make calmer lateral transitions to avoid high-speed weaving.
	var speed_ratio := clampf(vehicle_speed / MAX_SPEED, 0.0, 1.0)
	var speed_rate := lerpf(5.2, 2.2, speed_ratio)
	return speed_rate * lerpf(0.85, 1.15, clampf(aggression, 0.0, 1.0))

static func should_emit_drift_smoke(drift_active: bool, vehicle_speed: float) -> bool:
	return drift_active and vehicle_speed > 12.0

static func calculate_drift_smoke_intensity(drift_active: bool, vehicle_speed: float, lateral_speed_input: float) -> float:
	# Scale rear-tire smoke with both road speed and actual lateral slip.
	# A small baseline keeps a controlled drift readable before peak slip develops.
	if not should_emit_drift_smoke(drift_active, vehicle_speed):
		return 0.0
	var speed_intensity := clampf((vehicle_speed - 12.0) / 18.0, 0.0, 1.0)
	var slip_intensity := clampf(absf(lateral_speed_input) / 8.0, 0.0, 1.0)
	return clampf(speed_intensity * (0.28 + slip_intensity * 0.72), 0.0, 1.0)

static func calculate_near_miss_nitro_bonus(lateral_gap: float, closing_speed: float) -> float:
	# Reward a clean high-speed pass with visible lateral clearance; never reward contact.
	if lateral_gap < 2.2 or lateral_gap > 6.0 or closing_speed < 3.5:
		return 0.0
	var clearance_quality := 1.0 - clampf((lateral_gap - 2.2) / 3.8, 0.0, 1.0)
	var speed_quality := clampf((closing_speed - 3.5) / 14.0, 0.0, 1.0)
	return clampf(4.0 + clearance_quality * 4.0 + speed_quality * 2.0, 0.0, 10.0)

static func calculate_opponent_proximity_awareness(distance: float, relative_speed: float) -> float:
	# AI awareness rises as a rival closes; faster closing rates demand earlier caution.
	var distance_factor := 1.0 - clampf((distance - 3.0) / 21.0, 0.0, 1.0)
	var closing_factor := clampf(maxf(relative_speed, 0.0) / 24.0, 0.0, 1.0)
	return clampf(distance_factor * (0.65 + closing_factor * 0.35), 0.0, 1.0)

static func calculate_opponent_safe_speed(base_speed: float, awareness: float) -> float:
	# Preserve pace in open track; ease off progressively when a rival occupies the lane.
	return maxf(base_speed * (1.0 - clampf(awareness, 0.0, 1.0) * 0.38), 0.0)

static func calculate_brake_light_energy(brake_input: float) -> float:
	# Tail lamps remain visible; pedal pressure smoothly raises brake-lamp intensity.
	return lerpf(0.8, 4.2, clampf(brake_input, 0.0, 1.0))

static func calculate_chassis_pitch(longitudinal_acceleration: float) -> float:
	# Weight transfer is exaggerated slightly for readable arcade braking/acceleration cues.
	return clampf(longitudinal_acceleration * 0.003, -0.085, 0.045)

static func calculate_chassis_roll(steer_input: float, lateral_speed_input: float) -> float:
	# Roll follows steering load and lateral slip, with a strict visual envelope.
	return clampf(-steer_input * 0.055 - lateral_speed_input * 0.006, -0.075, 0.075)

static func calculate_ai_chassis_roll(lane_change_rate: float) -> float:
	# Rival bodies lean subtly into deterministic lane transitions; clamp abrupt corrections.
	return clampf(lane_change_rate * 0.008, -0.055, 0.055)

static func calculate_ai_front_wheel_steer(lane_change_rate: float) -> float:
	# Front wheels visibly anticipate a lane transition without snapping at high speed.
	return clampf(-lane_change_rate * 0.035, -0.12, 0.12)

static func calculate_ai_draft_bonus(gap_ahead: float, lane_gap: float) -> float:
	if gap_ahead < 4.0 or gap_ahead > 18.0 or lane_gap > 2.2:
		return 0.0
	return clampf((18.0 - gap_ahead) / 14.0 * 3.0, 0.0, 3.0)

static func calculate_ai_overtake_bonus(gap_ahead: float, lane_gap: float, pass_patience: float = 1.0) -> float:
	if gap_ahead <= 0.0 or gap_ahead > 10.0 or lane_gap < 2.3:
		return 0.0
	# Patient drivers wait for a stronger opportunity; assertive drivers commit sooner.
	var commitment := 1.0 / clampf(pass_patience, 0.75, 1.25)
	return clampf((10.0 - gap_ahead) / 10.0 * 1.8 * commitment, 0.0, 2.2)

static func calculate_ai_traffic_braking_distance(closing_speed: float, braking_limit: float, safety_buffer: float = 2.5) -> float:
	if closing_speed <= 0.0 or braking_limit <= 0.0:
		return 0.0
	return closing_speed * closing_speed / (2.0 * braking_limit) + maxf(safety_buffer, 0.0)

static func calculate_ai_traffic_brake(gap_ahead: float, lane_gap: float, closing_speed: float, braking_limit: float = 9.0, safety_buffer: float = 2.5) -> float:
	# Scale the look-ahead to relative stopping distance so fast approaches are detected early.
	if gap_ahead <= 0.0 or lane_gap >= 2.4 or closing_speed <= 0.0 or braking_limit <= 0.0:
		return 0.0
	var required_distance := calculate_ai_traffic_braking_distance(closing_speed, braking_limit, safety_buffer)
	var detection_distance := clampf(required_distance * 1.25, 12.0, 45.0)
	if gap_ahead > detection_distance:
		return 0.0
	var available_distance := maxf(gap_ahead - maxf(safety_buffer, 0.0), 0.5)
	var required_deceleration := closing_speed * closing_speed / (2.0 * available_distance)
	return clampf(required_deceleration / braking_limit * 14.0, 0.0, 14.0)

static func should_activate_ai_nitro(player_gap_ahead: float, player_lane_gap: float, corner_speed_limit: float, traffic_brake: float, current_speed: float, nitro_charge: float, currently_active: bool = false) -> bool:
	# Use separate launch and sustain gates so a committed boost does not chatter at threshold boundaries.
	if currently_active:
		return player_gap_ahead >= 5.0 and player_gap_ahead <= 42.0 and player_lane_gap >= 1.8 and corner_speed_limit >= 54.0 and traffic_brake < 3.0 and current_speed >= 30.0 and nitro_charge > 1.0
	return player_gap_ahead >= 8.0 and player_gap_ahead <= 34.0 and player_lane_gap >= 2.3 and corner_speed_limit >= 58.0 and traffic_brake < 1.5 and current_speed >= 36.0 and nitro_charge > 5.0

static func calculate_ai_nitro_corner_speed_limit(corner_speed_limit: float, driver_top_speed: float, nitro_active: bool) -> float:
	if not nitro_active or corner_speed_limit < 58.0:
		return maxf(corner_speed_limit, 0.0)
	return maxf(corner_speed_limit, maxf(driver_top_speed, 0.0) * 1.12)

static func calculate_ai_nitro_charge(current_charge: float, active: bool, delta: float, drain_rate: float = 25.0, recharge_rate: float = 7.0) -> float:
	if active:
		return maxf(current_charge - maxf(drain_rate, 0.0) * maxf(delta, 0.0), 0.0)
	return minf(current_charge + maxf(recharge_rate, 0.0) * maxf(delta, 0.0), 100.0)
static func calculate_ai_brake_light_intensity(traffic_brake: float) -> float:
	# Keep tail lamps visible at cruise and brighten them proportionally under braking.
	return 1.8 + clampf(traffic_brake / 14.0, 0.0, 1.0) * 3.8

static func calculate_ai_corner_speed_limit(progress_angle: float, lateral_acceleration_limit: float = 24.0) -> float:
	# Ellipse curvature radius: (a²sin²θ + b²cos²θ)^(3/2) / (a·b).
	# Use a bounded lateral-acceleration envelope so rivals lift before tighter bends.
	if lateral_acceleration_limit <= 0.0:
		return 0.0
	var angle := progress_angle - PI * 0.5
	var sin_angle := sin(angle)
	var cos_angle := cos(angle)
	var radius_term := pow(pow(TRACK_RADIUS_X, 2.0) * sin_angle * sin_angle + pow(TRACK_RADIUS_Z, 2.0) * cos_angle * cos_angle, 1.5)
	var curvature_radius := radius_term / (TRACK_RADIUS_X * TRACK_RADIUS_Z)
	return sqrt(maxf(curvature_radius, 0.0) * lateral_acceleration_limit)

static func calculate_ai_corner_brake(current_speed: float, corner_speed_limit: float) -> float:
	# Convert the speed overshoot into a bounded brake-lamp demand shared with traffic braking.
	return clampf(current_speed - corner_speed_limit, 0.0, 14.0)

static func calculate_ai_target_speed(base_speed: float, draft_bonus: float, overtake_bonus: float, aggression: float, traffic_brake: float, top_speed: float, corner_speed_limit: float) -> float:
	# Slipstream and clean passing can help a rival reach its own performance ceiling,
	# but must never push it beyond its configured powertrain or the upcoming corner limit.
	var tactical_boost := (maxf(draft_bonus, 0.0) + maxf(overtake_bonus, 0.0)) * clampf(aggression, 0.0, 1.5)
	var traffic_adjusted := maxf(base_speed + tactical_boost - maxf(traffic_brake, 0.0), 0.0)
	return minf(traffic_adjusted, minf(maxf(top_speed, 0.0), maxf(corner_speed_limit, 0.0)))

static func calculate_ai_wet_braking_limit(dry_braking_limit: float, surface_grip: float) -> float:
	# Reduce rival deceleration in proportion to available tire grip on wet patches.
	return maxf(dry_braking_limit, 0.0) * sqrt(clampf(surface_grip, 0.55, 1.0))

static func calculate_ai_speed_response(current_speed: float, target_speed: float, acceleration_limit: float, braking_limit: float) -> float:
	# Use each rival's own powertrain and brake capability rather than one shared response.
	if target_speed < current_speed:
		return maxf(braking_limit, 0.0)
	return maxf(acceleration_limit, 0.0) * 0.32

static func calculate_ai_skill_factor(race_time: float, driver_index: int) -> float:
	# A slow, deterministic pace rhythm makes rivals feel less mechanical without rubber-banding.
	var phase := float(driver_index) * 2.1
	return 0.99 + 0.01 * sin(TAU * maxf(race_time, 0.0) / 100.0 + phase)

static func calculate_ai_driver_performance(driver_index: int) -> Dictionary:
	# Distinct deterministic driving capabilities create recognizable rival styles.
	match driver_index:
		0:
			return {"lateral_acceleration": 22.5, "acceleration": 7.5, "braking": 9.2, "top_speed": 60.0}
		1:
			return {"lateral_acceleration": 24.0, "acceleration": 8.0, "braking": 9.0, "top_speed": 62.0}
		_:
			return {"lateral_acceleration": 25.5, "acceleration": 8.5, "braking": 9.4, "top_speed": 64.0}

static func calculate_ai_driver_aggression(base_aggression: float, driver_index: int) -> float:
	var style_factor := 0.82 if driver_index == 0 else 1.0 if driver_index == 1 else 1.15
	return clampf(base_aggression * style_factor, 0.0, 1.5)

static func calculate_ai_driver_personality(driver_index: int) -> Dictionary:
	# Three readable racecraft identities: patient/safe, balanced, and assertive.
	match driver_index:
		0:
			return {"traffic_caution": 1.18, "side_bias": -1.0, "pass_patience": 1.25, "defensive_awareness": 1.15}
		1:
			return {"traffic_caution": 1.0, "side_bias": 0.0, "pass_patience": 1.0, "defensive_awareness": 1.0}
		_:
			return {"traffic_caution": 0.84, "side_bias": 1.0, "pass_patience": 0.78, "defensive_awareness": 0.9}

static func calculate_ai_driver_apex_shift(driver_index: int) -> float:
	return 0.82 if driver_index == 0 else 1.1 if driver_index == 1 else 1.35

static func calculate_ai_profile_segment_distance(progress_angle: float, sample_count: int) -> float:
	if sample_count <= 0:
		return 0.0
	var angle := progress_angle - PI * 0.5
	var derivative := Vector2(-TRACK_RADIUS_X * sin(angle), TRACK_RADIUS_Z * cos(angle))
	return derivative.length() * TAU / float(sample_count)

static func calculate_ai_cyclic_speed_profile(sample_count: int = AI_SPEED_PROFILE_SAMPLES, lateral_acceleration_limit: float = AI_SPEED_PROFILE_MAX_LATERAL_ACCEL, acceleration_limit: float = AI_SPEED_PROFILE_MAX_ACCEL, braking_limit: float = AI_SPEED_PROFILE_MAX_BRAKE, top_speed: float = AI_SPEED_PROFILE_TOP_SPEED) -> Array[float]:
	# Build a deterministic curvature speed cap, then solve the closed-loop
	# acceleration and braking envelopes with repeated forward/backward sweeps.
	var count := clampi(sample_count, 16, 512)
	var profile: Array[float] = []
	var segment_distances: Array[float] = []
	for index in range(count):
		var progress_angle := TAU * float(index) / float(count)
		var curve_limit := calculate_ai_corner_speed_limit(progress_angle, lateral_acceleration_limit)
		profile.append(minf(maxf(top_speed, 0.0), curve_limit))
		segment_distances.append(calculate_ai_profile_segment_distance(progress_angle, count))
	var max_acceleration := maxf(acceleration_limit, 0.0)
	var max_braking := maxf(braking_limit, 0.0)
	for sweep in range(24):
		var changed := false
		for index in range(count):
			var next_index := (index + 1) % count
			var reachable_speed := sqrt(maxf(profile[index] * profile[index] + 2.0 * max_acceleration * segment_distances[index], 0.0))
			if profile[next_index] > reachable_speed + 0.0001:
				profile[next_index] = reachable_speed
				changed = true
		for index in range(count - 1, -1, -1):
			var next_index := (index + 1) % count
			var braking_speed := sqrt(maxf(profile[next_index] * profile[next_index] + 2.0 * max_braking * segment_distances[index], 0.0))
			if profile[index] > braking_speed + 0.0001:
				profile[index] = braking_speed
				changed = true
		if not changed:
			break
	return profile

static func sample_ai_speed_profile(profile: Array[float], progress_angle: float) -> float:
	if profile.is_empty():
		return 0.0
	# Interpolate between neighboring cyclic samples so AI throttle/brake targets
	# change continuously instead of stepping at each profile boundary.
	# The final sample blends back into index zero to keep the lap seam smooth.
	var wrapped_angle := fposmod(progress_angle, TAU)
	var sample_position := wrapped_angle / TAU * float(profile.size())
	var lower_index := int(floor(sample_position)) % profile.size()
	var upper_index := (lower_index + 1) % profile.size()
	var blend: float = sample_position - floor(sample_position)
	return lerpf(profile[lower_index], profile[upper_index], blend)

func _ready() -> void:
	opponent_speed_profiles.clear()
	opponent_driver_performance.clear()
	for driver_index in range(opponent_speeds.size()):
		var driver_performance := calculate_ai_driver_performance(driver_index)
		opponent_driver_performance.append(driver_performance)
		opponent_speed_profiles.append(calculate_ai_cyclic_speed_profile(
			AI_SPEED_PROFILE_SAMPLES,
			driver_performance["lateral_acceleration"],
			driver_performance["acceleration"],
			driver_performance["braking"],
			driver_performance["top_speed"]
		))
	var saved_track_records := RaceRecordStore.load_track_records("night_city_circuit")
	best_lap_time = float(saved_track_records.get("best_lap", -1.0))
	var saved_sector_times: Array = saved_track_records.get("best_sectors", [])
	for sector_index in range(mini(best_sector_times.size(), saved_sector_times.size())):
		best_sector_times[sector_index] = float(saved_sector_times[sector_index])
	physics_parameters["max_speed"] = MAX_SPEED
	physics_state = BicycleDynamics.default_state()
	physics_state["position"] = Vector2(0.0, -TRACK_RADIUS_Z)
	physics_state["heading"] = PI * 0.5
	_build_world()
	_build_track()
	_build_scenery()
	_build_distant_landscape()
	_build_city_skyline()
	_build_track_lighting()
	_build_circuit_reflection_probe()
	_build_venue()
	_build_start_arch()
	_build_car()
	_build_opponents()
	_build_hud()
	_update_car_pose(0.0)
	_build_camera()
	_apply_quality(_resolve_auto_quality())
	racing_audio = RacingAudio.new()
	racing_audio.name = "ProceduralRacingAudio"
	add_child(racing_audio)

func _build_camera() -> void:
	# The main scene is procedural, so it must create its own active camera.
	# Parent it to the player car so the chase view follows the circuit automatically.
	camera = Camera3D.new()
	camera.name = "PlayerChaseCamera"
	# A tighter chase framing gives the original hero car more screen presence
	# while retaining enough road visibility for high-speed corner entry.
	camera.position = Vector3(0.0, 5.0, 8.0)
	camera.fov = CAMERA_BASE_FOV
	car.add_child(camera)
	camera.look_at(car.global_position + (-car.global_transform.basis.z.normalized()) * calculate_camera_lookahead(0.0, false) + Vector3.UP * 0.25, Vector3.UP)
	camera.current = true

func _set_start_lights(green: bool) -> void:
	if start_light_meshes.is_empty():
		return
	var material := start_light_green_material if green else start_light_red_material
	for start_light in start_light_meshes:
		start_light.material_override = material


func _build_world() -> void:
	var world := WorldEnvironment.new()
	world_environment = Environment.new()
	world_environment.background_mode = Environment.BG_SKY
	world_environment.sky = Sky.new()
	var sky_material := ProceduralSkyMaterial.new()
	sky_material.sky_top_color = Color(0.012, 0.022, 0.055)
	sky_material.sky_horizon_color = Color(0.075, 0.115, 0.18)
	sky_material.ground_bottom_color = Color(0.008, 0.012, 0.022)
	sky_material.ground_horizon_color = Color(0.025, 0.045, 0.07)
	sky_material.sun_angle_max = 24.0
	sky_material.sun_curve = 0.18
	world_environment.sky.sky_material = sky_material
	world_environment.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	world_environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	world_environment.ambient_light_color = Color(0.52, 0.61, 0.78)
	world_environment.ambient_light_energy = 0.92
	world.environment = world_environment
	add_child(world)

	sun = DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-24.0, -28.0, 0.0)
	sun.light_energy = 0.48
	sun.light_color = Color(0.48, 0.59, 0.82)
	sun.shadow_enabled = false
	add_child(sun)

func _build_track() -> void:
	var ground := MeshInstance3D.new()
	var ground_mesh := PlaneMesh.new()
	ground_mesh.size = Vector2(600.0, 600.0)
	ground.mesh = ground_mesh
	ground.name = "ASTRIONTerrainGround"
	# The track undulates down to -3.7 m; keep the terrain well below its lowest point.
	# A higher plane was clipping the road mesh and made the entire circuit look like grass.
	ground.position.y = -4.6
	var terrain_shader := load("res://materials/terrain.gdshader") as Shader
	var terrain_material := ShaderMaterial.new()
	terrain_material.shader = terrain_shader
	ground.material_override = terrain_material
	add_child(ground)

	var road := MeshInstance3D.new()
	road.name = "ASTRIONAsphaltRoad"
	road.mesh = _make_oval_road_mesh()
	road.material_override = _build_asphalt_material()
	add_child(road)

	# Subtle paired rubber deposits mark the preferred racing line without a costly decal system.
	var rubber_line := MeshInstance3D.new()
	rubber_line.name = "ASTRIONRubberizedRacingLine"
	rubber_line.mesh = _make_rubber_line_mesh()
	var rubber_material := _material(Color(0.16, 0.17, 0.18), 0.96)
	rubber_material.metallic = 0.0
	rubber_material.specular_mode = BaseMaterial3D.SPECULAR_DISABLED
	rubber_material.cull_mode = BaseMaterial3D.CULL_DISABLED
	rubber_line.material_override = rubber_material
	add_child(rubber_line)

	# Alternating racing kerbs make the track edges readable from the chase camera.
	var kerb_red := MeshInstance3D.new()
	kerb_red.name = "TrackKerbRed"
	kerb_red.mesh = _make_kerb_mesh(0)
	var kerb_red_material := _material(Color(0.82, 0.045, 0.055), 0.78)
	kerb_red_material.cull_mode = BaseMaterial3D.CULL_DISABLED
	kerb_red.material_override = kerb_red_material
	add_child(kerb_red)

	var kerb_white := MeshInstance3D.new()
	kerb_white.name = "TrackKerbWhite"
	kerb_white.mesh = _make_kerb_mesh(1)
	var kerb_white_material := _material(Color(0.92, 0.91, 0.84), 0.78)
	kerb_white_material.cull_mode = BaseMaterial3D.CULL_DISABLED
	kerb_white.material_override = kerb_white_material
	add_child(kerb_white)

	var barriers := MeshInstance3D.new()
	barriers.mesh = _make_barrier_mesh()
	var barrier_material := _material(Color(0.78, 0.8, 0.84), 0.55)
	barrier_material.cull_mode = BaseMaterial3D.CULL_DISABLED
	barriers.material_override = barrier_material
	add_child(barriers)

	# Racing circuits use clear edge references and grid boxes rather than a road-style center line.
	var edge_lines := MeshInstance3D.new()
	edge_lines.name = "TrackEdgeLines"
	edge_lines.mesh = _make_track_edge_lines_mesh()
	edge_lines.material_override = _material(Color(0.94, 0.94, 0.88), 0.58)
	add_child(edge_lines)

	var start_grid := MeshInstance3D.new()
	start_grid.name = "StartGridMarkings"
	start_grid.mesh = _make_start_grid_mesh()
	start_grid.material_override = _material(Color(0.96, 0.96, 0.9), 0.52)
	add_child(start_grid)

	var finish_line := MeshInstance3D.new()
	finish_line.mesh = _make_finish_line_mesh()
	finish_line.material_override = _material(Color(0.96, 0.96, 0.9), 0.5)
	add_child(finish_line)

func _build_asphalt_material() -> Material:
	# Prefer the bundled, CC0 Poly Haven PBR set; keep the procedural shader as an
	# offline-safe fallback for editor sessions where the optional maps are absent.
	const texture_root := "res://assets/textures/asphalt_02_2k/"
	const diffuse_path := texture_root + "asphalt_02_diff_2k.jpg"
	const normal_path := texture_root + "asphalt_02_nor_gl_2k.jpg"
	const roughness_path := texture_root + "asphalt_02_rough_2k.jpg"
	if ResourceLoader.exists(diffuse_path) and ResourceLoader.exists(normal_path) and ResourceLoader.exists(roughness_path):
		var pbr := StandardMaterial3D.new()
		pbr.albedo_texture = load(diffuse_path) as Texture2D
		pbr.albedo_color = Color(0.88, 0.88, 0.88)
		pbr.normal_enabled = true
		pbr.normal_texture = load(normal_path) as Texture2D
		pbr.normal_scale = 0.38
		pbr.roughness_texture = load(roughness_path) as Texture2D
		pbr.roughness_texture_channel = BaseMaterial3D.TEXTURE_CHANNEL_RED
		pbr.roughness = 0.88
		pbr.metallic = 0.0
		pbr.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
		pbr.cull_mode = BaseMaterial3D.CULL_DISABLED
		return pbr
	var asphalt_shader := load("res://materials/asphalt.gdshader") as Shader
	var fallback := ShaderMaterial.new()
	fallback.shader = asphalt_shader
	return fallback

func _make_rubber_line_mesh() -> ArrayMesh:
	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	var indices := PackedInt32Array()
	for wheel_track in range(2):
		var lateral := -0.82 if wheel_track == 0 else 0.82
		var base := vertices.size()
		for index in range(TRACK_SEGMENTS + 1):
			var angle := TAU * float(index) / float(TRACK_SEGMENTS)
			var center := _oval_point(angle) + _oval_side(angle) * lateral
			var side := _oval_side(angle)
			vertices.append(center + side * 0.19 + Vector3.UP * 0.043)
			vertices.append(center - side * 0.19 + Vector3.UP * 0.043)
			normals.append(Vector3.UP)
			normals.append(Vector3.UP)
			if index < TRACK_SEGMENTS:
				var first := base + index * 2
				indices.append_array(PackedInt32Array([first, first + 2, first + 1, first + 1, first + 2, first + 3]))
	var arrays: Array = []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = vertices
	arrays[Mesh.ARRAY_NORMAL] = normals
	arrays[Mesh.ARRAY_INDEX] = indices
	var rubber_mesh := ArrayMesh.new()
	rubber_mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	return rubber_mesh

func _make_oval_road_mesh() -> ArrayMesh:
	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	var indices := PackedInt32Array()
	var uvs := PackedVector2Array()
	var tangents := PackedFloat32Array()
	var total_length := 0.0
	for index in range(TRACK_SEGMENTS):
		var angle := TAU * float(index) / float(TRACK_SEGMENTS)
		var next_angle := TAU * float(index + 1) / float(TRACK_SEGMENTS)
		total_length += _oval_point(angle).distance_to(_oval_point(next_angle))
	# Round the longitudinal repeat count so the final UV meets the first at the seam.
	var longitudinal_repeats := maxf(roundf(total_length / 8.0), 1.0)
	var u_scale := longitudinal_repeats / total_length
	var distance_along := 0.0
	for index in range(TRACK_SEGMENTS):
		var angle := TAU * float(index) / float(TRACK_SEGMENTS)
		var next_angle := TAU * float(index + 1) / float(TRACK_SEGMENTS)
		var center := _oval_point(angle)
		var next_center := _oval_point(next_angle)
		var side := _oval_side(angle)
		var next_side := _oval_side(next_angle)
		var tangent := (next_center - center).normalized()
		var surface_side := (side + next_side).normalized()
		var surface_normal := tangent.cross(surface_side).normalized()
		vertices.append(center + side * ROAD_WIDTH * 0.5 + surface_normal * 0.02)
		vertices.append(center - side * ROAD_WIDTH * 0.5 + surface_normal * 0.02)
		vertices.append(next_center + next_side * ROAD_WIDTH * 0.5 + surface_normal * 0.02)
		vertices.append(next_center - next_side * ROAD_WIDTH * 0.5 + surface_normal * 0.02)
		var segment_length := center.distance_to(next_center)
		var u_start := distance_along * u_scale
		var u_end := (distance_along + segment_length) * u_scale
		var v_repeat := ROAD_WIDTH / 8.0
		uvs.append_array(PackedVector2Array([Vector2(u_start, 0.0), Vector2(u_start, v_repeat), Vector2(u_end, 0.0), Vector2(u_end, v_repeat)]))
		for unused in range(4):
			normals.append(surface_normal)
			tangents.append_array(PackedFloat32Array([tangent.x, tangent.y, tangent.z, -1.0]))
		distance_along += segment_length
		var base := index * 4
		indices.append_array(PackedInt32Array([base, base + 2, base + 1, base + 1, base + 2, base + 3]))
	var arrays: Array = []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = vertices
	arrays[Mesh.ARRAY_NORMAL] = normals
	arrays[Mesh.ARRAY_TEX_UV] = uvs
	arrays[Mesh.ARRAY_TANGENT] = tangents
	arrays[Mesh.ARRAY_INDEX] = indices
	var road_mesh := ArrayMesh.new()
	road_mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	return road_mesh

func _make_kerb_mesh(color_index: int) -> ArrayMesh:
	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	var indices := PackedInt32Array()
	# Subdivide each track segment into four curb blocks for a realistic racing pattern.
	var stripe_count := TRACK_SEGMENTS * 4
	for stripe_index in range(stripe_count):
		if stripe_index % 2 != color_index:
			continue
		var angle_a := TAU * float(stripe_index) / float(stripe_count)
		var angle_b := TAU * float(stripe_index + 1) / float(stripe_count)
		for side_sign in [-1.0, 1.0]:
			var side_a: Vector3 = _oval_side(angle_a) * side_sign
			var side_b: Vector3 = _oval_side(angle_b) * side_sign
			var inner_a: Vector3 = _oval_point(angle_a) + side_a * (ROAD_WIDTH * 0.5 - 0.05) + Vector3.UP * 0.075
			var outer_a: Vector3 = _oval_point(angle_a) + side_a * (ROAD_WIDTH * 0.5 + 1.05) + Vector3.UP * 0.075
			var inner_b: Vector3 = _oval_point(angle_b) + side_b * (ROAD_WIDTH * 0.5 - 0.05) + Vector3.UP * 0.075
			var outer_b: Vector3 = _oval_point(angle_b) + side_b * (ROAD_WIDTH * 0.5 + 1.05) + Vector3.UP * 0.075
			var base := vertices.size()
			vertices.append_array(PackedVector3Array([inner_a, outer_a, inner_b, outer_b]))
			for unused in range(4):
				normals.append(Vector3.UP)
			indices.append_array(PackedInt32Array([base, base + 1, base + 2, base + 1, base + 3, base + 2]))
	return _array_mesh(vertices, normals, indices)

func _make_barrier_mesh() -> ArrayMesh:
	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	var indices := PackedInt32Array()
	for side_sign in [-1.0, 1.0]:
		for index in range(TRACK_SEGMENTS):
			var angle := TAU * float(index) / float(TRACK_SEGMENTS)
			var next_angle := TAU * float(index + 1) / float(TRACK_SEGMENTS)
			var edge_a: Vector3 = _oval_point(angle) + _oval_side(angle) * side_sign * ROAD_WIDTH * 0.5
			var edge_b: Vector3 = _oval_point(next_angle) + _oval_side(next_angle) * side_sign * ROAD_WIDTH * 0.5
			var inward: Vector3 = -_oval_side(angle) * side_sign
			var base := vertices.size()
			vertices.append(edge_a + Vector3.UP * 0.03)
			vertices.append(edge_b + Vector3.UP * 0.03)
			vertices.append(edge_a + Vector3.UP * 1.0)
			vertices.append(edge_b + Vector3.UP * 1.0)
			for unused in range(4):
				normals.append(inward)
			indices.append_array(PackedInt32Array([base, base + 1, base + 2, base + 1, base + 3, base + 2]))
	return _array_mesh(vertices, normals, indices)

func _make_center_markings_mesh() -> ArrayMesh:
	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	var indices := PackedInt32Array()
	for index in range(0, TRACK_SEGMENTS, 4):
		var angle_a := TAU * (float(index) + 0.25) / float(TRACK_SEGMENTS)
		var angle_b := TAU * (float(index) + 1.8) / float(TRACK_SEGMENTS)
		var center_a := _oval_point(angle_a) + Vector3.UP * 0.055
		var center_b := _oval_point(angle_b) + Vector3.UP * 0.055
		var side_a := _oval_side(angle_a) * 0.12
		var side_b := _oval_side(angle_b) * 0.12
		var base := vertices.size()
		vertices.append(center_a + side_a)
		vertices.append(center_a - side_a)
		vertices.append(center_b + side_b)
		vertices.append(center_b - side_b)
		for unused in range(4):
			normals.append(Vector3.UP)
		indices.append_array(PackedInt32Array([base, base + 2, base + 1, base + 1, base + 2, base + 3]))
	return _array_mesh(vertices, normals, indices)

func _make_track_edge_lines_mesh() -> ArrayMesh:
	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	var indices := PackedInt32Array()
	for index in range(TRACK_SEGMENTS):
		var angle_a := TAU * float(index) / float(TRACK_SEGMENTS)
		var angle_b := TAU * float(index + 1) / float(TRACK_SEGMENTS)
		for side_sign in [-1.0, 1.0]:
			var side_a: Vector3 = _oval_side(angle_a)
			var side_b: Vector3 = _oval_side(angle_b)
			var center_a: Vector3 = _oval_point(angle_a) + side_a * side_sign * (ROAD_WIDTH * 0.5 - 0.32) + Vector3.UP * 0.06
			var center_b: Vector3 = _oval_point(angle_b) + side_b * side_sign * (ROAD_WIDTH * 0.5 - 0.32) + Vector3.UP * 0.06
			var base := vertices.size()
			vertices.append_array(PackedVector3Array([
				center_a + side_a * 0.075, center_a - side_a * 0.075,
				center_b + side_b * 0.075, center_b - side_b * 0.075
			]))
			for unused in range(4):
				normals.append(Vector3.UP)
			indices.append_array(PackedInt32Array([base, base + 2, base + 1, base + 1, base + 2, base + 3]))
	return _array_mesh(vertices, normals, indices)

func _make_start_grid_mesh() -> ArrayMesh:
	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	var indices := PackedInt32Array()
	var angle := -PI * 0.5
	var center := _oval_point(angle) + Vector3.UP * 0.065
	var tangent := _oval_tangent(angle)
	var side := _oval_side(angle)
	# Six staggered starting boxes: two lanes across, three rows deep.
	for row_index in range(3):
		for lane_index in range(2):
			var lane_offset := -4.0 if lane_index == 0 else 4.0
			var box_center := center - tangent * (2.8 + float(row_index) * 3.1) + side * lane_offset
			var half_width := side * 1.18
			var half_length := tangent * 0.62
			var base := vertices.size()
			vertices.append_array(PackedVector3Array([
				box_center + half_width + half_length,
				box_center - half_width + half_length,
				box_center + half_width - half_length,
				box_center - half_width - half_length
			]))
			for unused in range(4):
				normals.append(Vector3.UP)
			indices.append_array(PackedInt32Array([base, base + 2, base + 1, base + 1, base + 2, base + 3]))
	return _array_mesh(vertices, normals, indices)

func _make_finish_line_mesh() -> ArrayMesh:
	var angle := -PI * 0.5
	var center := _oval_point(angle) + Vector3.UP * 0.05
	var side := _oval_side(angle) * ROAD_WIDTH * 0.5
	var tangent := _oval_tangent(angle) * 0.9
	var vertices := PackedVector3Array([
		center + side + tangent,
		center - side + tangent,
		center + side - tangent,
		center - side - tangent
	])
	var normals := PackedVector3Array([Vector3.UP, Vector3.UP, Vector3.UP, Vector3.UP])
	var indices := PackedInt32Array([0, 2, 1, 1, 2, 3])
	return _array_mesh(vertices, normals, indices)

func _array_mesh(vertices: PackedVector3Array, normals: PackedVector3Array, indices: PackedInt32Array) -> ArrayMesh:
	var arrays: Array = []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = vertices
	arrays[Mesh.ARRAY_NORMAL] = normals
	arrays[Mesh.ARRAY_INDEX] = indices
	var result := ArrayMesh.new()
	result.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	return result

static func calculate_track_elevation(angle: float) -> float:
	# Two smooth, overlapping elevation waves create a gentle hill and compression without sharp grade changes.
	return TRACK_ELEVATION_MAJOR * sin(angle) + TRACK_ELEVATION_MINOR * sin(angle * 3.0)

static func calculate_track_elevation_slope(angle: float) -> float:
	return TRACK_ELEVATION_MAJOR * cos(angle) + TRACK_ELEVATION_MINOR * 3.0 * cos(angle * 3.0)

static func calculate_track_bank(angle: float) -> float:
	# A restrained 3-degree banking envelope supports the visual racing line without destabilizing arcade handling.
	return sin(angle * 2.0) * TRACK_BANK_AMPLITUDE

func _oval_point(angle: float) -> Vector3:
	return Vector3(TRACK_RADIUS_X * cos(angle), calculate_track_elevation(angle), TRACK_RADIUS_Z * sin(angle))

func _oval_tangent(angle: float) -> Vector3:
	return Vector3(-TRACK_RADIUS_X * sin(angle), calculate_track_elevation_slope(angle), TRACK_RADIUS_Z * cos(angle)).normalized()

func _oval_side(angle: float) -> Vector3:
	var tangent := _oval_tangent(angle)
	# Positive lateral offset and positive steering both mean the driver's left.
	# Rotate the horizontal left vector around the 3D tangent to form the banked road cross-section.
	var flat_side := Vector3(tangent.z, 0.0, -tangent.x).normalized()
	return flat_side.rotated(tangent, calculate_track_bank(angle)).normalized()

func _make_faceted_conifer_crown_mesh(base_radius: float, height: float, phase: float) -> ArrayMesh:
	# Asymmetric, layered boughs break the repeated traffic-cone silhouette.
	# A small deterministic radial wave gives every tier a natural faceted edge.
	var surface := SurfaceTool.new()
	surface.begin(Mesh.PRIMITIVE_TRIANGLES)
	var ring_heights: Array[float] = [-height * 0.5, -height * 0.12, height * 0.22, height * 0.5]
	var ring_radii: Array[float] = [base_radius * 0.76, base_radius, base_radius * 0.46, 0.0]
	var segments := 11
	for ring in range(ring_heights.size() - 1):
		for segment in range(segments):
			var next_segment := (segment + 1) % segments
			var angle0 := TAU * float(segment) / float(segments) + phase
			var angle1 := TAU * float(next_segment) / float(segments) + phase
			var wave0 := 1.0 + 0.13 * sin(float(segment) * 2.7 + phase + float(ring) * 1.3)
			var wave1 := 1.0 + 0.13 * sin(float(next_segment) * 2.7 + phase + float(ring) * 1.3)
			var lower0 := Vector3(cos(angle0) * ring_radii[ring] * wave0, ring_heights[ring], sin(angle0) * ring_radii[ring] * wave0)
			var lower1 := Vector3(cos(angle1) * ring_radii[ring] * wave1, ring_heights[ring], sin(angle1) * ring_radii[ring] * wave1)
			var upper0 := Vector3(cos(angle0) * ring_radii[ring + 1] * wave0, ring_heights[ring + 1], sin(angle0) * ring_radii[ring + 1] * wave0)
			var upper1 := Vector3(cos(angle1) * ring_radii[ring + 1] * wave1, ring_heights[ring + 1], sin(angle1) * ring_radii[ring + 1] * wave1)
			# Separate triangles preserve crisp low-poly facets under venue lighting.
			surface.add_vertex(lower0); surface.add_vertex(upper1); surface.add_vertex(lower1)
			surface.add_vertex(lower0); surface.add_vertex(upper0); surface.add_vertex(upper1)
	var bottom_center := Vector3(0.0, ring_heights[0], 0.0)
	for segment in range(segments):
		var next_segment := (segment + 1) % segments
		var angle0 := TAU * float(segment) / float(segments) + phase
		var angle1 := TAU * float(next_segment) / float(segments) + phase
		var edge0 := Vector3(cos(angle0) * ring_radii[0], ring_heights[0], sin(angle0) * ring_radii[0])
		var edge1 := Vector3(cos(angle1) * ring_radii[0], ring_heights[0], sin(angle1) * ring_radii[0])
		surface.add_vertex(bottom_center); surface.add_vertex(edge1); surface.add_vertex(edge0)
	surface.generate_normals()
	return surface.commit()

func _build_scenery() -> void:
	# Instanced low-poly trees keep scenery draw calls low on mobile.
	var trunk_mesh := CylinderMesh.new()
	trunk_mesh.top_radius = 0.24
	trunk_mesh.bottom_radius = 0.42
	trunk_mesh.height = 4.0
	trunk_mesh.radial_segments = 6

	# Layered tapered crowns replace the old round lollipop foliage with a
	# deliberate conifer silhouette while keeping the entire tree system instanced.
	var crown_mesh := _make_faceted_conifer_crown_mesh(2.25, 4.6, 1.0)
	var upper_crown_mesh := _make_faceted_conifer_crown_mesh(1.62, 3.2, 2.4)

	var tree_count := TRACK_SEGMENTS
	var trunks := MultiMesh.new()
	trunks.transform_format = MultiMesh.TRANSFORM_3D
	trunks.mesh = trunk_mesh
	trunks.instance_count = tree_count

	var crowns := MultiMesh.new()
	crowns.transform_format = MultiMesh.TRANSFORM_3D
	crowns.mesh = crown_mesh
	# Configure optional instance channels before allocating the instance buffer.
	crowns.use_colors = true
	crowns.instance_count = tree_count
	var upper_crowns := MultiMesh.new()
	upper_crowns.transform_format = MultiMesh.TRANSFORM_3D
	upper_crowns.mesh = upper_crown_mesh
	upper_crowns.use_colors = true
	upper_crowns.instance_count = tree_count
	var foliage_tones: Array[Color] = [
		Color(0.055, 0.25, 0.105),
		Color(0.075, 0.31, 0.13),
		Color(0.105, 0.34, 0.15),
		Color(0.065, 0.285, 0.17)
	]

	var instance_index := 0
	for index in range(0, TRACK_SEGMENTS, 2):
		var angle := TAU * float(index) / float(TRACK_SEGMENTS)
		for side_sign in [-1.0, 1.0]:
			var tree_position: Vector3 = _oval_point(angle) + _oval_side(angle) * side_sign * (ROAD_WIDTH * 0.5 + 22.0)
			var scale_factor := 1.0 + float((index + instance_index) % 3) * 0.08
			var trunk_transform := Transform3D(Basis().scaled(Vector3(scale_factor, scale_factor, scale_factor)), tree_position + Vector3.UP * 2.0)
			var crown_transform := Transform3D(Basis().scaled(Vector3(scale_factor, scale_factor, scale_factor)), tree_position + Vector3.UP * 5.0)
			var upper_crown_transform := Transform3D(Basis().scaled(Vector3(scale_factor * 0.78, scale_factor * 0.78, scale_factor * 0.78)), tree_position + Vector3.UP * 6.25)
			var foliage_tone := foliage_tones[(index + instance_index) % foliage_tones.size()]
			trunks.set_instance_transform(instance_index, trunk_transform)
			crowns.set_instance_transform(instance_index, crown_transform)
			crowns.set_instance_color(instance_index, foliage_tone)
			upper_crowns.set_instance_transform(instance_index, upper_crown_transform)
			upper_crowns.set_instance_color(instance_index, foliage_tone.lightened(0.08))
			instance_index += 1

	var trunk_instance := MultiMeshInstance3D.new()
	trunk_instance.name = "TreeTrunks"
	trunk_instance.multimesh = trunks
	trunk_instance.material_override = _material(Color(0.22, 0.12, 0.07), 0.95)
	add_child(trunk_instance)

	var foliage_material := _material(Color.WHITE, 0.92)
	foliage_material.vertex_color_use_as_albedo = true
	var crown_instance := MultiMeshInstance3D.new()
	crown_instance.name = "TreeCanopies"
	crown_instance.multimesh = crowns
	crown_instance.material_override = foliage_material
	add_child(crown_instance)
	var upper_crown_instance := MultiMeshInstance3D.new()
	upper_crown_instance.name = "TreeCanopyUpperLayers"
	upper_crown_instance.multimesh = upper_crowns
	upper_crown_instance.material_override = foliage_material
	add_child(upper_crown_instance)

func _make_faceted_mountain_ridge() -> ArrayMesh:
	# A low-poly ridge uses a broken, multi-peak crest instead of a cone.
	# Six profile stations create varied shoulders and saddles along its length.
	var crest_profile: Array[float] = [0.58, 0.82, 0.63, 1.0, 0.72, 0.91, 0.56]
	var surface := SurfaceTool.new()
	surface.begin(Mesh.PRIMITIVE_TRIANGLES)
	var half_length := 18.0
	var half_width := 17.0
	var peak_height := 25.0
	for index in range(crest_profile.size() - 1):
		var x0 := -half_length + 2.0 * half_length * float(index) / float(crest_profile.size() - 1)
		var x1 := -half_length + 2.0 * half_length * float(index + 1) / float(crest_profile.size() - 1)
		var y0 := crest_profile[index] * peak_height
		var y1 := crest_profile[index + 1] * peak_height
		var left0 := Vector3(x0, 0.0, -half_width)
		var left1 := Vector3(x1, 0.0, -half_width)
		var crest0 := Vector3(x0, y0, 0.0)
		var crest1 := Vector3(x1, y1, 0.0)
		var right0 := Vector3(x0, 0.0, half_width)
		var right1 := Vector3(x1, 0.0, half_width)
		# Left-facing and right-facing slopes are separately wound for outward normals.
		surface.add_vertex(left0); surface.add_vertex(crest1); surface.add_vertex(left1)
		surface.add_vertex(left0); surface.add_vertex(crest0); surface.add_vertex(crest1)
		surface.add_vertex(crest0); surface.add_vertex(right1); surface.add_vertex(crest1)
		surface.add_vertex(crest0); surface.add_vertex(right0); surface.add_vertex(right1)
	var first_left := Vector3(-half_length, 0.0, -half_width)
	var first_crest := Vector3(-half_length, crest_profile[0] * peak_height, 0.0)
	var first_right := Vector3(-half_length, 0.0, half_width)
	var last_x := half_length
	var last_left := Vector3(last_x, 0.0, -half_width)
	var last_crest := Vector3(last_x, crest_profile.back() * peak_height, 0.0)
	var last_right := Vector3(last_x, 0.0, half_width)
	surface.add_vertex(first_left); surface.add_vertex(first_right); surface.add_vertex(first_crest)
	surface.add_vertex(last_left); surface.add_vertex(last_crest); surface.add_vertex(last_right)
	surface.generate_normals()
	return surface.commit()

func _build_distant_landscape() -> void:
	# Layered low-poly ridges give the circuit a varied, natural night horizon.
	var mountain_mesh := _make_faceted_mountain_ridge()
	var mountain_instances := MultiMesh.new()
	mountain_instances.transform_format = MultiMesh.TRANSFORM_3D
	mountain_instances.use_colors = true
	mountain_instances.mesh = mountain_mesh
	mountain_instances.instance_count = 24
	var mountain_colors: Array[Color] = [
		Color(0.09, 0.13, 0.17), Color(0.11, 0.15, 0.19),
		Color(0.13, 0.17, 0.21), Color(0.075, 0.115, 0.16)
	]
	for index in range(24):
		var angle := TAU * float(index) / 24.0
		var height_scale := 0.72 + float((index * 7) % 9) * 0.075
		var width_scale := 0.78 + float((index * 5) % 6) * 0.09
		var mountain_position := Vector3(cos(angle) * 258.0, -0.5, sin(angle) * 258.0)
		var mountain_basis := Basis(Vector3.UP, angle * 0.37 + float(index % 3) * 0.19).scaled(Vector3(width_scale, height_scale, width_scale))
		mountain_instances.set_instance_transform(index, Transform3D(mountain_basis, mountain_position))
		mountain_instances.set_instance_color(index, mountain_colors[index % mountain_colors.size()])
	var mountains := MultiMeshInstance3D.new()
	mountains.name = "DistantMountainRing"
	mountains.multimesh = mountain_instances
	var mountain_material := _material(Color.WHITE, 1.0)
	mountain_material.vertex_color_use_as_albedo = true
	mountains.material_override = mountain_material
	add_child(mountains)

	# Slim paired circuit light poles add scale and recognizable race-venue detail.
	var pole_mesh := CylinderMesh.new()
	pole_mesh.top_radius = 0.09
	pole_mesh.bottom_radius = 0.16
	pole_mesh.height = 12.0
	pole_mesh.radial_segments = 6
	var pole_instances := MultiMesh.new()
	pole_instances.transform_format = MultiMesh.TRANSFORM_3D
	pole_instances.mesh = pole_mesh
	pole_instances.instance_count = 16
	var fixture_mesh := BoxMesh.new()
	fixture_mesh.size = Vector3(1.8, 0.28, 0.62)
	var fixture_instances := MultiMesh.new()
	fixture_instances.transform_format = MultiMesh.TRANSFORM_3D
	fixture_instances.mesh = fixture_mesh
	fixture_instances.instance_count = 16
	for index in range(8):
		var angle := TAU * float(index) / 8.0
		for side_index in range(2):
			var instance_index := index * 2 + side_index
			var side_sign := -1.0 if side_index == 0 else 1.0
			var pole_position := _oval_point(angle) + _oval_side(angle) * side_sign * (ROAD_WIDTH * 0.5 + 13.0)
			pole_instances.set_instance_transform(instance_index, Transform3D(Basis(), pole_position + Vector3.UP * 6.0))
			fixture_instances.set_instance_transform(instance_index, Transform3D(Basis(), pole_position + Vector3.UP * 12.0))
	var poles := MultiMeshInstance3D.new()
	poles.name = "CircuitLightPoles"
	poles.multimesh = pole_instances
	poles.material_override = _material(Color(0.24, 0.29, 0.34), 0.48)
	add_child(poles)
	var fixtures := MultiMeshInstance3D.new()
	fixtures.name = "CircuitLightFixtures"
	fixtures.multimesh = fixture_instances
	var fixture_material := _material(Color(0.7, 0.82, 1.0), 0.28)
	fixture_material.emission_enabled = true
	fixture_material.emission = Color(0.32, 0.48, 0.72)
	fixture_material.emission_energy_multiplier = 0.7
	fixtures.material_override = fixture_material
	add_child(fixtures)


func _build_city_skyline() -> void:
	# Original illuminated skyline: high-rise silhouettes and thousands of batched
	# emissive windows create a dense night-race backdrop without per-window nodes.
	var building_mesh := BoxMesh.new()
	building_mesh.size = Vector3(1.0, 1.0, 1.0)
	var building_batch := MultiMesh.new()
	building_batch.transform_format = MultiMesh.TRANSFORM_3D
	building_batch.use_colors = true
	building_batch.mesh = building_mesh
	const BUILDING_COUNT := 42
	building_batch.instance_count = BUILDING_COUNT
	var building_palette: Array[Color] = [
		Color(0.075, 0.09, 0.13), Color(0.095, 0.11, 0.15),
		Color(0.12, 0.13, 0.17), Color(0.065, 0.08, 0.12)
	]
	var window_mesh := BoxMesh.new()
	window_mesh.size = Vector3(1.02, 1.12, 0.09)
	var warm_transforms: Array[Transform3D] = []
	var cool_transforms: Array[Transform3D] = []
	var minimum_window_height := INF
	var maximum_window_height := -INF
	var architectural_transforms: Array[Transform3D] = []
	var architectural_colors: Array[Color] = []
	for index in range(BUILDING_COUNT):
		var angle := TAU * float(index) / float(BUILDING_COUNT)
		var radius := 224.0 + float((index * 13) % 7) * 8.0
		var width := 10.0 + float((index * 7) % 5) * 2.4
		var depth := 9.0 + float((index * 11) % 4) * 2.0
		var height := 22.0 + float((index * 17) % 13) * 2.5
		var center := Vector3(cos(angle) * radius, height * 0.5 - 0.5, sin(angle) * radius)
		var facing := Basis(Vector3.UP, PI * 0.5 - angle)
		var building_basis := facing.scaled(Vector3(width, height, depth))
		building_batch.set_instance_transform(index, Transform3D(building_basis, center))
		building_batch.set_instance_color(index, building_palette[index % building_palette.size()])
		# Roof caps, facade fins and sparse aerial beacons break up the repeated box silhouettes.
		var roof_position := center + Vector3.UP * (height * 0.5 + 0.34)
		architectural_transforms.append(Transform3D(facing.scaled(Vector3(width * 1.08, 0.68, depth * 1.08)), roof_position))
		architectural_colors.append(Color(0.16, 0.22, 0.31))
		for fin_side in [-1.0, 1.0]:
			var fin_local := Vector3(fin_side * width * 0.43, 0.0, -depth * 0.5 - 0.11)
			var fin_position := center + facing * fin_local
			architectural_transforms.append(Transform3D(facing.scaled(Vector3(0.2, height * 0.94, 0.16)), fin_position))
			architectural_colors.append(Color(0.12, 0.34, 0.48))
		if index % 3 == 0:
			var beacon_height := maxf(height * 0.2, 4.0)
			var beacon_position := center + Vector3.UP * (height * 0.5 + beacon_height * 0.5 + 0.55)
			architectural_transforms.append(Transform3D(facing.scaled(Vector3(0.16, beacon_height, 0.16)), beacon_position))
			architectural_colors.append(Color(0.95, 0.58, 0.24))
		var floors := int(height / 2.6)
		# Fine facade articulation turns the skyline from plain boxes into readable
		# glass-and-steel towers. Horizontal spandrels and vertical mullions share
		# the existing architecture MultiMesh, adding no per-window scene nodes.
		for floor_index in range(floors + 1):
			var band_y := 1.05 + float(floor_index) * 2.6
			var band_position := center + facing * Vector3(0.0, band_y, -depth * 0.5 - 0.13)
			architectural_transforms.append(Transform3D(facing.scaled(Vector3(width * 0.94, 0.12, 0.18)), band_position))
			architectural_colors.append(Color(0.075, 0.12, 0.17))
		for mullion_index in range(5):
			var mullion_x := (float(mullion_index) - 2.0) * width * 0.22
			var mullion_position := center + facing * Vector3(mullion_x, 0.0, -depth * 0.5 - 0.14)
			architectural_transforms.append(Transform3D(facing.scaled(Vector3(0.105, height * 0.91, 0.16)), mullion_position))
			architectural_colors.append(Color(0.11, 0.17, 0.23))
		for floor_index in range(floors):
			var window_y := 1.7 + float(floor_index) * 2.45
			for column_index in range(3):
				if (index * 17 + floor_index * 5 + column_index * 3) % 5 == 0:
					continue
				# Front facade: three vertical bays of recessed illuminated glazing.
				var front_local := Vector3((float(column_index) - 1.0) * width * 0.27, 0.0, -depth * 0.5 - 0.06)
				var front_position := center + facing * Vector3(front_local.x, window_y - center.y, front_local.z)
				var front_transform := Transform3D(facing, front_position)
				# Wrap the same floor grid around both side elevations. The rotated
				# window basis keeps each pane flush with the side wall, not floating.
				var side_basis := facing * Basis(Vector3.UP, PI * 0.5)
				for side_sign in [-1.0, 1.0]:
					var side_local := Vector3(side_sign * (width * 0.5 + 0.055), window_y - center.y, (float(column_index) - 1.0) * depth * 0.27)
					var side_position := center + facing * side_local
					var side_transform := Transform3D(side_basis, side_position)
					var side_key := index + floor_index + column_index + int(side_sign)
					if side_key % 4 == 0:
						cool_transforms.append(side_transform)
					else:
						warm_transforms.append(side_transform)
				minimum_window_height = minf(minimum_window_height, window_y)
				maximum_window_height = maxf(maximum_window_height, window_y)
				if (index + floor_index + column_index) % 4 == 0:
					cool_transforms.append(front_transform)
				else:
					warm_transforms.append(front_transform)
		# Side mullions and floor spandrels continue the steel rhythm around the tower.
		for side_sign in [-1.0, 1.0]:
			var side_basis := facing * Basis(Vector3.UP, PI * 0.5)
			for mullion_index in range(5):
				var local_z := (float(mullion_index) - 2.0) * depth * 0.22
				var mullion_position := center + facing * Vector3(side_sign * (width * 0.5 + 0.12), 0.0, local_z)
				architectural_transforms.append(Transform3D(side_basis.scaled(Vector3(0.105, height * 0.91, 0.16)), mullion_position))
				architectural_colors.append(Color(0.11, 0.17, 0.23))
			for floor_index in range(floors + 1):
				var band_position := center + facing * Vector3(side_sign * (width * 0.5 + 0.12), 1.05 + float(floor_index) * 2.6 - center.y, 0.0)
				architectural_transforms.append(Transform3D(side_basis.scaled(Vector3(depth * 0.94, 0.12, 0.18)), band_position))
				architectural_colors.append(Color(0.075, 0.12, 0.17))
	var facade_material := _material(Color.WHITE, 0.82)
	facade_material.vertex_color_use_as_albedo = true
	var buildings := MultiMeshInstance3D.new()
	buildings.name = "ASTRIONCityBuildings"
	buildings.multimesh = building_batch
	buildings.material_override = facade_material
	add_child(buildings)

	var architecture_mesh := BoxMesh.new()
	var architecture_batch := MultiMesh.new()
	architecture_batch.transform_format = MultiMesh.TRANSFORM_3D
	architecture_batch.use_colors = true
	architecture_batch.mesh = architecture_mesh
	architecture_batch.instance_count = architectural_transforms.size()
	for index in range(architectural_transforms.size()):
		architecture_batch.set_instance_transform(index, architectural_transforms[index])
		architecture_batch.set_instance_color(index, architectural_colors[index])
	var architecture_material := _material(Color.WHITE, 0.38)
	architecture_material.metallic = 0.52
	architecture_material.vertex_color_use_as_albedo = true
	var architecture := MultiMeshInstance3D.new()
	architecture.name = "ASTRIONCityArchitectureDetails"
	architecture.multimesh = architecture_batch
	architecture.material_override = architecture_material
	add_child(architecture)

	var warm_batch := MultiMesh.new()
	warm_batch.transform_format = MultiMesh.TRANSFORM_3D
	warm_batch.mesh = window_mesh
	warm_batch.instance_count = warm_transforms.size()
	for index in range(warm_transforms.size()):
		warm_batch.set_instance_transform(index, warm_transforms[index])
	var warm_material := StandardMaterial3D.new()
	warm_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	warm_material.albedo_color = Color(1.0, 0.67, 0.29)
	warm_material.emission_enabled = true
	warm_material.emission = Color(1.0, 0.48, 0.13)
	warm_material.emission_energy_multiplier = 4.2
	var warm_windows := MultiMeshInstance3D.new()
	warm_windows.name = "CityWindowsWarm"
	warm_windows.multimesh = warm_batch
	warm_windows.material_override = warm_material
	warm_windows.set_meta("minimum_window_height", minimum_window_height)
	warm_windows.set_meta("maximum_window_height", maximum_window_height)
	add_child(warm_windows)

	var cool_batch := MultiMesh.new()
	cool_batch.transform_format = MultiMesh.TRANSFORM_3D
	cool_batch.mesh = window_mesh
	cool_batch.instance_count = cool_transforms.size()
	for index in range(cool_transforms.size()):
		cool_batch.set_instance_transform(index, cool_transforms[index])
	var cool_material := StandardMaterial3D.new()
	cool_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	cool_material.albedo_color = Color(0.18, 0.68, 1.0)
	cool_material.emission_enabled = true
	cool_material.emission = Color(0.035, 0.34, 1.0)
	cool_material.emission_energy_multiplier = 3.8
	var cool_windows := MultiMeshInstance3D.new()
	cool_windows.name = "CityWindowsCool"
	cool_windows.multimesh = cool_batch
	cool_windows.material_override = cool_material
	add_child(cool_windows)


func _build_track_lighting() -> void:
	# Four broad, shadowless pools of practical circuit light illuminate the
	# racing surface. Emissive fixtures remain visible between the light pools.
	var lighting := Node3D.new()
	lighting.name = "ASTRIONTrackLighting"
	add_child(lighting)
	for index in range(8):
		var angle := TAU * float(index) / 8.0
		var light := OmniLight3D.new()
		light.name = "CircuitFloodlight" + str(index + 1)
		light.position = _oval_point(angle) + Vector3.UP * 10.5
		light.light_color = Color(0.72, 0.82, 1.0)
		light.light_energy = 5.5
		light.omni_range = 70.0
		light.omni_attenuation = 1.25
		light.shadow_enabled = false
		lighting.add_child(light)


func _build_circuit_reflection_probe() -> void:
	# One low-resolution, one-shot cubemap gives metallic bodywork environment reflections.
	var probe := ReflectionProbe.new()
	probe.name = "ASTRIONCircuitReflectionProbe"
	probe.position = Vector3(0.0, 10.0, 0.0)
	probe.size = Vector3(300.0, 64.0, 400.0)
	probe.mesh_lod_threshold = 1.5
	probe.max_distance = 260.0
	probe.update_mode = ReflectionProbe.UPDATE_ONCE
	probe.box_projection = true
	probe.enable_shadows = false
	add_child(probe)

func _build_venue() -> void:
	# A compact pit complex and grandstand turn the empty oval into a recognisable
	# race venue. Repeated seats are batched into one MultiMesh for mobile efficiency.
	var building := Node3D.new()
	building.name = "ASTRIONPitComplex"
	building.position = Vector3(0.0, 0.0, -190.0)
	add_child(building)

	# Dedicated pit lane parallels the start straight, separated from the racing surface.
	var pit_lane := Node3D.new()
	pit_lane.name = "ASTRIONPitLane"
	pit_lane.position = Vector3(0.0, 0.0, -174.5)
	add_child(pit_lane)
	var lane_surface := MeshInstance3D.new()
	var lane_surface_mesh := BoxMesh.new()
	lane_surface_mesh.size = Vector3(104.0, 0.08, 6.0)
	lane_surface.mesh = lane_surface_mesh
	lane_surface.position.y = 0.02
	lane_surface.material_override = _material(Color(0.105, 0.12, 0.145), 0.82)
	pit_lane.add_child(lane_surface)
	var pit_edge_material := _material(Color(0.96, 0.72, 0.12), 0.62)
	for edge_z in [-2.88, 2.88]:
		var edge_line := MeshInstance3D.new()
		var edge_mesh := BoxMesh.new()
		edge_mesh.size = Vector3(104.0, 0.045, 0.24)
		edge_line.mesh = edge_mesh
		edge_line.position = Vector3(0.0, 0.085, edge_z)
		edge_line.material_override = pit_edge_material
		pit_lane.add_child(edge_line)
	var pit_sign := Label3D.new()
	pit_sign.name = "PitLaneSign"
	pit_sign.text = "PIT LANE  •  60"
	pit_sign.font_size = 22
	pit_sign.pixel_size = 0.012
	pit_sign.modulate = Color(1.0, 0.82, 0.28)
	pit_sign.outline_size = 5
	pit_sign.outline_modulate = Color(0.035, 0.045, 0.06)
	pit_sign.position = Vector3(-39.0, 0.24, 0.0)
	pit_sign.rotation.x = -PI * 0.5
	pit_lane.add_child(pit_sign)

	var structure_material := _material(Color(0.025, 0.04, 0.065), 0.42)
	structure_material.metallic = 0.48
	var roof_material := _material(Color(0.075, 0.095, 0.12), 0.34)
	roof_material.metallic = 0.62
	var glass_material := _material(Color(0.045, 0.16, 0.23), 0.18)
	glass_material.metallic = 0.42
	var accent_material := _material(Color(0.025, 0.48, 0.88), 0.26)
	accent_material.emission_enabled = true
	accent_material.emission = Color(0.015, 0.16, 0.48)
	accent_material.emission_energy_multiplier = 1.1

	var shell := MeshInstance3D.new()
	var shell_mesh := BoxMesh.new()
	shell_mesh.size = Vector3(72.0, 10.0, 14.0)
	shell.mesh = shell_mesh
	shell.position = Vector3(0.0, 5.0, 0.0)
	shell.material_override = structure_material
	building.add_child(shell)

	var roof := MeshInstance3D.new()
	var roof_mesh := BoxMesh.new()
	roof_mesh.size = Vector3(76.0, 0.9, 17.0)
	roof.mesh = roof_mesh
	roof.position = Vector3(0.0, 10.35, 0.0)
	roof.material_override = roof_material
	building.add_child(roof)

	var window_band := MeshInstance3D.new()
	var window_mesh := BoxMesh.new()
	window_mesh.size = Vector3(68.0, 2.6, 0.18)
	window_band.mesh = window_mesh
	window_band.position = Vector3(0.0, 7.0, 7.08)
	window_band.material_override = glass_material
	building.add_child(window_band)

	var fascia := MeshInstance3D.new()
	var fascia_mesh := BoxMesh.new()
	fascia_mesh.size = Vector3(74.0, 0.42, 0.28)
	fascia.mesh = fascia_mesh
	fascia.position = Vector3(0.0, 9.45, 7.18)
	fascia.material_override = accent_material
	building.add_child(fascia)

	var venue_sign := Label3D.new()
	venue_sign.name = "VenueBranding"
	venue_sign.text = "ASTRION MOTORSPORT"
	venue_sign.font_size = 32
	venue_sign.pixel_size = 0.018
	venue_sign.modulate = Color(0.82, 0.93, 1.0)
	venue_sign.outline_size = 6
	venue_sign.outline_modulate = Color(0.015, 0.035, 0.065)
	venue_sign.position = Vector3(0.0, 8.55, 7.32)
	building.add_child(venue_sign)

	var garage_material := _material(Color(0.11, 0.14, 0.18), 0.62)
	for index in range(8):
		var garage := MeshInstance3D.new()
		var garage_mesh := BoxMesh.new()
		garage_mesh.size = Vector3(7.1, 4.2, 0.12)
		garage.mesh = garage_mesh
		garage.position = Vector3(-30.5 + float(index) * 8.7, 2.35, 7.12)
		garage.material_override = garage_material
		building.add_child(garage)
		var header := MeshInstance3D.new()
		var header_mesh := BoxMesh.new()
		header_mesh.size = Vector3(7.1, 0.16, 0.18)
		header.mesh = header_mesh
		header.position = Vector3(-30.5 + float(index) * 8.7, 4.55, 7.22)
		header.material_override = accent_material
		building.add_child(header)

	# Twin overhead LED strips and numbered bay markers make the pit building
	# legible at race speed. Geometry is batched; emissive surfaces avoid extra
	# dynamic lights and keep the mobile rendering cost predictable.
	var garage_light_material := _material(Color(0.66, 0.84, 1.0), 0.24)
	garage_light_material.emission_enabled = true
	garage_light_material.emission = Color(0.38, 0.68, 1.0)
	garage_light_material.emission_energy_multiplier = 2.4
	var garage_light_mesh := BoxMesh.new()
	garage_light_mesh.size = Vector3(5.8, 0.055, 0.22)
	var garage_light_batch := MultiMesh.new()
	garage_light_batch.transform_format = MultiMesh.TRANSFORM_3D
	garage_light_batch.mesh = garage_light_mesh
	garage_light_batch.instance_count = 16
	for bay_index in range(8):
		for strip_index in range(2):
			var strip_z := 2.1 + float(strip_index) * 2.8
			var strip_position := Vector3(-30.5 + float(bay_index) * 8.7, 9.78, strip_z)
			garage_light_batch.set_instance_transform(bay_index * 2 + strip_index, Transform3D(Basis(), strip_position))
	var garage_lights := MultiMeshInstance3D.new()
	garage_lights.name = "ASTRIONPitGarageLEDStrips"
	garage_lights.multimesh = garage_light_batch
	garage_lights.material_override = garage_light_material
	building.add_child(garage_lights)

	for bay_index in range(8):
		var bay_number := Label3D.new()
		bay_number.name = "PitGarageBayNumber" + str(bay_index + 1)
		bay_number.text = "%02d" % (bay_index + 1)
		bay_number.font_size = 34
		bay_number.pixel_size = 0.012
		bay_number.modulate = Color(0.55, 0.78, 1.0)
		bay_number.outline_size = 5
		bay_number.outline_modulate = Color(0.015, 0.035, 0.065)
		bay_number.position = Vector3(-30.5 + float(bay_index) * 8.7, 5.05, 7.34)
		building.add_child(bay_number)

	# Elevated grandstand with tiered seating, a cantilevered canopy and batched seats.
	var stand := Node3D.new()
	stand.name = "ASTRIONGrandstand"
	stand.position = Vector3(54.0, 0.0, -195.0)
	add_child(stand)

	var stand_base := MeshInstance3D.new()
	var base_mesh := BoxMesh.new()
	base_mesh.size = Vector3(66.0, 1.2, 15.0)
	stand_base.mesh = base_mesh
	stand_base.position = Vector3(0.0, 3.0, 0.0)
	stand_base.material_override = structure_material
	stand.add_child(stand_base)

	var step_material := _material(Color(0.16, 0.19, 0.23), 0.86)
	var seat_material := _material(Color.WHITE, 0.7)
	seat_material.vertex_color_use_as_albedo = true
	var seat_mesh := BoxMesh.new()
	seat_mesh.size = Vector3(0.72, 0.42, 0.48)
	var seat_batch := MultiMesh.new()
	seat_batch.transform_format = MultiMesh.TRANSFORM_3D
	seat_batch.use_colors = true
	seat_batch.mesh = seat_mesh
	seat_batch.instance_count = 12 * 42
	var seat_colors: Array[Color] = [
		Color(0.025, 0.38, 0.72), Color(0.08, 0.11, 0.16),
		Color(0.72, 0.78, 0.84), Color(0.025, 0.48, 0.82)
	]
	var seat_index := 0
	for row_index in range(12):
		for column_index in range(42):
			var x := -30.0 + float(column_index) * 1.46
			var z := -5.8 + float(row_index) * 1.05
			var y := 4.0 + float(row_index) * 0.55
			seat_batch.set_instance_transform(seat_index, Transform3D(Basis(), Vector3(x, y, z)))
			seat_batch.set_instance_color(seat_index, seat_colors[(column_index * 3 + row_index * 5) % seat_colors.size()])
			seat_index += 1

	var seats := MultiMeshInstance3D.new()
	seats.name = "GrandstandSeats"
	seats.multimesh = seat_batch
	seats.material_override = seat_material
	stand.add_child(seats)

	for row_index in range(12):
		var step := MeshInstance3D.new()
		var step_mesh := BoxMesh.new()
		step_mesh.size = Vector3(65.0, 0.22, 1.08)
		step.mesh = step_mesh
		step.position = Vector3(0.0, 3.65 + float(row_index) * 0.55, -6.0 + float(row_index) * 1.05)
		step.material_override = step_material
		stand.add_child(step)

	var canopy := MeshInstance3D.new()
	var canopy_mesh := BoxMesh.new()
	canopy_mesh.size = Vector3(70.0, 0.8, 18.0)
	canopy.mesh = canopy_mesh
	canopy.position = Vector3(0.0, 12.0, 0.0)
	canopy.material_override = roof_material
	stand.add_child(canopy)

	var canopy_edge := MeshInstance3D.new()
	var edge_mesh := BoxMesh.new()
	edge_mesh.size = Vector3(70.0, 0.32, 0.3)
	canopy_edge.mesh = edge_mesh
	canopy_edge.position = Vector3(0.0, 11.55, 9.0)
	canopy_edge.material_override = accent_material
	stand.add_child(canopy_edge)

func _build_start_arch() -> void:
	var arch := Node3D.new()
	arch.name = "ASTRIONStartFinishArch"
	arch.position = Vector3(0.0, 0.0, -TRACK_RADIUS_Z)
	add_child(arch)
	var pillar_material := _material(Color(0.025, 0.045, 0.075), 0.32)
	pillar_material.metallic = 0.55
	var accent_material := _material(Color(0.04, 0.55, 0.95), 0.24)
	accent_material.metallic = 0.35
	accent_material.emission_enabled = true
	accent_material.emission = Color(0.02, 0.22, 0.8)
	accent_material.emission_energy_multiplier = 1.4
	for x in [-11.0, 11.0]:
		var pillar := MeshInstance3D.new()
		var pillar_mesh := BoxMesh.new()
		pillar_mesh.size = Vector3(1.0, 8.0, 0.9)
		pillar.mesh = pillar_mesh
		pillar.position = Vector3(0.0, 4.0, x)
		pillar.material_override = pillar_material
		arch.add_child(pillar)
		var accent := MeshInstance3D.new()
		var accent_mesh := BoxMesh.new()
		accent_mesh.size = Vector3(1.08, 7.4, 0.12)
		accent.mesh = accent_mesh
		accent.position = Vector3(0.0, 4.0, x - signf(x) * 0.48)
		accent.material_override = accent_material
		arch.add_child(accent)
	var beam := MeshInstance3D.new()
	var beam_mesh := BoxMesh.new()
	beam_mesh.size = Vector3(1.2, 1.0, 23.0)
	beam.mesh = beam_mesh
	beam.position = Vector3(0.0, 8.0, 0.0)
	beam.material_override = pillar_material
	arch.add_child(beam)
	var sign := MeshInstance3D.new()
	var sign_mesh := BoxMesh.new()
	sign_mesh.size = Vector3(0.12, 0.58, 11.0)
	sign.mesh = sign_mesh
	sign.position = Vector3(-0.68, 8.0, 0.0)
	sign.material_override = accent_material
	arch.add_child(sign)

	start_light_red_material = _material(Color(1.0, 0.035, 0.025), 0.18)
	start_light_red_material.emission_enabled = true
	start_light_red_material.emission = Color(1.0, 0.015, 0.008)
	start_light_red_material.emission_energy_multiplier = 3.2
	start_light_green_material = _material(Color(0.04, 1.0, 0.28), 0.18)
	start_light_green_material.emission_enabled = true
	start_light_green_material.emission = Color(0.02, 1.0, 0.16)
	start_light_green_material.emission_energy_multiplier = 3.2
	for light_index in range(5):
		var start_light := MeshInstance3D.new()
		start_light.name = "RaceStartLight%02d" % light_index
		var light_mesh := SphereMesh.new()
		light_mesh.radius = 0.27
		light_mesh.height = 0.54
		start_light.mesh = light_mesh
		start_light.position = Vector3(0.0, 8.82, -4.0 + float(light_index) * 2.0)
		start_light.material_override = start_light_red_material
		arch.add_child(start_light)
		start_light_meshes.append(start_light)

	var arch_title := Label3D.new()
	arch_title.name = "StartFinishBranding"
	arch_title.text = "ASTRION  •  RACING"
	arch_title.font_size = 34
	arch_title.pixel_size = 0.014
	arch_title.modulate = Color(0.9, 0.97, 1.0)
	arch_title.outline_size = 7
	arch_title.outline_modulate = Color(0.01, 0.025, 0.05)
	# Keep the fascia branding inside the chase camera safe area.
	arch_title.position = Vector3(-0.78, 7.15, 0.0)
	arch_title.rotation.y = -PI * 0.5
	arch.add_child(arch_title)



func _load_spectral_vehicle() -> Node3D:
	# The CC0 GLB is stored as six local base64 resource chunks to keep each
	# Git blob upload manageable; this reconstructs it offline with no network.
	var encoded_glb := ""
	for part_index in range(6):
		var part_path := "res://assets/vehicles/spectral_gt_rs_game_ready.part%02d.b64" % (part_index + 1)
		var part_text := FileAccess.get_file_as_string(part_path)
		if part_text.is_empty():
			push_warning("ASTRION hero vehicle data chunk missing: " + part_path)
			return null
		encoded_glb += part_text
	var glb_bytes := Marshalls.base64_to_raw(encoded_glb)
	if glb_bytes.is_empty():
		push_warning("ASTRION hero vehicle data could not be decoded.")
		return null
	var document := GLTFDocument.new()
	var state := GLTFState.new()
	var parse_error := document.append_from_buffer(glb_bytes, "res://assets/vehicles/", state)
	if parse_error != OK:
		push_warning("ASTRION hero vehicle GLB import failed: " + error_string(parse_error))
		return null
	return document.generate_scene(state) as Node3D

func _tune_spectral_paint_materials(model: Node3D) -> void:
	# The source car uses near-black blue PBR factors that lose their body shape
	# under a night camera. Lift only its two blue paint families; preserve glass,
	# carbon, rubber, brake and emissive materials unchanged.
	for node in model.find_children("*", "MeshInstance3D", true, false):
		var mesh_instance := node as MeshInstance3D
		if mesh_instance.mesh == null:
			continue
		for surface_index in range(mesh_instance.mesh.get_surface_count()):
			var source_material := mesh_instance.get_active_material(surface_index)
			if not source_material is StandardMaterial3D:
				continue
			var source_standard := source_material as StandardMaterial3D
			var material_name := source_standard.resource_name
			if material_name not in ["Spectral Blue — Clearcoat", "Midnight Blue — Shadow Panels", "Smoked Smart Glass", "Burgundy Performance Leather"]:
				continue
			var tuned := source_standard.duplicate() as StandardMaterial3D
			match material_name:
				"Spectral Blue — Clearcoat":
					tuned.albedo_color = Color(0.055, 0.24, 0.62, source_standard.albedo_color.a)
					tuned.metallic = 0.72
					tuned.roughness = 0.23
					tuned.clearcoat_enabled = true
					tuned.clearcoat = 0.9
					tuned.clearcoat_roughness = 0.16
				"Midnight Blue — Shadow Panels":
					tuned.albedo_color = Color(0.018, 0.055, 0.15, source_standard.albedo_color.a)
					tuned.metallic = 0.58
					tuned.roughness = 0.29
				"Smoked Smart Glass":
					# Darken the panoramic glazing so the cockpit reads as a sealed
					# performance-car cabin instead of exposing bright seat shapes.
					tuned.albedo_color = Color(0.002, 0.006, 0.014, source_standard.albedo_color.a)
					tuned.metallic = 0.42
					tuned.roughness = 0.16
					tuned.clearcoat_enabled = true
					tuned.clearcoat = 0.95
					tuned.clearcoat_roughness = 0.08
				"Burgundy Performance Leather":
					# Keep the cockpit upholstery detailed but visually subordinate
					# beneath the dark panoramic roof glass.
					tuned.albedo_color = Color(0.035, 0.008, 0.012, source_standard.albedo_color.a)
					tuned.roughness = 0.72
			mesh_instance.set_surface_override_material(surface_index, tuned)

func _configure_spectral_vehicle_wheels(model: Node3D) -> void:
	_group_spectral_wheel(model, "FrontLeftWheelPivot", "Front_Left_", true)
	_group_spectral_wheel(model, "FrontRightWheelPivot", "Front_Right_", true)
	_group_spectral_wheel(model, "RearLeftWheelPivot", "Rear_Left_", false)
	_group_spectral_wheel(model, "RearRightWheelPivot", "Rear_Right_", false)

func _group_spectral_wheel(model: Node3D, pivot_name: String, prefix: String, is_front: bool) -> void:
	var tire := model.find_child(prefix + "Tire", true, false) as Node3D
	if tire == null:
		push_warning("ASTRION hero vehicle wheel component missing: " + prefix)
		return
	var pivot := Node3D.new()
	pivot.name = pivot_name
	pivot.position = tire.position
	model.add_child(pivot)
	var component_suffixes: Array[String] = [
		"Tire", "Sidewall_Bead", "Brake_Disc", "Brake_Hat", "Brake_Caliper",
		"Rim_Base", "Spoke_1", "Spoke_2", "Spoke_3", "Spoke_4", "Spoke_5", "Spoke_6",
		"Hub", "Hub_Cap", "Tire_Block_1", "Tire_Block_2", "Tire_Block_3", "Tire_Block_4"
	]
	for suffix in component_suffixes:
		var component := model.find_child(prefix + suffix, true, false) as Node3D
		if component != null:
			component.reparent(pivot, true)
	player_wheel_spin_pivots.append(pivot)
	if is_front:
		player_front_wheel_pivots.append(pivot)

func _build_drift_smoke() -> void:
	# Two bounded GPU emitters keep drift feedback inexpensive on the mobile renderer.
	var smoke_material := StandardMaterial3D.new()
	smoke_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	smoke_material.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	smoke_material.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	smoke_material.albedo_color = Color(0.62, 0.7, 0.8, 0.32)
	var smoke_quad := QuadMesh.new()
	smoke_quad.size = Vector2(0.46, 0.46)
	smoke_quad.material = smoke_material
	for x in [-0.94, 0.94]:
		var smoke := GPUParticles3D.new()
		smoke.name = "ASTRIONRearTireSmoke"
		smoke.position = Vector3(x, 0.08, 1.32)
		smoke.amount = 12
		smoke.lifetime = 0.58
		smoke.explosiveness = 0.0
		smoke.randomness = 0.62
		smoke.emitting = false
		var process_material := ParticleProcessMaterial.new()
		process_material.direction = Vector3(0.0, 0.28, 1.0)
		process_material.spread = 24.0
		process_material.gravity = Vector3(0.0, 0.42, 0.0)
		process_material.initial_velocity_min = 0.45
		process_material.initial_velocity_max = 1.35
		process_material.scale_min = 0.18
		process_material.scale_max = 0.42
		process_material.color = Color(0.62, 0.7, 0.8, 0.32)
		smoke.process_material = process_material
		smoke.draw_pass_1 = smoke_quad
		car.add_child(smoke)
		tire_smoke_emitters.append(smoke)

func _build_wet_tire_spray() -> void:
	# Two small GPU emitters add localized water spray only when the tires cross puddles.
	var spray_material := StandardMaterial3D.new()
	spray_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	spray_material.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	spray_material.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	spray_material.albedo_color = Color(0.36, 0.72, 0.94, 0.34)
	var spray_quad := QuadMesh.new()
	spray_quad.size = Vector2(0.14, 0.14)
	spray_quad.material = spray_material
	for x in [-0.94, 0.94]:
		var spray := GPUParticles3D.new()
		spray.name = "ASTRIONRearTireWaterSpray"
		spray.position = Vector3(x, 0.1, 1.32)
		spray.amount = 10
		spray.lifetime = 0.34
		spray.explosiveness = 0.0
		spray.randomness = 0.48
		spray.emitting = false
		var process_material := ParticleProcessMaterial.new()
		process_material.direction = Vector3(0.0, 0.12, 1.0)
		process_material.spread = 30.0
		process_material.gravity = Vector3(0.0, -1.1, 0.0)
		process_material.initial_velocity_min = 1.1
		process_material.initial_velocity_max = 2.8
		process_material.scale_min = 0.05
		process_material.scale_max = 0.13
		process_material.color = Color(0.36, 0.72, 0.94, 0.34)
		spray.process_material = process_material
		spray.draw_pass_1 = spray_quad
		car.add_child(spray)
		tire_spray_emitters.append(spray)

func _build_opponent_wet_tire_spray(opponent: Node3D) -> Array[GPUParticles3D]:
	# Keep rival spray restrained and local to the rear tyres; no spray on dry asphalt.
	var emitters: Array[GPUParticles3D] = []
	var spray_material := StandardMaterial3D.new()
	spray_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	spray_material.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	spray_material.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	spray_material.albedo_color = Color(0.36, 0.72, 0.94, 0.28)
	var spray_quad := QuadMesh.new()
	spray_quad.size = Vector2(0.12, 0.12)
	spray_quad.material = spray_material
	for x in [-0.96, 0.96]:
		var spray := GPUParticles3D.new()
		spray.name = "ASTRIONOpponentRearTireWaterSpray"
		spray.position = Vector3(x, 0.1, 1.3)
		spray.amount = 8
		spray.lifetime = 0.34
		spray.explosiveness = 0.0
		spray.randomness = 0.48
		spray.emitting = false
		var process_material := ParticleProcessMaterial.new()
		process_material.direction = Vector3(0.0, 0.12, 1.0)
		process_material.spread = 30.0
		process_material.gravity = Vector3(0.0, -1.1, 0.0)
		process_material.initial_velocity_min = 1.0
		process_material.initial_velocity_max = 2.4
		process_material.scale_min = 0.045
		process_material.scale_max = 0.11
		process_material.color = Color(0.36, 0.72, 0.94, 0.28)
		spray.process_material = process_material
		spray.draw_pass_1 = spray_quad
		opponent.add_child(spray)
		emitters.append(spray)
	return emitters

func _build_spectral_brake_lights() -> void:
	# The imported GLB's tail optics remain art-driven; these ASTRION-owned emissive
	# brake strips provide a reliable, reactive stop-light signal across renderers.
	player_brake_light_material = _material(Color(0.8, 0.025, 0.035), 0.2)
	player_brake_light_material.emission_enabled = true
	player_brake_light_material.emission = Color(0.7, 0.015, 0.02)
	player_brake_light_material.emission_energy_multiplier = 0.8
	for x in [-0.72, 0.72]:
		var lamp := MeshInstance3D.new()
		lamp.name = "ASTRIONReactiveBrakeLamp"
		var lamp_mesh := BoxMesh.new()
		lamp_mesh.size = Vector3(0.42, 0.085, 0.055)
		lamp.mesh = lamp_mesh
		lamp.position = Vector3(x, 0.39, 2.22)
		lamp.material_override = player_brake_light_material
		car.add_child(lamp)
		player_brake_lights.append(lamp)

func _build_spectral_nitro_flames() -> void:
	var flame_material := _material(Color(0.12, 0.62, 1.0), 0.22)
	flame_material.emission_enabled = true
	flame_material.emission = Color(0.08, 0.48, 1.0)
	flame_material.emission_energy_multiplier = 3.0
	for x in [-0.44, 0.44]:
		var flame := MeshInstance3D.new()
		flame.name = "NitroFlame"
		var flame_mesh := CylinderMesh.new()
		flame_mesh.top_radius = 0.015
		flame_mesh.bottom_radius = 0.16
		flame_mesh.height = 0.72
		flame_mesh.radial_segments = 10
		flame.mesh = flame_mesh
		flame.rotation_degrees.x = 90.0
		flame.position = Vector3(x, 0.28, 2.55)
		flame.material_override = flame_material
		flame.visible = false
		car.add_child(flame)
		nitro_flames.append(flame)

func _make_hypercar_canopy_mesh() -> ArrayMesh:
	# Cross-sections shape the low windscreen, wide shoulder, roof and tapered rear.
	var profile: Array[Vector3] = [
		Vector3(0.42, 0.78, -1.02),
		Vector3(0.66, 1.08, -0.62),
		Vector3(0.72, 1.24, -0.08),
		Vector3(0.64, 1.10, 0.56),
		Vector3(0.42, 0.76, 1.02)
	]
	var ring_segments := 20
	var surface := SurfaceTool.new()
	surface.begin(Mesh.PRIMITIVE_TRIANGLES)
	for ring_index in range(profile.size() - 1):
		var first: Vector3 = profile[ring_index]
		var second: Vector3 = profile[ring_index + 1]
		for segment_index in range(ring_segments):
			var angle_a := TAU * float(segment_index) / float(ring_segments)
			var angle_b := TAU * float(segment_index + 1) / float(ring_segments)
			var a := Vector3(first.x * cos(angle_a), 0.42 + (first.y - 0.42) * (0.5 + 0.5 * sin(angle_a)), first.z)
			var b := Vector3(first.x * cos(angle_b), 0.42 + (first.y - 0.42) * (0.5 + 0.5 * sin(angle_b)), first.z)
			var c := Vector3(second.x * cos(angle_a), 0.42 + (second.y - 0.42) * (0.5 + 0.5 * sin(angle_a)), second.z)
			var d := Vector3(second.x * cos(angle_b), 0.42 + (second.y - 0.42) * (0.5 + 0.5 * sin(angle_b)), second.z)
			surface.add_vertex(a)
			surface.add_vertex(c)
			surface.add_vertex(b)
			surface.add_vertex(b)
			surface.add_vertex(c)
			surface.add_vertex(d)
	surface.generate_normals()
	return surface.commit()

func _make_hypercar_body_mesh() -> ArrayMesh:
	# Longitudinal profile: half-width, vertical radius and centre height,
	# sampled from the pointed front splitter to the broad rear haunch.
	var profile: Array[Vector3] = [
		Vector3(0.36, 0.13, -2.38),
		Vector3(0.72, 0.24, -2.08),
		Vector3(0.98, 0.31, -1.48),
		Vector3(1.04, 0.34, -0.72),
		Vector3(1.02, 0.34, 0.42),
		Vector3(0.98, 0.32, 1.35),
		Vector3(0.88, 0.28, 2.02),
		Vector3(0.62, 0.19, 2.36)
	]
	var ring_segments := 24
	var surface := SurfaceTool.new()
	surface.begin(Mesh.PRIMITIVE_TRIANGLES)
	for ring_index in range(profile.size() - 1):
		var first: Vector3 = profile[ring_index]
		var second: Vector3 = profile[ring_index + 1]
		for segment_index in range(ring_segments):
			var angle_a := TAU * float(segment_index) / float(ring_segments)
			var angle_b := TAU * float(segment_index + 1) / float(ring_segments)
			var a := Vector3(first.x * cos(angle_a), 0.20 + first.y * sin(angle_a), first.z)
			var b := Vector3(first.x * cos(angle_b), 0.20 + first.y * sin(angle_b), first.z)
			var c := Vector3(second.x * cos(angle_a), 0.20 + second.y * sin(angle_a), second.z)
			var d := Vector3(second.x * cos(angle_b), 0.20 + second.y * sin(angle_b), second.z)
			surface.add_vertex(a)
			surface.add_vertex(b)
			surface.add_vertex(c)
			surface.add_vertex(b)
			surface.add_vertex(d)
			surface.add_vertex(c)
	surface.generate_normals()
	var result := surface.commit()
	return result

func _build_car() -> void:
	car = Node3D.new()
	add_child(car)
	# Production hero vehicle: original, unbranded CC0 sports-car asset with
	# separate paint, glass, aero, cockpit, brake and wheel materials.
	var spectral_model := _load_spectral_vehicle()
	if spectral_model != null:
		spectral_model.name = "ASTRION_SPECTRAL_GT_RS"
		_tune_spectral_paint_materials(spectral_model)
		# The source asset faces +X; ASTRION's driving convention is -Z.
		spectral_model.rotation.y = PI * 0.5
		# The source GLB's long axis is +X and its width axis is Z. Parent the
		# lights to that rotated model so they land on the actual left/right flanks,
		# not the car's front/rear centreline (which caused the roof hotspots).
		for side in [-1.0, 1.0]:
			var rim_light := OmniLight3D.new()
			rim_light.name = "ASTRIONHeroRimLightLeft" if side < 0.0 else "ASTRIONHeroRimLightRight"
			rim_light.position = Vector3(0.0, 0.38, side * 1.28)
			rim_light.light_color = Color(0.48, 0.68, 1.0) if side < 0.0 else Color(1.0, 0.72, 0.5)
			rim_light.light_energy = 0.62
			rim_light.omni_range = 5.5
			rim_light.omni_attenuation = 1.4
			rim_light.shadow_enabled = false
			spectral_model.add_child(rim_light)
		player_chassis_visual = Node3D.new()
		player_chassis_visual.name = "PlayerChassisMotionPivot"
		car.add_child(player_chassis_visual)
		player_chassis_visual.add_child(spectral_model)
		_build_spectral_brake_lights()
		_build_drift_smoke()
		_build_wet_tire_spray()
		_configure_spectral_vehicle_wheels(spectral_model)
		_build_spectral_nitro_flames()
		_build_vehicle_headlights()
		# A dedicated clear-coated metallic hood blade keeps the hero livery consistent
		# across GLTF importer/material variants while adding a readable specular accent.
		var hood_livery := _add_ellipsoid_part(car, "ASTRIONMetallicHoodLivery", Vector3(0.72, 0.045, 1.05), Vector3(0.0, 0.49, -1.12), Color(0.025, 0.19, 0.68), 0.2, 0.78)
		var hood_finish := hood_livery.material_override as StandardMaterial3D
		hood_finish.clearcoat_enabled = true
		hood_finish.clearcoat = 0.82
		hood_finish.clearcoat_roughness = 0.12
		return
	# The procedural vehicle below remains a safe fallback if the CC0 asset cannot load.

	# Original continuous multi-section hypercar shell with a tapered nose,
	# sculpted shoulder volume and a wide rear haunch; no primitive sphere body.
	var body_shell := MeshInstance3D.new()
	body_shell.name = "PlayerSculptedBody"
	body_shell.mesh = _make_hypercar_body_mesh()
	var body_finish := _material(Color(0.025, 0.19, 0.68), 0.22)
	body_finish.metallic = 0.72
	body_finish.clearcoat_enabled = true
	body_finish.clearcoat = 0.72
	body_finish.clearcoat_roughness = 0.16
	body_shell.material_override = body_finish
	car.add_child(body_shell)
	for x in [-0.94, 0.94]:
		for z in [-1.38, 1.38]:
			_add_ellipsoid_part(car, "WheelArch", Vector3(0.34, 0.34, 0.76), Vector3(x, 0.08, z), Color(0.035, 0.28, 0.82), 0.24, 0.58)
	_add_box_part(car, Vector3(1.98, 0.22, 4.25), Vector3(0.0, -0.12, 0.05), Color(0.025, 0.03, 0.045), 0.62)
	# Aero details: splitter, grille, side skirts and rear diffuser.
	_add_box_part(car, Vector3(2.12, 0.1, 0.3), Vector3(0.0, -0.17, -2.2), Color(0.012, 0.016, 0.022), 0.42, 0.35)
	_add_box_part(car, Vector3(0.92, 0.15, 0.065), Vector3(0.0, 0.02, -2.32), Color(0.008, 0.012, 0.018), 0.82)
	for x in [-0.68, 0.68]:
		_add_box_part(car, Vector3(0.38, 0.2, 0.07), Vector3(x, 0.04, -2.31), Color(0.012, 0.018, 0.024), 0.72)
		_add_box_part(car, Vector3(0.11, 0.045, 0.075), Vector3(x, -0.09, -2.29), Color(0.65, 0.78, 0.92), 0.22, 0.35)
		_add_box_part(car, Vector3(0.13, 0.16, 3.15), Vector3(x * 1.01, -0.16, 0.05), Color(0.018, 0.024, 0.032), 0.58, 0.28)
	_add_box_part(car, Vector3(1.7, 0.14, 0.28), Vector3(0.0, -0.17, 2.23), Color(0.012, 0.016, 0.022), 0.48, 0.42)
	for x in [-0.62, -0.22, 0.22, 0.62]:
		_add_box_part(car, Vector3(0.055, 0.15, 0.3), Vector3(x, -0.19, 2.24), Color(0.08, 0.09, 0.105), 0.48, 0.55)
	var exhaust_material := _material(Color(0.34, 0.39, 0.45), 0.24)
	exhaust_material.metallic = 0.92
	for x in [-0.48, 0.48]:
		var exhaust := MeshInstance3D.new()
		var exhaust_mesh := CylinderMesh.new()
		exhaust_mesh.top_radius = 0.095
		exhaust_mesh.bottom_radius = 0.095
		exhaust_mesh.height = 0.18
		exhaust_mesh.radial_segments = 12
		exhaust.mesh = exhaust_mesh
		exhaust.rotation_degrees.x = 90.0
		exhaust.position = Vector3(x, -0.02, 2.34)
		exhaust.material_override = exhaust_material
		car.add_child(exhaust)
	_add_ellipsoid_part(car, "SculptedFrontHood", Vector3(1.94, 0.18, 1.42), Vector3(0.0, 0.43, -1.45), Color(0.035, 0.28, 0.82), 0.22, 0.58)
	_add_ellipsoid_part(car, "SculptedRearDeck", Vector3(1.88, 0.16, 0.94), Vector3(0.0, 0.42, 1.63), Color(0.035, 0.28, 0.82), 0.22, 0.58)

	# Tapered, multi-section glasshouse replaces the ellipsoid cabin block.
	var canopy := MeshInstance3D.new()
	canopy.name = "HypercarCanopy"
	canopy.mesh = _make_hypercar_canopy_mesh()
	var canopy_finish := _material(Color(0.012, 0.035, 0.062), 0.12)
	canopy_finish.metallic = 0.58
	canopy_finish.clearcoat_enabled = true
	canopy_finish.clearcoat = 0.92
	canopy_finish.clearcoat_roughness = 0.08
	canopy.material_override = canopy_finish
	car.add_child(canopy)
	# Sloped laminated windshield and rear glass, inset into the canopy silhouette.
	var glass_material := _material(Color(0.025, 0.12, 0.19), 0.1)
	glass_material.metallic = 0.48
	glass_material.clearcoat_enabled = true
	glass_material.clearcoat = 0.85
	_add_box_part(car, Vector3(1.22, 0.045, 0.58), Vector3(0.0, 0.78, -0.78), Color(0.025, 0.12, 0.19), 0.1, 0.52, Vector3(-34.0, 0.0, 0.0))
	_add_box_part(car, Vector3(1.16, 0.04, 0.5), Vector3(0.0, 0.78, 0.76), Color(0.025, 0.12, 0.19), 0.1, 0.52, Vector3(34.0, 0.0, 0.0))
	_add_box_part(car, Vector3(0.035, 0.025, 1.12), Vector3(0.0, 1.245, 0.0), Color(0.015, 0.72, 0.94), 0.24, 0.72)

	_add_box_part(car, Vector3(2.02, 0.16, 0.22), Vector3(0.0, -0.03, -2.3), Color(0.018, 0.02, 0.026), 0.48)
	_add_box_part(car, Vector3(2.02, 0.18, 0.24), Vector3(0.0, -0.04, 2.3), Color(0.018, 0.02, 0.026), 0.48)
	_add_box_part(car, Vector3(0.12, 0.025, 1.1), Vector3(0.0, 0.55, -1.52), Color(0.86, 0.9, 0.98), 0.3, 0.2)

	var headlight_material := _material(Color(0.7, 0.86, 1.0), 0.18)
	headlight_material.emission_enabled = true
	headlight_material.emission = Color(0.65, 0.82, 1.0)
	headlight_material.emission_energy_multiplier = 1.2
	for x in [-0.68, 0.68]:
		var headlight := MeshInstance3D.new()
		var headlight_mesh := BoxMesh.new()
		headlight_mesh.size = Vector3(0.42, 0.1, 0.05)
		headlight.mesh = headlight_mesh
		headlight.position = Vector3(x, 0.27, -2.31)
		headlight.material_override = headlight_material
		car.add_child(headlight)

	player_brake_light_material = _material(Color(0.8, 0.025, 0.035), 0.2)
	player_brake_light_material.emission_enabled = true
	player_brake_light_material.emission = Color(0.7, 0.015, 0.02)
	player_brake_light_material.emission_energy_multiplier = 0.8
	for x in [-0.7, 0.7]:
		var taillight := MeshInstance3D.new()
		var taillight_mesh := BoxMesh.new()
		taillight_mesh.size = Vector3(0.42, 0.12, 0.05)
		taillight.mesh = taillight_mesh
		taillight.position = Vector3(x, 0.28, 2.31)
		taillight.material_override = player_brake_light_material
		car.add_child(taillight)
		player_brake_lights.append(taillight)

	for x in [-1.0, 1.0]:
		_add_box_part(car, Vector3(0.2, 0.13, 0.28), Vector3(x * 1.03, 0.62, -0.42), Color(0.025, 0.035, 0.05), 0.22, 0.35)
		_add_box_part(car, Vector3(0.09, 0.28, 0.1), Vector3(x * 0.58, 0.76, 1.82), Color(0.025, 0.03, 0.04), 0.5)
	_add_box_part(car, Vector3(2.12, 0.12, 0.34), Vector3(0.0, 0.92, 1.82), Color(0.025, 0.03, 0.04), 0.35, 0.35)

	var tire_material := _material(Color(0.018, 0.02, 0.025), 0.96)
	var rim_material := _material(Color(0.52, 0.58, 0.66), 0.24)
	rim_material.metallic = 0.88
	for x in [-1.0, 1.0]:
		for z in [-1.38, 1.38]:
			# Front wheel assemblies pivot as a unit, so steering is visible from the chase camera.
			var wheel_mount := Node3D.new()
			wheel_mount.name = "FrontSteeringPivot" if z < 0.0 else "RearWheelMount"
			wheel_mount.position = Vector3(x, -0.12, z)
			car.add_child(wheel_mount)
			if z < 0.0:
				player_front_wheel_pivots.append(wheel_mount)
			var tire := MeshInstance3D.new()
			var tire_mesh := CylinderMesh.new()
			tire_mesh.top_radius = 0.39
			tire_mesh.bottom_radius = 0.39
			tire_mesh.height = 0.28
			tire_mesh.radial_segments = 12
			tire.mesh = tire_mesh
			tire.rotation_degrees.z = 90.0
			tire.material_override = tire_material
			wheel_mount.add_child(tire)
			player_wheel_meshes.append(tire)

			var brake_disc := MeshInstance3D.new()
			brake_disc.name = "BrakeDisc"
			var disc_mesh := CylinderMesh.new()
			disc_mesh.top_radius = 0.29
			disc_mesh.bottom_radius = 0.29
			disc_mesh.height = 0.055
			disc_mesh.radial_segments = 32
			brake_disc.mesh = disc_mesh
			brake_disc.rotation_degrees.z = 90.0
			brake_disc.position.x = signf(x) * 0.075
			var disc_material := _material(Color(0.32, 0.36, 0.42), 0.3)
			disc_material.metallic = 0.92
			brake_disc.material_override = disc_material
			wheel_mount.add_child(brake_disc)
			var brake_caliper := MeshInstance3D.new()
			brake_caliper.name = "BrakeCaliper"
			var caliper_mesh := BoxMesh.new()
			caliper_mesh.size = Vector3(0.12, 0.28, 0.16)
			brake_caliper.mesh = caliper_mesh
			brake_caliper.position = Vector3(signf(x) * 0.13, 0.13, 0.12)
			brake_caliper.material_override = _material(Color(0.72, 0.035, 0.045), 0.28)
			wheel_mount.add_child(brake_caliper)

			var rim := MeshInstance3D.new()
			var rim_mesh := TorusMesh.new()
			rim_mesh.inner_radius = 0.135
			rim_mesh.outer_radius = 0.235
			rim_mesh.rings = 10
			rim_mesh.ring_segments = 20
			rim.mesh = rim_mesh
			rim.rotation_degrees.y = 90.0
			rim.position = Vector3(x * 0.01, 0.0, 0.0)
			rim.material_override = rim_material
			wheel_mount.add_child(rim)
			player_wheel_meshes.append(rim)



	# Original ASTRION hypercar detailing pass: layered shoulder surfacing,
	# functional-looking side intakes, hood channels and aero edge elements.
	var carbon_material := Color(0.012, 0.018, 0.026)
	var accent_material := Color(0.015, 0.72, 0.94)
	for side_sign in [-1.0, 1.0]:
		# Raised fender shoulders visually connect the body to each wheel arch.
		for wheel_z in [-1.38, 1.38]:
			_add_ellipsoid_part(car, "FenderShoulder", Vector3(0.34, 0.22, 1.08), Vector3(side_sign * 0.91, 0.43, wheel_z), Color(0.035, 0.28, 0.82), 0.22, 0.58)
		# Deep sidepod inlet and its thin cyan perimeter blade.
		_add_ellipsoid_part(car, "SidepodIntakeShadow", Vector3(0.045, 0.22, 0.78), Vector3(side_sign * 1.045, 0.22, 0.42), carbon_material, 0.34, 0.25)
		_add_box_part(car, Vector3(0.045, 0.035, 0.62), Vector3(side_sign * 1.055, 0.36, 0.42), accent_material, 0.28, 0.42, Vector3(0.0, 0.0, side_sign * -8.0))
		# Door shut-line and lower sill highlight.
		_add_box_part(car, Vector3(0.025, 0.018, 1.12), Vector3(side_sign * 1.02, 0.19, 0.12), carbon_material, 0.55)
		_add_box_part(car, Vector3(0.035, 0.045, 2.72), Vector3(side_sign * 1.015, -0.235, 0.02), accent_material, 0.3, 0.45)
		# Front corner canard and rear diffuser strake.
		_add_box_part(car, Vector3(0.42, 0.055, 0.22), Vector3(side_sign * 0.82, -0.13, -2.18), carbon_material, 0.42, 0.25, Vector3(0.0, side_sign * 12.0, 0.0))
		_add_box_part(car, Vector3(0.055, 0.16, 0.48), Vector3(side_sign * 0.68, -0.2, 2.32), carbon_material, 0.5, 0.35)
	# Two recessed hood channels and a narrow centre spine catch the sunlight.
	for x in [-0.58, 0.58]:
		_add_box_part(car, Vector3(0.055, 0.018, 1.12), Vector3(x, 0.535, -1.48), Color(0.018, 0.09, 0.2), 0.36, 0.3)
	_add_box_part(car, Vector3(0.035, 0.022, 1.34), Vector3(0.0, 0.548, -1.45), accent_material, 0.28, 0.52)
	# Wing endplates and support stays make the rear aero assembly legible.
	for x in [-0.99, 0.99]:
		_add_box_part(car, Vector3(0.055, 0.28, 0.42), Vector3(x, 0.94, 1.82), carbon_material, 0.38, 0.45)
		_add_box_part(car, Vector3(0.07, 0.42, 0.08), Vector3(x * 0.62, 0.72, 1.82), carbon_material, 0.38, 0.5)
	_add_box_part(car, Vector3(1.52, 0.025, 0.045), Vector3(0.0, 0.995, 1.82), accent_material, 0.24, 0.55)

	# Five slim metallic spokes per wheel give the rims a machined multi-piece look.
	var spoke_material := Color(0.66, 0.73, 0.82)
	for wheel_mount in car.get_children():
		if not wheel_mount is Node3D or not (String(wheel_mount.name).contains("Wheel") or String(wheel_mount.name).contains("Pivot")):
			continue
		for spoke_index in range(5):
			var spoke := _add_box_part(wheel_mount, Vector3(0.035, 0.29, 0.055), Vector3(0.0, 0.0, 0.0), spoke_material, 0.22, 0.92)
			spoke.rotation.x = TAU * float(spoke_index) / 5.0

	# Twin reactive nitro plumes: emissive cones are cheap enough for mobile and
	# make the boost state readable from the chase camera.
	var flame_material := _material(Color(0.12, 0.62, 1.0), 0.22)
	flame_material.emission_enabled = true
	flame_material.emission = Color(0.08, 0.48, 1.0)
	flame_material.emission_energy_multiplier = 3.0
	for x in [-0.48, 0.48]:
		var flame := MeshInstance3D.new()
		flame.name = "NitroFlame"
		var flame_mesh := CylinderMesh.new()
		flame_mesh.top_radius = 0.015
		flame_mesh.bottom_radius = 0.16
		flame_mesh.height = 0.72
		flame_mesh.radial_segments = 8
		flame.mesh = flame_mesh
		flame.rotation_degrees.x = 90.0
		flame.position = Vector3(x, -0.02, 2.78)
		flame.material_override = flame_material
		flame.visible = false
		car.add_child(flame)
		nitro_flames.append(flame)


func _build_vehicle_headlights() -> void:
	# Twin forward-facing, shadowless spotlights illuminate nearby road geometry
	# without the cost of real-time shadow maps on the mobile renderer.
	for x in [-0.62, 0.62]:
		var lamp := SpotLight3D.new()
		lamp.name = "ASTRIONHeadlight"
		lamp.position = Vector3(x, 0.34, -2.02)
		lamp.rotation = Vector3.ZERO
		lamp.light_color = Color(0.78, 0.88, 1.0)
		lamp.light_energy = 3.8
		lamp.spot_range = 82.0
		lamp.spot_angle = 34.0
		lamp.spot_angle_attenuation = 1.35
		lamp.shadow_enabled = false
		car.add_child(lamp)

func _build_opponents() -> void:
	# Three lightweight original AI cars keep the first race readable on mobile.
	var colors: Array[Color] = [
		Color(0.82, 0.08, 0.07),
		Color(0.96, 0.62, 0.04),
		Color(0.08, 0.62, 0.36)
	]
	var start_angles: Array[float] = [0.55, 1.1, 1.65]
	# Share the sculpted body and tapered canopy meshes across all rivals. Each car
	# keeps its own clear-coated livery while avoiding duplicate geometry uploads.
	var shared_opponent_body_mesh := _make_hypercar_body_mesh()
	var shared_opponent_canopy_mesh := _make_hypercar_canopy_mesh()
	var shared_opponent_canopy_material := _material(Color(0.008, 0.025, 0.045), 0.12)
	shared_opponent_canopy_material.metallic = 0.58
	shared_opponent_canopy_material.clearcoat_enabled = true
	shared_opponent_canopy_material.clearcoat = 0.92
	shared_opponent_canopy_material.clearcoat_roughness = 0.08
	for index in range(colors.size()):
		var opponent_wheels: Array[MeshInstance3D] = []
		var opponent_front_wheels: Array[MeshInstance3D] = []
		var opponent := Node3D.new()
		var body := MeshInstance3D.new()
		body.name = "OpponentSculptedBody"
		body.mesh = shared_opponent_body_mesh
		var body_material := _material(colors[index], 0.22)
		body_material.metallic = 0.72
		body_material.clearcoat_enabled = true
		body_material.clearcoat = 0.82
		body_material.clearcoat_roughness = 0.14
		body.material_override = body_material
		opponent.add_child(body)
		var canopy := MeshInstance3D.new()
		canopy.name = "OpponentGlassCanopy"
		canopy.mesh = shared_opponent_canopy_mesh
		canopy.material_override = shared_opponent_canopy_material
		opponent.add_child(canopy)
		_add_box_part(opponent, Vector3(1.72, 0.12, 0.42), Vector3(0.0, 0.43, -1.62), colors[index].lightened(0.18), 0.28, 0.35)
		var tire_material := _material(Color(0.018, 0.02, 0.025), 0.96)
		var rim_material := _material(Color(0.48, 0.54, 0.62), 0.26)
		rim_material.metallic = 0.82
		for x in [-0.96, 0.96]:
			for z in [-1.28, 1.28]:
				var tire := MeshInstance3D.new()
				var tire_mesh := CylinderMesh.new()
				tire_mesh.top_radius = 0.36
				tire_mesh.bottom_radius = 0.36
				tire_mesh.height = 0.26
				tire_mesh.radial_segments = 10
				tire.mesh = tire_mesh
				tire.rotation_degrees.z = 90.0
				tire.position = Vector3(x, -0.12, z)
				tire.material_override = tire_material
				opponent.add_child(tire)
				opponent_wheels.append(tire)
				if is_equal_approx(z, -1.28):
					opponent_front_wheels.append(tire)

				var rim := MeshInstance3D.new()
				var rim_mesh := CylinderMesh.new()
				rim_mesh.top_radius = 0.19
				rim_mesh.bottom_radius = 0.19
				rim_mesh.height = 0.28
				rim_mesh.radial_segments = 10
				rim.mesh = rim_mesh
				rim.rotation_degrees.z = 90.0
				rim.position = Vector3(x * 1.01, -0.12, z)
				rim.material_override = rim_material
				opponent.add_child(rim)
				opponent_wheels.append(rim)
				if is_equal_approx(z, -1.28):
					opponent_front_wheels.append(rim)

		# Aerodynamic details give every field car a readable GT silhouette.
		var splitter := _add_box_part(opponent, Vector3(2.08, 0.07, 0.48), Vector3(0.0, -0.12, -1.98), Color(0.025, 0.032, 0.042), 0.42, 0.58)
		splitter.name = "ASTRIONOpponentFrontSplitter"
		var diffuser := _add_box_part(opponent, Vector3(1.72, 0.12, 0.42), Vector3(0.0, -0.12, 1.94), Color(0.025, 0.032, 0.042), 0.5, 0.48)
		diffuser.name = "ASTRIONOpponentRearDiffuser"
		for x in [-1.0, 1.0]:
			var skirt := _add_box_part(opponent, Vector3(0.14, 0.16, 2.55), Vector3(x, -0.08, 0.0), Color(0.035, 0.045, 0.06), 0.46, 0.42)
			skirt.name = "ASTRIONOpponentSideSkirt"
			var wing_support := _add_box_part(opponent, Vector3(0.075, 0.42, 0.09), Vector3(x * 0.64, 0.62, 1.83), Color(0.045, 0.052, 0.065), 0.35, 0.7)
			wing_support.name = "ASTRIONOpponentWingSupport"
			var mirror := _add_box_part(opponent, Vector3(0.24, 0.13, 0.28), Vector3(x * 1.03, 0.48, -0.72), colors[index].darkened(0.18), 0.3, 0.32)
			mirror.name = "ASTRIONOpponentMirror"
		var rear_wing := _add_box_part(opponent, Vector3(2.02, 0.09, 0.42), Vector3(0.0, 0.86, 1.83), Color(0.035, 0.043, 0.055), 0.3, 0.72)
		rear_wing.name = "ASTRIONOpponentRearWing"
		var hood_accent := _add_box_part(opponent, Vector3(0.16, 0.025, 1.15), Vector3(0.0, 0.405, -0.32), colors[index].lightened(0.3), 0.3, 0.25)
		hood_accent.name = "ASTRIONOpponentHoodAccent"
		var headlight_material := _material(Color(0.68, 0.84, 1.0), 0.2)
		headlight_material.emission_enabled = true
		headlight_material.emission = Color(0.38, 0.68, 1.0)
		headlight_material.emission_energy_multiplier = 2.2
		# A single broad, shadowless beam per rival lights the road without adding
		# two separate dynamic lights to every AI vehicle on mobile hardware.
		var headlight_beam := SpotLight3D.new()
		headlight_beam.name = "ASTRIONOpponentHeadlightBeam"
		headlight_beam.position = Vector3(0.0, 0.34, -2.0)
		headlight_beam.light_color = Color(0.72, 0.84, 1.0)
		headlight_beam.light_energy = 2.4
		headlight_beam.spot_range = 38.0
		headlight_beam.spot_angle = 42.0
		headlight_beam.spot_angle_attenuation = 1.4
		headlight_beam.shadow_enabled = false
		opponent.add_child(headlight_beam)
		var taillight_material := _material(Color(0.95, 0.035, 0.025), 0.22)
		taillight_material.emission_enabled = true
		taillight_material.emission = Color(1.0, 0.018, 0.008)
		taillight_material.emission_energy_multiplier = 1.8
		opponent_brake_light_materials.append(taillight_material)
		var nitro_flames_for_car: Array[MeshInstance3D] = []
		var nitro_material := _material(Color(1.0, 0.22, 0.035), 0.24)
		nitro_material.emission_enabled = true
		nitro_material.emission = Color(1.0, 0.12, 0.015)
		nitro_material.emission_energy_multiplier = 5.0
		for x in [-0.48, 0.48]:
			var flame := MeshInstance3D.new()
			var flame_mesh := SphereMesh.new()
			flame_mesh.radius = 0.5
			flame_mesh.height = 1.0
			flame.mesh = flame_mesh
			flame.scale = Vector3(0.12, 0.12, 0.58)
			flame.position = Vector3(x, 0.12, 2.22)
			flame.material_override = nitro_material
			flame.visible = false
			flame.name = "ASTRIONOpponentNitroFlame"
			opponent.add_child(flame)
			nitro_flames_for_car.append(flame)
		opponent_nitro_flames.append(nitro_flames_for_car)
		opponent_tire_spray_emitters.append(_build_opponent_wet_tire_spray(opponent))
		for x in [-0.62, 0.62]:
			var headlight := _add_box_part(opponent, Vector3(0.48, 0.075, 0.07), Vector3(x, 0.36, -1.93), Color.WHITE, 0.2)
			headlight.name = "ASTRIONOpponentHeadlight"
			headlight.material_override = headlight_material
			var taillight := _add_box_part(opponent, Vector3(0.46, 0.07, 0.06), Vector3(x, 0.34, 1.96), Color.WHITE, 0.2)
			taillight.name = "ASTRIONOpponentTaillight"
			taillight.material_override = taillight_material
		add_child(opponent)
		opponent_cars.append(opponent)
		opponent_wheel_meshes.append(opponent_wheels)
		opponent_front_wheel_meshes.append(opponent_front_wheels)
		opponent_angles.append(start_angles[index])
		var initial_gap := wrapf(start_angles[index] - track_angle, -PI, PI) * TRACK_RADIUS_Z
		previous_opponent_pass_gaps.append(initial_gap)
		opponent_near_miss_lap_rewards.append(-1)
		opponent_lane_offsets.append(opponent_offsets[index])
		opponent_actual_speeds.append(opponent_speeds[index])
		opponent_nitro_charges.append(100.0)
		opponent_nitro_active.append(false)
		_update_opponent_pose(index)

func _update_opponent_pose(index: int, delta: float = 0.0, traffic_angles: Array[float] = [], traffic_lanes: Array[float] = [], traffic_speeds: Array[float] = []) -> void:
	var has_traffic_snapshot := traffic_angles.size() == opponent_cars.size() and traffic_lanes.size() == opponent_cars.size() and traffic_speeds.size() == opponent_cars.size()
	var traffic_angle := traffic_angles[index] if has_traffic_snapshot else opponent_angles[index]
	var current_lane := traffic_lanes[index] if has_traffic_snapshot else opponent_lane_offsets[index]
	var current_speed := traffic_speeds[index] if has_traffic_snapshot else opponent_actual_speeds[index]
	var angle := opponent_angles[index] - PI * 0.5
	var tangent := _oval_tangent(angle)
	var center := _oval_point(angle)
	var side := _oval_side(angle)
	var base_lane := calculate_ai_lane_offset(opponent_offsets[index], traffic_angle, float(index) * 2.1)
	base_lane += calculate_ai_apex_offset(traffic_angle, calculate_ai_driver_apex_shift(index))
	var local_radius := maxf(Vector3(-TRACK_RADIUS_X * sin(traffic_angle - PI * 0.5), 0.0, TRACK_RADIUS_Z * cos(traffic_angle - PI * 0.5)).length(), 1.0)
	var player_gap := wrapf(track_angle - traffic_angle, -PI, PI) * local_radius
	var nearby_offsets: Array[float] = []
	var nearby_gaps: Array[float] = []
	var nearby_closing_speeds: Array[float] = []
	for other_index in range(opponent_cars.size()):
		if other_index == index:
			continue
		var other_angle := traffic_angles[other_index] if has_traffic_snapshot else opponent_angles[other_index]
		var other_lane := traffic_lanes[other_index] if has_traffic_snapshot else opponent_lane_offsets[other_index]
		var other_speed := traffic_speeds[other_index] if has_traffic_snapshot else opponent_actual_speeds[other_index]
		var other_gap := wrapf(other_angle - traffic_angle, -PI, PI) * local_radius
		if absf(other_gap) < 14.0:
			nearby_offsets.append(other_lane)
			nearby_gaps.append(other_gap)
			var relative_closing_speed := current_speed - other_speed
			nearby_closing_speeds.append(relative_closing_speed)
	var player_closing_speed := current_speed - speed
	var driver_personality := calculate_ai_driver_personality(index)
	var current_surface_point := center + side * current_lane
	var current_surface_grip := calculate_wet_surface_grip(current_surface_point.x, current_surface_point.z)
	var candidate_surface_grips: Array[float] = []
	for candidate_lane in [-5.4, -2.7, 0.0, 2.7, 5.4]:
		var candidate_surface_point := center + side * float(candidate_lane)
		candidate_surface_grips.append(calculate_wet_surface_grip(candidate_surface_point.x, candidate_surface_point.z))
	var target_lane := choose_ai_tactical_lane(base_lane, current_lane, float(index) * 2.1, player_gap, lateral_offset, nearby_offsets, nearby_gaps, nearby_closing_speeds, player_closing_speed, driver_personality["traffic_caution"], driver_personality["side_bias"], current_surface_grip, candidate_surface_grips)
	if delta > 0.0:
		var driver_aggression := calculate_ai_driver_aggression(ai_tactical_aggression, index)
		opponent_lane_offsets[index] = move_toward(current_lane, target_lane, calculate_ai_lane_change_rate(current_speed, driver_aggression) * delta)
	else:
		opponent_lane_offsets[index] = target_lane
	var lane_velocity := (opponent_lane_offsets[index] - current_lane) / delta if delta > 0.0 else 0.0
	var target_roll := calculate_ai_chassis_roll(lane_velocity) + calculate_track_bank(angle)
	var target_steer := calculate_ai_front_wheel_steer(lane_velocity)
	for wheel in opponent_front_wheel_meshes[index]:
		wheel.rotation.y = lerpf(wheel.rotation.y, target_steer, clampf(delta * 10.0, 0.0, 1.0)) if delta > 0.0 else target_steer
	opponent_cars[index].position = center + side * opponent_lane_offsets[index] + Vector3.UP * 0.65
	opponent_cars[index].rotation.y = atan2(-tangent.x, -tangent.z)
	opponent_cars[index].rotation.x = atan2(tangent.y, Vector2(tangent.x, tangent.z).length())
	opponent_cars[index].rotation.z = lerpf(opponent_cars[index].rotation.z, target_roll, clampf(delta * 8.0, 0.0, 1.0)) if delta > 0.0 else target_roll
	var spray_surface_point := center + side * opponent_lane_offsets[index]
	var spray_wet_grip := calculate_wet_surface_grip(spray_surface_point.x, spray_surface_point.z)
	var spray_intensity := calculate_wet_spray_intensity(spray_wet_grip, opponent_actual_speeds[index])
	for spray in opponent_tire_spray_emitters[index]:
		spray.amount_ratio = spray_intensity
		spray.emitting = spray_intensity > 0.05

func _update_opponent_poses(delta: float) -> void:
	# Every rival plans from one shared race-state snapshot, avoiding update-order advantages.
	var angle_snapshot: Array[float] = opponent_angles.duplicate()
	var lane_snapshot: Array[float] = opponent_lane_offsets.duplicate()
	var speed_snapshot: Array[float] = opponent_actual_speeds.duplicate()
	for index in range(opponent_cars.size()):
		var driver_personality := calculate_ai_driver_personality(index)
		var angle := angle_snapshot[index] - PI * 0.5
		var derivative := Vector3(-TRACK_RADIUS_X * sin(angle), 0.0, TRACK_RADIUS_Z * cos(angle))
		var local_radius := maxf(derivative.length(), 1.0)
		var draft_bonus := 0.0
		var overtake_bonus := 0.0
		var traffic_brake := 0.0
		for other_index in range(opponent_cars.size()):
			if other_index == index:
				continue
			var gap_ahead := wrapf(angle_snapshot[other_index] - angle_snapshot[index], -PI, PI) * local_radius
			var lane_gap := absf(lane_snapshot[other_index] - lane_snapshot[index])
			draft_bonus = maxf(draft_bonus, calculate_ai_draft_bonus(gap_ahead, lane_gap))
			overtake_bonus = maxf(overtake_bonus, calculate_ai_overtake_bonus(gap_ahead, lane_gap, driver_personality["pass_patience"]))
			var closing_speed := speed_snapshot[index] - speed_snapshot[other_index]
			var proximity := calculate_opponent_proximity_awareness(Vector2(gap_ahead, lane_gap).length(), closing_speed)
			var base_traffic_brake := calculate_ai_traffic_brake(gap_ahead, lane_gap, closing_speed, 9.0, 2.5 * driver_personality["defensive_awareness"])
			traffic_brake = maxf(traffic_brake, base_traffic_brake * (1.0 + proximity * 0.25))
		# Treat the player as a real rival: draft behind them, then use an open
		# adjacent lane and a short acceleration burst to attempt a clean pass.
		var player_gap_ahead := wrapf(track_angle - angle_snapshot[index], -PI, PI) * local_radius
		var player_lane_gap := absf(lateral_offset - lane_snapshot[index])
		draft_bonus = maxf(draft_bonus, calculate_ai_draft_bonus(player_gap_ahead, player_lane_gap))
		overtake_bonus = maxf(overtake_bonus, calculate_ai_overtake_bonus(player_gap_ahead, player_lane_gap, driver_personality["pass_patience"]))
		var player_closing_speed := speed_snapshot[index] - speed
		var player_proximity := calculate_opponent_proximity_awareness(Vector2(player_gap_ahead, player_lane_gap).length(), player_closing_speed)
		var player_traffic_brake := calculate_ai_traffic_brake(player_gap_ahead, player_lane_gap, player_closing_speed, 9.0, 2.5 * driver_personality["defensive_awareness"])
		traffic_brake = maxf(traffic_brake, player_traffic_brake * (1.0 + player_proximity * 0.25))
		var driver_aggression := calculate_ai_driver_aggression(ai_tactical_aggression, index)
		var driver_performance: Dictionary = opponent_driver_performance[index]
		var skill_factor := calculate_ai_skill_factor(race_elapsed, index)
		# Slow for the circuit's tighter elliptical bends; apply the driver's live pace rhythm to grip.
		var corner_speed_limit := calculate_ai_corner_speed_limit(angle_snapshot[index])
		if index < opponent_speed_profiles.size():
			corner_speed_limit = sample_ai_speed_profile(opponent_speed_profiles[index], angle_snapshot[index])
		corner_speed_limit *= sqrt(skill_factor)
		var opponent_surface_point := _oval_point(angle) + _oval_side(angle) * lane_snapshot[index]
		var opponent_wet_grip := calculate_wet_surface_grip(opponent_surface_point.x, opponent_surface_point.z)
		corner_speed_limit = calculate_wet_corner_speed_limit(corner_speed_limit, opponent_wet_grip)
		var ai_nitro := should_activate_ai_nitro(player_gap_ahead, player_lane_gap, corner_speed_limit, traffic_brake, speed_snapshot[index], opponent_nitro_charges[index], opponent_nitro_active[index])
		opponent_nitro_active[index] = ai_nitro
		opponent_nitro_charges[index] = calculate_ai_nitro_charge(opponent_nitro_charges[index], ai_nitro, delta)
		for flame in opponent_nitro_flames[index]:
			flame.visible = ai_nitro
		var ai_top_speed: float = driver_performance["top_speed"] * skill_factor * (1.12 if ai_nitro else 1.0)
		var ai_acceleration: float = driver_performance["acceleration"] * skill_factor * (1.45 if ai_nitro else 1.0)
		var ai_corner_speed_limit := calculate_ai_nitro_corner_speed_limit(corner_speed_limit, driver_performance["top_speed"] * skill_factor, ai_nitro)
		var target_speed := calculate_ai_target_speed(
			opponent_speeds[index] * skill_factor,
			draft_bonus,
			overtake_bonus,
			driver_aggression,
			traffic_brake,
			ai_top_speed,
			ai_corner_speed_limit
		)
		var corner_brake := calculate_ai_corner_brake(speed_snapshot[index], ai_corner_speed_limit)
		var visible_brake := maxf(traffic_brake, corner_brake)
		opponent_brake_light_materials[index].emission_energy_multiplier = calculate_ai_brake_light_intensity(visible_brake)
		var wet_braking_limit := calculate_ai_wet_braking_limit(
			driver_performance["braking"] * skill_factor,
			opponent_wet_grip
		)
		var speed_response := calculate_ai_speed_response(
			speed_snapshot[index],
			target_speed,
			ai_acceleration,
			wet_braking_limit
		)
		opponent_actual_speeds[index] = move_toward(speed_snapshot[index], target_speed, speed_response * delta)
		opponent_angles[index] = angle_snapshot[index] + opponent_actual_speeds[index] * delta / local_radius
		var wheel_step := opponent_actual_speeds[index] * delta / 0.36
		for wheel in opponent_wheel_meshes[index]:
			wheel.rotation.x += wheel_step
	for index in range(opponent_cars.size()):
		_update_opponent_pose(index, delta, angle_snapshot, lane_snapshot, speed_snapshot)
func _update_near_miss_rewards(delta: float) -> void:
	near_miss_flash_remaining = maxf(near_miss_flash_remaining - delta, 0.0)
	near_miss_label.visible = near_miss_flash_remaining > 0.0
	for index in range(opponent_cars.size()):
		var local_radius := maxf(Vector3(-TRACK_RADIUS_X * sin(opponent_angles[index] - PI * 0.5), 0.0, TRACK_RADIUS_Z * cos(opponent_angles[index] - PI * 0.5)).length(), 1.0)
		var gap_ahead := wrapf(opponent_angles[index] - track_angle, -PI, PI) * local_radius
		var previous_gap := previous_opponent_pass_gaps[index]
		var lateral_gap := absf(lateral_offset - opponent_lane_offsets[index])
		var closing_speed := speed - opponent_actual_speeds[index]
		# A positive-to-negative gap crossing is a completed player overtake, not a rival passing the player.
		if previous_gap > 0.75 and gap_ahead <= 0.75 and opponent_near_miss_lap_rewards[index] != completed_laps:
			var bonus := calculate_near_miss_nitro_bonus(lateral_gap, closing_speed)
			if bonus > 0.0:
				nitro_charge = minf(nitro_charge + bonus, 100.0)
				opponent_near_miss_lap_rewards[index] = completed_laps
				near_miss_label.text = "NEAR MISS  +%d%% NITRO" % int(round(bonus))
				near_miss_flash_remaining = 1.25
				near_miss_label.visible = true
		previous_opponent_pass_gaps[index] = gap_ahead

func _get_race_position() -> int:
	var opponents_ahead := 0
	for opponent_angle in opponent_angles:
		if opponent_angle > track_angle:
			opponents_ahead += 1
	return opponents_ahead + 1

func _add_ellipsoid_part(parent: Node3D, part_name: String, size: Vector3, position: Vector3, color: Color, roughness: float, metallic: float = 0.0) -> MeshInstance3D:
	var part := MeshInstance3D.new()
	part.name = part_name
	var mesh := SphereMesh.new()
	mesh.radius = 0.5
	mesh.height = 1.0
	mesh.radial_segments = 24
	mesh.rings = 12
	part.mesh = mesh
	part.scale = size
	part.position = position
	part.material_override = _cached_box_material(color, roughness, metallic)
	parent.add_child(part)
	return part

func _add_box_part(parent: Node3D, size: Vector3, position: Vector3, color: Color, roughness: float, metallic: float = 0.0, rotation_degrees: Vector3 = Vector3.ZERO) -> MeshInstance3D:
	var part := MeshInstance3D.new()
	var mesh := BoxMesh.new()
	mesh.size = size
	part.mesh = mesh
	part.position = position
	part.rotation_degrees = rotation_degrees
	part.material_override = _cached_box_material(color, roughness, metallic)
	parent.add_child(part)
	return part

func _cached_box_material(color: Color, roughness: float, metallic: float) -> StandardMaterial3D:
	# Primitive vehicle parts with identical PBR values share one material resource.
	var cache_key := "%s|%.3f|%.3f" % [color.to_html(true), roughness, metallic]
	if _box_material_cache.has(cache_key):
		return _box_material_cache[cache_key] as StandardMaterial3D
	var material := _material(color, roughness)
	material.metallic = metallic
	_box_material_cache[cache_key] = material
	return material

func _build_hud() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)

	var hud := Control.new()
	hud.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layer.add_child(hud)

	countdown_label = Label.new()
	countdown_label.name = "RaceStartCountdown"
	countdown_label.text = "3"
	countdown_label.set_anchors_and_offsets_preset(Control.PRESET_CENTER_TOP)
	countdown_label.anchor_top = 0.29
	countdown_label.anchor_bottom = 0.29
	countdown_label.offset_left = -100.0
	countdown_label.offset_right = 100.0
	countdown_label.offset_top = -42.0
	countdown_label.offset_bottom = 58.0
	countdown_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	countdown_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	countdown_label.add_theme_font_size_override("font_size", 76)
	countdown_label.add_theme_color_override("font_color", Color(0.9, 0.97, 1.0))
	countdown_label.add_theme_color_override("font_outline_color", Color(0.01, 0.035, 0.075, 0.96))
	countdown_label.add_theme_constant_override("outline_size", 12)
	hud.add_child(countdown_label)

	var info_panel := PanelContainer.new()
	info_panel.name = "RaceTelemetryPanel"
	info_panel.position = Vector2(24.0, 24.0)
	info_panel.custom_minimum_size = Vector2(400.0, 190.0)
	info_panel.add_theme_stylebox_override("panel", _make_hud_panel_style(Color(0.08, 0.72, 1.0)))
	hud.add_child(info_panel)

	var info_column := VBoxContainer.new()
	info_panel.add_child(info_column)
	speed_label = Label.new()
	speed_label.text = "ASTRION RACING  |  0 km/h  |  LAP 01"
	speed_label.add_theme_font_size_override("font_size", 24)
	speed_label.add_theme_color_override("font_color", Color(0.88, 0.96, 1.0))
	info_column.add_child(speed_label)
	gear_label = Label.new()
	gear_label.name = "EngineGearTelemetry"
	gear_label.text = "GEAR 1  |  RPM 2240"
	gear_label.add_theme_font_size_override("font_size", 16)
	gear_label.add_theme_color_override("font_color", Color(0.24, 0.88, 1.0))
	info_column.add_child(gear_label)
	rpm_gauge = _make_hud_gauge("EngineRpmGauge", Color(0.16, 0.82, 1.0))
	info_column.add_child(rpm_gauge)
	assist_label = Label.new()
	assist_label.name = "DrivingAssistTelemetry"
	assist_label.text = "TCS READY  |  ABS READY"
	assist_label.add_theme_font_size_override("font_size", 13)
	assist_label.add_theme_color_override("font_color", Color(0.42, 0.84, 1.0))
	info_column.add_child(assist_label)
	lap_label = Label.new()
	lap_label.text = "LAP 01  |  TIME 00:00.00  |  BEST --:--.--"
	lap_label.add_theme_font_size_override("font_size", 16)
	lap_label.add_theme_color_override("font_color", Color(0.66, 0.81, 0.92))
	info_column.add_child(lap_label)
	sector_label = Label.new()
	sector_label.name = "SectorTimingLabel"
	sector_label.text = "SECTOR 01  |  LAST --:--.--  |  BEST --:--.--"
	sector_label.add_theme_font_size_override("font_size", 14)
	sector_label.add_theme_color_override("font_color", Color(0.42, 0.84, 1.0))
	info_column.add_child(sector_label)
	race_position_label = Label.new()
	race_position_label.text = "POSITION 4/4"
	race_position_label.add_theme_font_size_override("font_size", 16)
	race_position_label.add_theme_color_override("font_color", Color(0.66, 0.81, 0.92))
	info_column.add_child(race_position_label)
	near_miss_label = Label.new()
	near_miss_label.text = ""
	near_miss_label.visible = false
	near_miss_label.add_theme_font_size_override("font_size", 15)
	near_miss_label.add_theme_color_override("font_color", Color(0.18, 0.92, 1.0))
	info_column.add_child(near_miss_label)
	nitro_label = Label.new()
	nitro_label.text = "NITRO 100%"
	nitro_label.add_theme_font_size_override("font_size", 16)
	nitro_label.add_theme_color_override("font_color", Color(0.66, 0.81, 0.92))
	info_column.add_child(nitro_label)
	damage_label = Label.new()
	damage_label.text = "DAMAGE 0%"
	damage_label.add_theme_font_size_override("font_size", 16)
	damage_label.add_theme_color_override("font_color", Color(0.66, 0.81, 0.92))
	info_column.add_child(damage_label)

	nitro_gauge = _make_hud_gauge("NitroGauge", Color(0.08, 0.78, 1.0))
	info_column.add_child(nitro_gauge)
	damage_gauge = _make_hud_gauge("DamageGauge", Color(1.0, 0.28, 0.18))
	damage_gauge.fill_mode = ProgressBar.FILL_END_TO_BEGIN
	info_column.add_child(damage_gauge)

	var top_bar := HBoxContainer.new()
	top_bar.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	top_bar.position = Vector2(-424.0, 24.0)
	top_bar.size = Vector2(400.0, 48.0)
	hud.add_child(top_bar)

	var quality_selector := OptionButton.new()
	quality_selector.custom_minimum_size = Vector2(112.0, 44.0)
	quality_selector.add_item("Auto quality", 0)
	quality_selector.add_item("Performance", 1)
	quality_selector.add_item("Balanced", 2)
	quality_selector.add_item("Ultra", 3)
	quality_selector.selected = 0
	_style_hud_button(quality_selector, Color(0.08, 0.72, 1.0))
	quality_selector.item_selected.connect(_on_quality_selected)
	top_bar.add_child(quality_selector)

	difficulty_button = Button.new()
	difficulty_button.text = "AI: NORMAL"
	difficulty_button.custom_minimum_size = Vector2(100.0, 44.0)
	difficulty_button.pressed.connect(_cycle_difficulty)
	_style_hud_button(difficulty_button, Color(0.08, 0.72, 1.0))
	top_bar.add_child(difficulty_button)

	pause_button = Button.new()
	pause_button.text = "Pause"
	pause_button.custom_minimum_size = Vector2(84.0, 44.0)
	pause_button.pressed.connect(_toggle_pause)
	_style_hud_button(pause_button, Color(0.08, 0.72, 1.0))
	top_bar.add_child(pause_button)

	var restart_button := Button.new()
	restart_button.text = "Restart"
	restart_button.custom_minimum_size = Vector2(84.0, 44.0)
	restart_button.pressed.connect(_restart_race)
	_style_hud_button(restart_button, Color(1.0, 0.48, 0.22))
	top_bar.add_child(restart_button)

	var minimap_panel := PanelContainer.new()
	minimap_panel.name = "RaceMinimapPanel"
	minimap_panel.anchor_left = 1.0
	minimap_panel.anchor_right = 1.0
	minimap_panel.offset_left = -214.0
	minimap_panel.offset_right = -24.0
	minimap_panel.offset_top = 82.0
	minimap_panel.offset_bottom = 222.0
	minimap_panel.add_theme_stylebox_override("panel", _make_hud_panel_style(Color(0.08, 0.72, 1.0)))
	hud.add_child(minimap_panel)
	race_minimap = Control.new()
	race_minimap.name = "RaceMinimap"
	race_minimap.set_script(RaceMinimapScript)
	race_minimap.custom_minimum_size = Vector2(160.0, 112.0)
	race_minimap.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	minimap_panel.add_child(race_minimap)

	var steering_group := HBoxContainer.new()
	steering_group.anchor_top = 1.0
	steering_group.anchor_bottom = 1.0
	steering_group.offset_left = 24.0
	steering_group.offset_top = -112.0
	steering_group.offset_right = 224.0
	steering_group.offset_bottom = -20.0
	hud.add_child(steering_group)
	_add_hold_button(steering_group, "◀", _set_touch_left)
	_add_hold_button(steering_group, "▶", _set_touch_right)

	var pedal_group := HBoxContainer.new()
	pedal_group.anchor_left = 1.0
	pedal_group.anchor_top = 1.0
	pedal_group.anchor_right = 1.0
	pedal_group.anchor_bottom = 1.0
	pedal_group.offset_left = -416.0
	pedal_group.offset_top = -112.0
	pedal_group.offset_right = -24.0
	pedal_group.offset_bottom = -20.0
	hud.add_child(pedal_group)
	_add_hold_button(pedal_group, "NITRO", _set_touch_nitro)
	_add_hold_button(pedal_group, "DRIFT", _set_touch_drift)
	_add_hold_button(pedal_group, "Brake", _set_touch_brake)
	_add_hold_button(pedal_group, "GO", _set_touch_accelerate)

	finish_panel = PanelContainer.new()
	finish_panel.anchor_left = 0.5
	finish_panel.anchor_top = 0.5
	finish_panel.anchor_right = 0.5
	finish_panel.anchor_bottom = 0.5
	finish_panel.offset_left = -230.0
	finish_panel.offset_top = -132.0
	finish_panel.offset_right = 230.0
	finish_panel.offset_bottom = 132.0
	finish_panel.add_theme_stylebox_override("panel", _make_hud_panel_style(Color(0.08, 0.9, 0.68)))
	finish_panel.visible = false
	hud.add_child(finish_panel)
	finish_label = Label.new()
	finish_label.text = "RACE COMPLETE"
	finish_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	finish_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	finish_label.add_theme_font_size_override("font_size", 26)
	finish_label.custom_minimum_size = Vector2(420.0, 220.0)
	finish_panel.add_child(finish_label)

func _make_hud_panel_style(accent: Color) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = Color(0.012, 0.026, 0.055, 0.84)
	style.border_color = Color(accent.r, accent.g, accent.b, 0.68)
	style.set_border_width_all(1)
	style.set_corner_radius_all(10)
	style.content_margin_left = 14.0
	style.content_margin_right = 14.0
	style.content_margin_top = 10.0
	style.content_margin_bottom = 10.0
	return style

func _make_hud_gauge(gauge_name: String, accent: Color) -> ProgressBar:
	var gauge := ProgressBar.new()
	gauge.name = gauge_name
	gauge.custom_minimum_size = Vector2(260.0, 7.0)
	gauge.min_value = 0.0
	gauge.max_value = 100.0
	gauge.show_percentage = false
	gauge.value = 100.0 if gauge_name == "NitroGauge" else 0.0
	var track := StyleBoxFlat.new()
	track.bg_color = Color(0.08, 0.13, 0.19, 0.92)
	track.set_corner_radius_all(4)
	var fill := StyleBoxFlat.new()
	fill.bg_color = accent
	fill.set_corner_radius_all(4)
	gauge.add_theme_stylebox_override("background", track)
	gauge.add_theme_stylebox_override("fill", fill)
	return gauge

func _style_hud_button(button: Button, accent: Color) -> void:
	var normal := StyleBoxFlat.new()
	normal.bg_color = Color(0.018, 0.038, 0.075, 0.88)
	normal.border_color = Color(accent.r, accent.g, accent.b, 0.55)
	normal.set_border_width_all(1)
	normal.set_corner_radius_all(8)
	normal.content_margin_left = 9.0
	normal.content_margin_right = 9.0
	var hover := normal.duplicate() as StyleBoxFlat
	hover.bg_color = Color(0.035, 0.095, 0.15, 0.96)
	hover.border_color = Color(accent.r, accent.g, accent.b, 0.95)
	var pressed := normal.duplicate() as StyleBoxFlat
	pressed.bg_color = Color(accent.r * 0.16, accent.g * 0.16, accent.b * 0.16, 0.96)
	button.add_theme_stylebox_override("normal", normal)
	button.add_theme_stylebox_override("hover", hover)
	button.add_theme_stylebox_override("pressed", pressed)
	button.add_theme_color_override("font_color", Color(0.88, 0.95, 1.0))
	button.add_theme_color_override("font_hover_color", Color.WHITE)
	button.add_theme_color_override("font_pressed_color", Color.WHITE)

func _add_hold_button(parent: HBoxContainer, caption: String, callback: Callable) -> void:
	var button := Button.new()
	button.text = caption
	button.custom_minimum_size = Vector2(92.0, 76.0)
	button.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	button.add_theme_font_size_override("font_size", 22)
	_style_hud_button(button, Color(0.08, 0.72, 1.0))
	button.button_down.connect(callback.bind(true))
	button.button_up.connect(callback.bind(false))
	parent.add_child(button)

func _set_touch_left(value: bool) -> void:
	touch_left = value

func _set_touch_right(value: bool) -> void:
	touch_right = value

func _set_touch_brake(value: bool) -> void:
	touch_brake = value

func _set_touch_accelerate(value: bool) -> void:
	touch_accelerate = value

func _set_touch_drift(value: bool) -> void:
	touch_drift = value

func _set_touch_nitro(value: bool) -> void:
	touch_nitro = value

func _on_quality_selected(index: int) -> void:
	_apply_quality(_resolve_auto_quality() if index == 0 else index)

func _cycle_difficulty() -> void:
	_set_difficulty((difficulty_level + 1) % AI_SPEED_PRESETS.size())

func _set_difficulty(index: int) -> void:
	difficulty_level = clampi(index, 0, AI_SPEED_PRESETS.size() - 1)
	opponent_speeds.assign(AI_SPEED_PRESETS[difficulty_level])
	ai_tactical_aggression = [0.45, 0.75, 1.0][difficulty_level]
	if difficulty_button != null:
		var names := ["EASY", "NORMAL", "HARD"]
		difficulty_button.text = "AI: " + names[difficulty_level]

static func resolve_auto_quality_for_platform(is_android: bool) -> int:
	# Android starts on Balanced; Performance remains selectable if profiling needs it.
	return 2

func _resolve_auto_quality() -> int:
	return resolve_auto_quality_for_platform(OS.get_name() == "Android")

func _apply_quality(profile: int) -> void:
	# Tiered visual effects: keep the Android Compatibility path conservative,
	# while the desktop Forward+ target receives the full cinematic treatment.
	var is_android := OS.get_name() == "Android"
	var is_desktop_forward := not is_android
	var selected_profile := clampi(profile, 1, 3)

	# The night circuit is lit by practical shadowless floodlights; directional moon
	# shadows create broad black bands across the racing surface and waste mobile GPU time.
	sun.shadow_enabled = false
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS if selected_profile >= 3 else DirectionalLight3D.SHADOW_ORTHOGONAL
	sun.shadow_bias = 0.035 if selected_profile >= 3 else 0.06
	sun.shadow_normal_bias = 1.2 if selected_profile >= 3 else 1.8
	sun.light_energy = 1.3 if selected_profile == 1 else 1.4 if selected_profile == 2 else 1.5

	world_environment.ambient_light_energy = 1.12 if selected_profile == 1 else 1.05 if selected_profile == 2 else 0.98
	world_environment.tonemap_exposure = 1.08 if selected_profile == 1 else 1.15 if selected_profile == 2 else 1.18
	world_environment.tonemap_white = 1.0 if selected_profile == 1 else 1.15

	# Glow makes emissive headlights, circuit fixtures and nitro plumes read as light.
	# Godot Mobile supports glow; Android uses reduced intensity pending on-device profiling.
	world_environment.glow_enabled = selected_profile >= 2
	world_environment.glow_intensity = (0.28 if is_android else 0.42) if selected_profile == 2 else (0.42 if is_android else 0.62)
	world_environment.glow_strength = 0.75 if selected_profile == 2 else 0.9
	world_environment.glow_bloom = 0.08 if selected_profile == 2 else 0.14

	# SSAO adds contact depth to the desktop Ultra tier; it remains Forward+-only.
	world_environment.ssao_enabled = is_desktop_forward and selected_profile >= 3
	world_environment.ssao_radius = 1.4
	world_environment.ssao_intensity = 1.25
	world_environment.ssao_power = 1.35

func _toggle_pause() -> void:
	if race_finished:
		return
	paused = not paused
	pause_button.text = "Resume" if paused else "Pause"
	if racing_audio != null:
		racing_audio.set_paused(paused)

func _finish_race() -> void:
	race_finished = true
	speed = 0.0
	if racing_audio != null:
		racing_audio.set_vehicle_state(0.0, false, false, 0.0, 0.0)
		racing_audio.set_paused(true)
	touch_accelerate = false
	touch_brake = false
	touch_left = false
	touch_right = false
	touch_drift = false
	touch_nitro = false
	lateral_velocity = 0.0
	physics_state["longitudinal_speed"] = 0.0
	physics_state["lateral_speed"] = 0.0
	physics_state["yaw_rate"] = 0.0
	pause_button.disabled = true
	speed_label.text = "ASTRION RACING  |  0 km/h"
	lap_label.text = "LAP %02d COMPLETE  |  RACE TIME %s" % [RACE_LAPS, _format_race_time(race_elapsed)]
	var best_lap_text := "--:--.--" if best_lap_time < 0.0 else _format_race_time(best_lap_time)
	var sector_one := "--:--.--" if best_sector_times[0] < 0.0 else _format_race_time(best_sector_times[0])
	var sector_two := "--:--.--" if best_sector_times[1] < 0.0 else _format_race_time(best_sector_times[1])
	var sector_three := "--:--.--" if best_sector_times[2] < 0.0 else _format_race_time(best_sector_times[2])
	finish_label.text = "RACE COMPLETE\nPOSITION %d/%d\nTIME %s\nBEST LAP %s\nBEST SECTORS  %s  /  %s  /  %s" % [
		_get_race_position(), opponent_cars.size() + 1, _format_race_time(race_elapsed),
		best_lap_text, sector_one, sector_two, sector_three
	]
	finish_panel.visible = true

func _restart_race() -> void:
	get_tree().reload_current_scene()

func _calculate_player_slipstream_multiplier() -> float:
	var best_multiplier := 1.0
	var angle := track_angle - PI * 0.5
	var local_radius := maxf(Vector3(-TRACK_RADIUS_X * sin(angle), 0.0, TRACK_RADIUS_Z * cos(angle)).length(), 1.0)
	for index in range(opponent_angles.size()):
		var distance_ahead := wrapf(opponent_angles[index] - track_angle, -PI, PI) * local_radius
		var lateral_gap := absf(lateral_offset - opponent_lane_offsets[index])
		best_multiplier = maxf(best_multiplier, calculate_slipstream_multiplier(distance_ahead, lateral_gap, speed))
	return best_multiplier


func _step_player_physics(throttle: float, brake_input: float, steer_input: float, drift: bool, nitro: bool, delta: float) -> void:
	physics_accumulator += minf(delta, 0.1)
	while physics_accumulator + 0.0000001 >= PHYSICS_STEP:
		var angle := track_angle - PI * 0.5
		var derivative := Vector3(-TRACK_RADIUS_X * sin(angle), 0.0, TRACK_RADIUS_Z * cos(angle))
		var local_radius := maxf(derivative.length(), 1.0)
		# The validated bicycle model supplies mass, engine force, braking and aerodynamic drag.
		# Lateral control stays in track coordinates so the player always races the oval.
		physics_state["position"] = Vector2.ZERO
		physics_state["heading"] = 0.0
		physics_state["lateral_speed"] = 0.0
		physics_state["yaw_rate"] = 0.0
		var surface_point := _oval_point(angle) + _oval_side(angle) * lateral_offset
		var wet_grip := calculate_wet_surface_grip(surface_point.x, surface_point.z)
		current_wet_grip = wet_grip
		draft_multiplier = _calculate_player_slipstream_multiplier() if throttle > 0.0 and brake_input <= 0.0 else 1.0
		physics_state = BicycleDynamics.step(physics_state, {
			"throttle": throttle * calculate_traction_control_factor(throttle, speed, lateral_velocity, drift),
			"surface_grip": wet_grip,
			"drag_multiplier": 1.0 / draft_multiplier,
			"brake": brake_input * calculate_abs_brake_factor(brake_input, speed, lateral_velocity),
			"steer": 0.0,
			"drift": false
		}, physics_parameters, PHYSICS_STEP)
		speed = float(physics_state["longitudinal_speed"])
		track_angle += speed * PHYSICS_STEP / local_radius

		# Arcade lateral inertia: drift mode lowers lateral grip and lets the rear slide longer.
		player_drift_blend = move_toward(player_drift_blend, 1.0 if drift else 0.0, (3.2 if drift else 2.2) * PHYSICS_STEP)
		var lateral_grip := calculate_player_lateral_grip_blend(speed, player_drift_blend, brake_input) * wet_grip
		var steering_authority := calculate_speed_sensitive_steering_factor(speed, drift)
		var target_lateral_velocity := calculate_player_lateral_target_velocity(steer_input, speed, drift) * steering_authority
		var recovery_assist := calculate_countersteer_recovery_multiplier(steer_input, lateral_velocity, drift)
		lateral_velocity = move_toward(
			lateral_velocity, target_lateral_velocity, 16.0 * lateral_grip * recovery_assist * PHYSICS_STEP
		)
		lateral_offset += lateral_velocity * PHYSICS_STEP
		var lateral_limit := ROAD_WIDTH * 0.5 - 2.0
		var clamped_offset := clampf(lateral_offset, -lateral_limit, lateral_limit)
		if not is_equal_approx(lateral_offset, clamped_offset):
			lateral_offset = clamped_offset
			lateral_velocity = -lateral_velocity * 0.15
			damage = minf(damage + 18.0 * PHYSICS_STEP, 100.0)
			physics_state["longitudinal_speed"] = move_toward(
				float(physics_state["longitudinal_speed"]), 0.0, 30.0 * PHYSICS_STEP
			)
			speed = float(physics_state["longitudinal_speed"])
		physics_accumulator = maxf(physics_accumulator - PHYSICS_STEP, 0.0)

func _resolve_vehicle_collisions(delta: float) -> void:
	collision_cooldown = maxf(collision_cooldown - delta, 0.0)
	if collision_cooldown > 0.0:
		return
	var player_position := Vector2(car.position.x, car.position.z)
	var side := _oval_side(track_angle - PI * 0.5)
	var side_2d := Vector2(side.x, side.z)
	for opponent in opponent_cars:
		var opponent_position := Vector2(opponent.position.x, opponent.position.z)
		if player_position.distance_to(opponent_position) >= 3.1:
			continue
		var impact_direction := (opponent_position - player_position).normalized()
		var impact_side := signf(impact_direction.dot(side_2d))
		lateral_velocity -= impact_side * 3.0
		lateral_offset = clampf(lateral_offset - impact_side * 0.35, -ROAD_WIDTH * 0.5 + 2.0, ROAD_WIDTH * 0.5 - 2.0)
		speed = move_toward(speed, 0.0, 12.0)
		physics_state["longitudinal_speed"] = speed
		damage = minf(damage + 12.0, 100.0)
		collision_cooldown = 0.65
		return

func _update_car_pose(delta: float) -> void:
	var angle := track_angle - PI * 0.5
	var tangent := _oval_tangent(angle)
	var longitudinal_acceleration := 0.0
	if delta > 0.000001:
		longitudinal_acceleration = (speed - previous_speed) / delta
		previous_speed = speed
	var grade_pitch := atan2(tangent.y, Vector2(tangent.x, tangent.z).length())
	var target_pitch := calculate_chassis_pitch(longitudinal_acceleration) + grade_pitch
	var target_roll := calculate_chassis_roll(steering, lateral_velocity) + calculate_track_bank(angle)
	var response := clampf(delta * 5.5, 0.0, 1.0)
	chassis_pitch = lerpf(chassis_pitch, target_pitch, response)
	chassis_roll = lerpf(chassis_roll, target_roll, response)
	if player_chassis_visual != null:
		player_chassis_visual.rotation.x = chassis_pitch
		player_chassis_visual.rotation.z = chassis_roll
	var center := _oval_point(angle)
	var side := _oval_side(angle)
	car.position = center + side * lateral_offset + Vector3.UP * 0.65
	# Godot's +Y yaw turns the car's -Z nose toward local -X; driver-left is local +X.
	# Invert the visual yaw and wheel angle so steering, lateral motion and wheel direction agree.
	car.rotation.y = atan2(-tangent.x, -tangent.z) + steering * 0.12 + lateral_velocity * 0.01

func _update_player_brake_lights(brake_input: float) -> void:
	if player_brake_light_material == null:
		return
	# Brake lamps respond continuously to pedal pressure instead of snapping on/off.
	player_brake_light_material.emission_energy_multiplier = calculate_brake_light_energy(brake_input)

func _process(delta: float) -> void:
	if paused or race_finished:
		return
	if not race_started:
		countdown_remaining = maxf(countdown_remaining - delta, 0.0)
		if countdown_remaining > 0.0:
			countdown_label.text = str(ceili(countdown_remaining))
		else:
			race_started = true
			start_lights_green = true
			_set_start_lights(true)
			countdown_label.text = "GO!"
			go_flash_remaining = 0.65
		return
	if go_flash_remaining > 0.0:
		go_flash_remaining = maxf(go_flash_remaining - delta, 0.0)
		if go_flash_remaining <= 0.0:
			countdown_label.visible = false

	var throttle := maxf(Input.get_action_strength("accelerate"), 1.0 if touch_accelerate else 0.0)
	var brake_input := maxf(Input.get_action_strength("brake"), 1.0 if touch_brake else 0.0)
	var steer_input := resolve_steering_input(
		Input.get_action_strength("steer_left"),
		Input.get_action_strength("steer_right"),
		touch_left,
		touch_right
	)

	var drift_active := touch_drift or Input.is_key_pressed(KEY_SHIFT)
	var nitro_requested := touch_nitro or Input.is_key_pressed(KEY_SPACE)
	var nitro_active := nitro_requested and throttle > 0.0 and nitro_charge > 0.0
	nitro_charge = calculate_player_nitro_charge(nitro_charge, nitro_active, drift_active, speed, steering, lateral_velocity, delta)
	physics_parameters["max_speed"] = MAX_SPEED * (1.2 if nitro_active else 1.0)
	physics_parameters["max_engine_force"] = 8500.0 * (1.75 if nitro_active else 1.0) * (1.0 - damage * 0.002)

	var previous_track_angle := track_angle
	race_elapsed += delta
	steering = move_toward(steering, steer_input, STEERING_RATE * 2.0 * delta)
	for wheel_pivot in player_front_wheel_pivots:
		wheel_pivot.rotation.y = steering * 0.42
	_step_player_physics(throttle, brake_input, steering, drift_active, nitro_active, delta)
	if racing_audio != null:
		racing_audio.set_vehicle_state(speed, nitro_active, drift_active, brake_input, throttle, lateral_velocity)
	var drift_smoke_intensity := calculate_drift_smoke_intensity(drift_active, speed, lateral_velocity)
	for smoke in tire_smoke_emitters:
		smoke.amount_ratio = drift_smoke_intensity
		smoke.emitting = drift_smoke_intensity > 0.0
	var wet_spray_intensity := calculate_wet_spray_intensity(current_wet_grip, speed)
	for spray in tire_spray_emitters:
		spray.amount_ratio = wet_spray_intensity
		spray.emitting = wet_spray_intensity > 0.08
	_update_player_brake_lights(brake_input)
	_update_car_pose(delta)
	# A restrained speed FOV ramp adds velocity feedback without expensive post effects.
	var target_fov := calculate_camera_fov(speed, nitro_active)
	camera.fov = lerpf(camera.fov, target_fov, minf(delta * 4.0, 1.0))
	var camera_forward := -car.global_transform.basis.z.normalized()
	var camera_target := car.global_position + camera_forward * calculate_camera_lookahead(speed, nitro_active) + Vector3.UP * 0.25
	camera.look_at(camera_target, Vector3.UP)
	var camera_follow_weight := minf(delta * 3.5, 1.0)
	var camera_vibration := calculate_camera_vibration(speed, lateral_velocity, nitro_active, race_elapsed)
	camera.position.x = lerpf(camera.position.x, calculate_camera_lateral_offset(steering, lateral_velocity) + camera_vibration.x, camera_follow_weight)
	camera.position.y = lerpf(camera.position.y, calculate_camera_follow_height(speed) + camera_vibration.y, camera_follow_weight)
	camera.position.z = lerpf(camera.position.z, calculate_camera_follow_distance(speed, nitro_active), camera_follow_weight)
	camera.rotation.z = lerpf(camera.rotation.z, calculate_camera_roll(steering, lateral_velocity, nitro_active), minf(delta * 4.5, 1.0))
	for flame in nitro_flames:
		flame.visible = nitro_active
	# Rotate the wheel meshes from travelled distance; no animation nodes or physics bodies needed.
	var player_wheel_step := speed * delta / 0.39
	if not player_wheel_spin_pivots.is_empty():
		for wheel_pivot in player_wheel_spin_pivots:
			wheel_pivot.rotation.z += player_wheel_step
	else:
		for wheel in player_wheel_meshes:
			wheel.rotation.x += player_wheel_step
	_update_opponent_poses(delta)
	_update_near_miss_rewards(delta)
	_record_sector_crossings(previous_track_angle, track_angle)
	race_minimap.call("set_race_state", track_angle, opponent_angles)
	_resolve_vehicle_collisions(delta)
	var crossed_lap := int(floor(maxf(track_angle, 0.0) / TAU))
	if crossed_lap > completed_laps:
		completed_laps = crossed_lap
		var finished_lap_time := race_elapsed - lap_started_at
		if best_lap_time < 0.0 or finished_lap_time < best_lap_time:
			best_lap_time = finished_lap_time
			RaceRecordStore.save_track_records("night_city_circuit", best_lap_time, best_sector_times)
		lap_started_at = race_elapsed

	var lap_number := completed_laps + 1
	var current_lap_time := race_elapsed - lap_started_at
	speed_label.text = "ASTRION RACING  |  %d km/h" % int(absf(speed) * 3.6)
	var engine_gear := RacingAudio.calculate_engine_gear(speed)
	var engine_rpm_ratio := RacingAudio.calculate_engine_rpm_ratio(speed)
	gear_label.text = "GEAR %d  |  RPM %04d" % [engine_gear, int(round(800.0 + engine_rpm_ratio * 7200.0))]
	rpm_gauge.value = engine_rpm_ratio * 100.0
	var traction_factor := calculate_traction_control_factor(throttle, speed, lateral_velocity, drift_active)
	var abs_factor := calculate_abs_brake_factor(brake_input, speed, lateral_velocity)
	var traction_cut := int(round((1.0 - traction_factor) * 100.0))
	var abs_modulation := int(round((1.0 - abs_factor) * 100.0))
	var draft_status := "  |  DRAFT +%d%%" % int(round((draft_multiplier - 1.0) * 100.0)) if draft_multiplier > 1.005 else ""
	assist_label.text = "TCS %s  |  ABS %s%s" % [("CUT %d%%" % traction_cut) if traction_cut > 0 else "READY", ("MOD %d%%" % abs_modulation) if abs_modulation > 0 else "READY", draft_status]
	assist_label.add_theme_color_override("font_color", Color(1.0, 0.68, 0.24) if traction_cut > 0 or abs_modulation > 0 else Color(0.42, 0.84, 1.0))
	lap_label.text = "LAP %02d  |  TIME %s  |  BEST %s" % [lap_number, _format_race_time(current_lap_time), "--:--.--" if best_lap_time < 0.0 else _format_race_time(best_lap_time)]
	race_position_label.text = "POSITION %d/%d" % [_get_race_position(), opponent_cars.size() + 1]
	nitro_label.text = "NITRO %d%%" % int(round(nitro_charge))
	damage_label.text = "DAMAGE %d%%" % int(round(damage))
	nitro_gauge.value = nitro_charge
	damage_gauge.value = damage
	if completed_laps >= RACE_LAPS:
		_finish_race()

func _format_race_time(seconds: float) -> String:
	var centiseconds := int(floor(seconds * 100.0))
	var minutes := int(centiseconds / 6000)
	var whole_seconds := int(centiseconds / 100) % 60
	var hundredths := centiseconds % 100
	return "%02d:%02d.%02d" % [minutes, whole_seconds, hundredths]

static func calculate_sector_index(progress_angle: float) -> int:
	return clampi(int(floor(fposmod(progress_angle, TAU) / (TAU / 3.0))), 0, 2)

func _record_sector_crossings(previous_angle: float, current_angle: float) -> void:
	var previous_sequence := int(floor(maxf(previous_angle, 0.0) / (TAU / 3.0)))
	var current_sequence := int(floor(maxf(current_angle, 0.0) / (TAU / 3.0)))
	for sequence in range(previous_sequence + 1, current_sequence + 1):
		var completed_sector := posmod(sequence - 1, 3)
		var split_time := maxf(race_elapsed - sector_started_at, 0.0)
		sector_times[completed_sector] = split_time
		if best_sector_times[completed_sector] < 0.0 or split_time < best_sector_times[completed_sector]:
			best_sector_times[completed_sector] = split_time
			RaceRecordStore.save_track_records("night_city_circuit", best_lap_time, best_sector_times)
		sector_started_at = race_elapsed
	if sector_label != null:
		var current_sector := calculate_sector_index(current_angle)
		var last_sector := posmod(current_sector - 1, 3)
		var live_time := _format_race_time(maxf(race_elapsed - sector_started_at, 0.0))
		var last_time := "--:--.--" if sector_times[last_sector] < 0.0 else _format_race_time(sector_times[last_sector])
		var best_time := "--:--.--" if best_sector_times[last_sector] < 0.0 else _format_race_time(best_sector_times[last_sector])
		sector_label.text = "S%d  LIVE %s  LAST %s  BEST %s" % [current_sector + 1, live_time, last_time, best_time]

func _material(color: Color, roughness: float) -> StandardMaterial3D:
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	material.roughness = roughness
	return material	# Use each rival's own powertrain and brake capability rather than one shared response.
	if target_speed < current_speed:
		return maxf(braking_limit, 0.0)
	return maxf(acceleration_limit, 0.0) * 0.32

static func calculate_ai_skill_factor(race_time: float, driver_index: int) -> float:
	# A slow, deterministic pace rhythm makes rivals feel less mechanical without rubber-banding.
	var phase := float(driver_index) * 2.1
	return 0.99 + 0.01 * sin(TAU * maxf(race_time, 0.0) / 100.0 + phase)

static func calculate_ai_driver_performance(driver_index: int) -> Dictionary:
	# Distinct deterministic driving capabilities create recognizable rival styles.
	match driver_index:
		0:
			return {"lateral_acceleration": 22.5, "acceleration": 7.5, "braking": 9.2, "top_speed": 60.0}
		1:
			return {"lateral_acceleration": 24.0, "acceleration": 8.0, "braking": 9.0, "top_speed": 62.0}
		_:
			return {"lateral_acceleration": 25.5, "acceleration": 8.5, "braking": 9.4, "top_speed": 64.0}

static func calculate_ai_driver_aggression(base_aggression: float, driver_index: int) -> float:
	var style_factor := 0.82 if driver_index == 0 else 1.0 if driver_index == 1 else 1.15
	return clampf(base_aggression * style_factor, 0.0, 1.5)

static func calculate_ai_driver_personality(driver_index: int) -> Dictionary:
	# Three readable racecraft identities: patient/safe, balanced, and assertive.
	match driver_index:
		0:
			return {"traffic_caution": 1.18, "side_bias": -1.0, "pass_patience": 1.25, "defensive_awareness": 1.15}
		1:
			return {"traffic_caution": 1.0, "side_bias": 0.0, "pass_patience": 1.0, "defensive_awareness": 1.0}
		_:
			return {"traffic_caution": 0.84, "side_bias": 1.0, "pass_patience": 0.78, "defensive_awareness": 0.9}

static func calculate_ai_driver_apex_shift(driver_index: int) -> float:
	return 0.82 if driver_index == 0 else 1.1 if driver_index == 1 else 1.35

static func calculate_ai_profile_segment_distance(progress_angle: float, sample_count: int) -> float:
	if sample_count <= 0:
		return 0.0
	var angle := progress_angle - PI * 0.5
	var derivative := Vector2(-TRACK_RADIUS_X * sin(angle), TRACK_RADIUS_Z * cos(angle))
	return derivative.length() * TAU / float(sample_count)

static func calculate_ai_cyclic_speed_profile(sample_count: int = AI_SPEED_PROFILE_SAMPLES, lateral_acceleration_limit: float = AI_SPEED_PROFILE_MAX_LATERAL_ACCEL, acceleration_limit: float = AI_SPEED_PROFILE_MAX_ACCEL, braking_limit: float = AI_SPEED_PROFILE_MAX_BRAKE, top_speed: float = AI_SPEED_PROFILE_TOP_SPEED) -> Array[float]:
	# Build a deterministic curvature speed cap, then solve the closed-loop
	# acceleration and braking envelopes with repeated forward/backward sweeps.
	var count := clampi(sample_count, 16, 512)
	var profile: Array[float] = []
	var segment_distances: Array[float] = []
	for index in range(count):
		var progress_angle := TAU * float(index) / float(count)
		var curve_limit := calculate_ai_corner_speed_limit(progress_angle, lateral_acceleration_limit)
		profile.append(minf(maxf(top_speed, 0.0), curve_limit))
		segment_distances.append(calculate_ai_profile_segment_distance(progress_angle, count))
	var max_acceleration := maxf(acceleration_limit, 0.0)
	var max_braking := maxf(braking_limit, 0.0)
	for sweep in range(24):
		var changed := false
		for index in range(count):
			var next_index := (index + 1) % count
			var reachable_speed := sqrt(maxf(profile[index] * profile[index] + 2.0 * max_acceleration * segment_distances[index], 0.0))
			if profile[next_index] > reachable_speed + 0.0001:
				profile[next_index] = reachable_speed
				changed = true
		for index in range(count - 1, -1, -1):
			var next_index := (index + 1) % count
			var braking_speed := sqrt(maxf(profile[next_index] * profile[next_index] + 2.0 * max_braking * segment_distances[index], 0.0))
			if profile[index] > braking_speed + 0.0001:
				profile[index] = braking_speed
				changed = true
		if not changed:
			break
	return profile

static func sample_ai_speed_profile(profile: Array[float], progress_angle: float) -> float:
	if profile.is_empty():
		return 0.0
	# Interpolate between neighboring cyclic samples so AI throttle/brake targets
	# change continuously instead of stepping at each profile boundary.
	# The final sample blends back into index zero to keep the lap seam smooth.
	var wrapped_angle := fposmod(progress_angle, TAU)
	var sample_position := wrapped_angle / TAU * float(profile.size())
	var lower_index := int(floor(sample_position)) % profile.size()
	var upper_index := (lower_index + 1) % profile.size()
	var blend: float = sample_position - floor(sample_position)
	return lerpf(profile[lower_index], profile[upper_index], blend)

func _ready() -> void:
	opponent_speed_profiles.clear()
	opponent_driver_performance.clear()
	for driver_index in range(opponent_speeds.size()):
		var driver_performance := calculate_ai_driver_performance(driver_index)
		opponent_driver_performance.append(driver_performance)
		opponent_speed_profiles.append(calculate_ai_cyclic_speed_profile(
			AI_SPEED_PROFILE_SAMPLES,
			driver_performance["lateral_acceleration"],
			driver_performance["acceleration"],
			driver_performance["braking"],
			driver_performance["top_speed"]
		))
	var saved_track_records := RaceRecordStore.load_track_records("night_city_circuit")
	best_lap_time = float(saved_track_records.get("best_lap", -1.0))
	var saved_sector_times: Array = saved_track_records.get("best_sectors", [])
	for sector_index in range(mini(best_sector_times.size(), saved_sector_times.size())):
		best_sector_times[sector_index] = float(saved_sector_times[sector_index])
	physics_parameters["max_speed"] = MAX_SPEED
	physics_state = BicycleDynamics.default_state()
	physics_state["position"] = Vector2(0.0, -TRACK_RADIUS_Z)
	physics_state["heading"] = PI * 0.5
	_build_world()
	_build_track()
	_build_scenery()
	_build_distant_landscape()
	_build_city_skyline()
	_build_track_lighting()
	_build_circuit_reflection_probe()
	_build_venue()
	_build_start_arch()
	_build_car()
	_build_opponents()
	_build_hud()
	_update_car_pose(0.0)
	_build_camera()
	_apply_quality(_resolve_auto_quality())
	racing_audio = RacingAudio.new()
	racing_audio.name = "ProceduralRacingAudio"
	add_child(racing_audio)

func _build_camera() -> void:
	# The main scene is procedural, so it must create its own active camera.
	# Parent it to the player car so the chase view follows the circuit automatically.
	camera = Camera3D.new()
	camera.name = "PlayerChaseCamera"
	# A tighter chase framing gives the original hero car more screen presence
	# while retaining enough road visibility for high-speed corner entry.
	camera.position = Vector3(0.0, 5.0, 8.0)
	camera.fov = CAMERA_BASE_FOV
	car.add_child(camera)
	camera.look_at(car.global_position + (-car.global_transform.basis.z.normalized()) * calculate_camera_lookahead(0.0, false) + Vector3.UP * 0.25, Vector3.UP)
	camera.current = true

func _set_start_lights(green: bool) -> void:
	if start_light_meshes.is_empty():
		return
	var material := start_light_green_material if green else start_light_red_material
	for start_light in start_light_meshes:
		start_light.material_override = material


func _build_world() -> void:
	var world := WorldEnvironment.new()
	world_environment = Environment.new()
	world_environment.background_mode = Environment.BG_SKY
	world_environment.sky = Sky.new()
	var sky_material := ProceduralSkyMaterial.new()
	sky_material.sky_top_color = Color(0.012, 0.022, 0.055)
	sky_material.sky_horizon_color = Color(0.075, 0.115, 0.18)
	sky_material.ground_bottom_color = Color(0.008, 0.012, 0.022)
	sky_material.ground_horizon_color = Color(0.025, 0.045, 0.07)
	sky_material.sun_angle_max = 24.0
	sky_material.sun_curve = 0.18
	world_environment.sky.sky_material = sky_material
	world_environment.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	world_environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	world_environment.ambient_light_color = Color(0.52, 0.61, 0.78)
	world_environment.ambient_light_energy = 0.92
	world.environment = world_environment
	add_child(world)

	sun = DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-24.0, -28.0, 0.0)
	sun.light_energy = 0.48
	sun.light_color = Color(0.48, 0.59, 0.82)
	sun.shadow_enabled = false
	add_child(sun)

func _build_track() -> void:
	var ground := MeshInstance3D.new()
	var ground_mesh := PlaneMesh.new()
	ground_mesh.size = Vector2(600.0, 600.0)
	ground.mesh = ground_mesh
	ground.name = "ASTRIONTerrainGround"
	# The track undulates down to -3.7 m; keep the terrain well below its lowest point.
	# A higher plane was clipping the road mesh and made the entire circuit look like grass.
	ground.position.y = -4.6
	var terrain_shader := load("res://materials/terrain.gdshader") as Shader
	var terrain_material := ShaderMaterial.new()
	terrain_material.shader = terrain_shader
	ground.material_override = terrain_material
	add_child(ground)

	var road := MeshInstance3D.new()
	road.name = "ASTRIONAsphaltRoad"
	road.mesh = _make_oval_road_mesh()
	road.material_override = _build_asphalt_material()
	add_child(road)

	# Subtle paired rubber deposits mark the preferred racing line without a costly decal system.
	var rubber_line := MeshInstance3D.new()
	rubber_line.name = "ASTRIONRubberizedRacingLine"
	rubber_line.mesh = _make_rubber_line_mesh()
	var rubber_material := _material(Color(0.16, 0.17, 0.18), 0.96)
	rubber_material.metallic = 0.0
	rubber_material.specular_mode = BaseMaterial3D.SPECULAR_DISABLED
	rubber_material.cull_mode = BaseMaterial3D.CULL_DISABLED
	rubber_line.material_override = rubber_material
	add_child(rubber_line)

	# Alternating racing kerbs make the track edges readable from the chase camera.
	var kerb_red := MeshInstance3D.new()
	kerb_red.name = "TrackKerbRed"
	kerb_red.mesh = _make_kerb_mesh(0)
	var kerb_red_material := _material(Color(0.82, 0.045, 0.055), 0.78)
	kerb_red_material.cull_mode = BaseMaterial3D.CULL_DISABLED
	kerb_red.material_override = kerb_red_material
	add_child(kerb_red)

	var kerb_white := MeshInstance3D.new()
	kerb_white.name = "TrackKerbWhite"
	kerb_white.mesh = _make_kerb_mesh(1)
	var kerb_white_material := _material(Color(0.92, 0.91, 0.84), 0.78)
	kerb_white_material.cull_mode = BaseMaterial3D.CULL_DISABLED
	kerb_white.material_override = kerb_white_material
	add_child(kerb_white)

	var barriers := MeshInstance3D.new()
	barriers.mesh = _make_barrier_mesh()
	var barrier_material := _material(Color(0.78, 0.8, 0.84), 0.55)
	barrier_material.cull_mode = BaseMaterial3D.CULL_DISABLED
	barriers.material_override = barrier_material
	add_child(barriers)

	# Racing circuits use clear edge references and grid boxes rather than a road-style center line.
	var edge_lines := MeshInstance3D.new()
	edge_lines.name = "TrackEdgeLines"
	edge_lines.mesh = _make_track_edge_lines_mesh()
	edge_lines.material_override = _material(Color(0.94, 0.94, 0.88), 0.58)
	add_child(edge_lines)

	var start_grid := MeshInstance3D.new()
	start_grid.name = "StartGridMarkings"
	start_grid.mesh = _make_start_grid_mesh()
	start_grid.material_override = _material(Color(0.96, 0.96, 0.9), 0.52)
	add_child(start_grid)

	var finish_line := MeshInstance3D.new()
	finish_line.mesh = _make_finish_line_mesh()
	finish_line.material_override = _material(Color(0.96, 0.96, 0.9), 0.5)
	add_child(finish_line)

func _build_asphalt_material() -> Material:
	# Prefer the bundled, CC0 Poly Haven PBR set; keep the procedural shader as an
	# offline-safe fallback for editor sessions where the optional maps are absent.
	const texture_root := "res://assets/textures/asphalt_02_2k/"
	const diffuse_path := texture_root + "asphalt_02_diff_2k.jpg"
	const normal_path := texture_root + "asphalt_02_nor_gl_2k.jpg"
	const roughness_path := texture_root + "asphalt_02_rough_2k.jpg"
	if ResourceLoader.exists(diffuse_path) and ResourceLoader.exists(normal_path) and ResourceLoader.exists(roughness_path):
		var pbr := StandardMaterial3D.new()
		pbr.albedo_texture = load(diffuse_path) as Texture2D
		pbr.albedo_color = Color(0.88, 0.88, 0.88)
		pbr.normal_enabled = true
		pbr.normal_texture = load(normal_path) as Texture2D
		pbr.normal_scale = 0.38
		pbr.roughness_texture = load(roughness_path) as Texture2D
		pbr.roughness_texture_channel = BaseMaterial3D.TEXTURE_CHANNEL_RED
		pbr.roughness = 0.88
		pbr.metallic = 0.0
		pbr.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
		pbr.cull_mode = BaseMaterial3D.CULL_DISABLED
		return pbr
	var asphalt_shader := load("res://materials/asphalt.gdshader") as Shader
	var fallback := ShaderMaterial.new()
	fallback.shader = asphalt_shader
	return fallback

func _make_rubber_line_mesh() -> ArrayMesh:
	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	var indices := PackedInt32Array()
	for wheel_track in range(2):
		var lateral := -0.82 if wheel_track == 0 else 0.82
		var base := vertices.size()
		for index in range(TRACK_SEGMENTS + 1):
			var angle := TAU * float(index) / float(TRACK_SEGMENTS)
			var center := _oval_point(angle) + _oval_side(angle) * lateral
			var side := _oval_side(angle)
			vertices.append(center + side * 0.19 + Vector3.UP * 0.043)
			vertices.append(center - side * 0.19 + Vector3.UP * 0.043)
			normals.append(Vector3.UP)
			normals.append(Vector3.UP)
			if index < TRACK_SEGMENTS:
				var first := base + index * 2
				indices.append_array(PackedInt32Array([first, first + 2, first + 1, first + 1, first + 2, first + 3]))
	var arrays: Array = []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = vertices
	arrays[Mesh.ARRAY_NORMAL] = normals
	arrays[Mesh.ARRAY_INDEX] = indices
	var rubber_mesh := ArrayMesh.new()
	rubber_mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	return rubber_mesh

func _make_oval_road_mesh() -> ArrayMesh:
	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	var indices := PackedInt32Array()
	var uvs := PackedVector2Array()
	var tangents := PackedFloat32Array()
	var total_length := 0.0
	for index in range(TRACK_SEGMENTS):
		var angle := TAU * float(index) / float(TRACK_SEGMENTS)
		var next_angle := TAU * float(index + 1) / float(TRACK_SEGMENTS)
		total_length += _oval_point(angle).distance_to(_oval_point(next_angle))
	# Round the longitudinal repeat count so the final UV meets the first at the seam.
	var longitudinal_repeats := maxf(roundf(total_length / 8.0), 1.0)
	var u_scale := longitudinal_repeats / total_length
	var distance_along := 0.0
	for index in range(TRACK_SEGMENTS):
		var angle := TAU * float(index) / float(TRACK_SEGMENTS)
		var next_angle := TAU * float(index + 1) / float(TRACK_SEGMENTS)
		var center := _oval_point(angle)
		var next_center := _oval_point(next_angle)
		var side := _oval_side(angle)
		var next_side := _oval_side(next_angle)
		var tangent := (next_center - center).normalized()
		var surface_side := (side + next_side).normalized()
		var surface_normal := tangent.cross(surface_side).normalized()
		vertices.append(center + side * ROAD_WIDTH * 0.5 + surface_normal * 0.02)
		vertices.append(center - side * ROAD_WIDTH * 0.5 + surface_normal * 0.02)
		vertices.append(next_center + next_side * ROAD_WIDTH * 0.5 + surface_normal * 0.02)
		vertices.append(next_center - next_side * ROAD_WIDTH * 0.5 + surface_normal * 0.02)
		var segment_length := center.distance_to(next_center)
		var u_start := distance_along * u_scale
		var u_end := (distance_along + segment_length) * u_scale
		var v_repeat := ROAD_WIDTH / 8.0
		uvs.append_array(PackedVector2Array([Vector2(u_start, 0.0), Vector2(u_start, v_repeat), Vector2(u_end, 0.0), Vector2(u_end, v_repeat)]))
		for unused in range(4):
			normals.append(surface_normal)
			tangents.append_array(PackedFloat32Array([tangent.x, tangent.y, tangent.z, -1.0]))
		distance_along += segment_length
		var base := index * 4
		indices.append_array(PackedInt32Array([base, base + 2, base + 1, base + 1, base + 2, base + 3]))
	var arrays: Array = []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = vertices
	arrays[Mesh.ARRAY_NORMAL] = normals
	arrays[Mesh.ARRAY_TEX_UV] = uvs
	arrays[Mesh.ARRAY_TANGENT] = tangents
	arrays[Mesh.ARRAY_INDEX] = indices
	var road_mesh := ArrayMesh.new()
	road_mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	return road_mesh

func _make_kerb_mesh(color_index: int) -> ArrayMesh:
	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	var indices := PackedInt32Array()
	# Subdivide each track segment into four curb blocks for a realistic racing pattern.
	var stripe_count := TRACK_SEGMENTS * 4
	for stripe_index in range(stripe_count):
		if stripe_index % 2 != color_index:
			continue
		var angle_a := TAU * float(stripe_index) / float(stripe_count)
		var angle_b := TAU * float(stripe_index + 1) / float(stripe_count)
		for side_sign in [-1.0, 1.0]:
			var side_a: Vector3 = _oval_side(angle_a) * side_sign
			var side_b: Vector3 = _oval_side(angle_b) * side_sign
			var inner_a: Vector3 = _oval_point(angle_a) + side_a * (ROAD_WIDTH * 0.5 - 0.05) + Vector3.UP * 0.075
			var outer_a: Vector3 = _oval_point(angle_a) + side_a * (ROAD_WIDTH * 0.5 + 1.05) + Vector3.UP * 0.075
			var inner_b: Vector3 = _oval_point(angle_b) + side_b * (ROAD_WIDTH * 0.5 - 0.05) + Vector3.UP * 0.075
			var outer_b: Vector3 = _oval_point(angle_b) + side_b * (ROAD_WIDTH * 0.5 + 1.05) + Vector3.UP * 0.075
			var base := vertices.size()
			vertices.append_array(PackedVector3Array([inner_a, outer_a, inner_b, outer_b]))
			for unused in range(4):
				normals.append(Vector3.UP)
			indices.append_array(PackedInt32Array([base, base + 1, base + 2, base + 1, base + 3, base + 2]))
	return _array_mesh(vertices, normals, indices)

func _make_barrier_mesh() -> ArrayMesh:
	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	var indices := PackedInt32Array()
	for side_sign in [-1.0, 1.0]:
		for index in range(TRACK_SEGMENTS):
			var angle := TAU * float(index) / float(TRACK_SEGMENTS)
			var next_angle := TAU * float(index + 1) / float(TRACK_SEGMENTS)
			var edge_a: Vector3 = _oval_point(angle) + _oval_side(angle) * side_sign * ROAD_WIDTH * 0.5
			var edge_b: Vector3 = _oval_point(next_angle) + _oval_side(next_angle) * side_sign * ROAD_WIDTH * 0.5
			var inward: Vector3 = -_oval_side(angle) * side_sign
			var base := vertices.size()
			vertices.append(edge_a + Vector3.UP * 0.03)
			vertices.append(edge_b + Vector3.UP * 0.03)
			vertices.append(edge_a + Vector3.UP * 1.0)
			vertices.append(edge_b + Vector3.UP * 1.0)
			for unused in range(4):
				normals.append(inward)
			indices.append_array(PackedInt32Array([base, base + 1, base + 2, base + 1, base + 3, base + 2]))
	return _array_mesh(vertices, normals, indices)

func _make_center_markings_mesh() -> ArrayMesh:
	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	var indices := PackedInt32Array()
	for index in range(0, TRACK_SEGMENTS, 4):
		var angle_a := TAU * (float(index) + 0.25) / float(TRACK_SEGMENTS)
		var angle_b := TAU * (float(index) + 1.8) / float(TRACK_SEGMENTS)
		var center_a := _oval_point(angle_a) + Vector3.UP * 0.055
		var center_b := _oval_point(angle_b) + Vector3.UP * 0.055
		var side_a := _oval_side(angle_a) * 0.12
		var side_b := _oval_side(angle_b) * 0.12
		var base := vertices.size()
		vertices.append(center_a + side_a)
		vertices.append(center_a - side_a)
		vertices.append(center_b + side_b)
		vertices.append(center_b - side_b)
		for unused in range(4):
			normals.append(Vector3.UP)
		indices.append_array(PackedInt32Array([base, base + 2, base + 1, base + 1, base + 2, base + 3]))
	return _array_mesh(vertices, normals, indices)

func _make_track_edge_lines_mesh() -> ArrayMesh:
	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	var indices := PackedInt32Array()
	for index in range(TRACK_SEGMENTS):
		var angle_a := TAU * float(index) / float(TRACK_SEGMENTS)
		var angle_b := TAU * float(index + 1) / float(TRACK_SEGMENTS)
		for side_sign in [-1.0, 1.0]:
			var side_a: Vector3 = _oval_side(angle_a)
			var side_b: Vector3 = _oval_side(angle_b)
			var center_a: Vector3 = _oval_point(angle_a) + side_a * side_sign * (ROAD_WIDTH * 0.5 - 0.32) + Vector3.UP * 0.06
			var center_b: Vector3 = _oval_point(angle_b) + side_b * side_sign * (ROAD_WIDTH * 0.5 - 0.32) + Vector3.UP * 0.06
			var base := vertices.size()
			vertices.append_array(PackedVector3Array([
				center_a + side_a * 0.075, center_a - side_a * 0.075,
				center_b + side_b * 0.075, center_b - side_b * 0.075
			]))
			for unused in range(4):
				normals.append(Vector3.UP)
			indices.append_array(PackedInt32Array([base, base + 2, base + 1, base + 1, base + 2, base + 3]))
	return _array_mesh(vertices, normals, indices)

func _make_start_grid_mesh() -> ArrayMesh:
	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	var indices := PackedInt32Array()
	var angle := -PI * 0.5
	var center := _oval_point(angle) + Vector3.UP * 0.065
	var tangent := _oval_tangent(angle)
	var side := _oval_side(angle)
	# Six staggered starting boxes: two lanes across, three rows deep.
	for row_index in range(3):
		for lane_index in range(2):
			var lane_offset := -4.0 if lane_index == 0 else 4.0
			var box_center := center - tangent * (2.8 + float(row_index) * 3.1) + side * lane_offset
			var half_width := side * 1.18
			var half_length := tangent * 0.62
			var base := vertices.size()
			vertices.append_array(PackedVector3Array([
				box_center + half_width + half_length,
				box_center - half_width + half_length,
				box_center + half_width - half_length,
				box_center - half_width - half_length
			]))
			for unused in range(4):
				normals.append(Vector3.UP)
			indices.append_array(PackedInt32Array([base, base + 2, base + 1, base + 1, base + 2, base + 3]))
	return _array_mesh(vertices, normals, indices)

func _make_finish_line_mesh() -> ArrayMesh:
	var angle := -PI * 0.5
	var center := _oval_point(angle) + Vector3.UP * 0.05
	var side := _oval_side(angle) * ROAD_WIDTH * 0.5
	var tangent := _oval_tangent(angle) * 0.9
	var vertices := PackedVector3Array([
		center + side + tangent,
		center - side + tangent,
		center + side - tangent,
		center - side - tangent
	])
	var normals := PackedVector3Array([Vector3.UP, Vector3.UP, Vector3.UP, Vector3.UP])
	var indices := PackedInt32Array([0, 2, 1, 1, 2, 3])
	return _array_mesh(vertices, normals, indices)

func _array_mesh(vertices: PackedVector3Array, normals: PackedVector3Array, indices: PackedInt32Array) -> ArrayMesh:
	var arrays: Array = []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = vertices
	arrays[Mesh.ARRAY_NORMAL] = normals
	arrays[Mesh.ARRAY_INDEX] = indices
	var result := ArrayMesh.new()
	result.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	return result

static func calculate_track_elevation(angle: float) -> float:
	# Two smooth, overlapping elevation waves create a gentle hill and compression without sharp grade changes.
	return TRACK_ELEVATION_MAJOR * sin(angle) + TRACK_ELEVATION_MINOR * sin(angle * 3.0)

static func calculate_track_elevation_slope(angle: float) -> float:
	return TRACK_ELEVATION_MAJOR * cos(angle) + TRACK_ELEVATION_MINOR * 3.0 * cos(angle * 3.0)

static func calculate_track_bank(angle: float) -> float:
	# A restrained 3-degree banking envelope supports the visual racing line without destabilizing arcade handling.
	return sin(angle * 2.0) * TRACK_BANK_AMPLITUDE

func _oval_point(angle: float) -> Vector3:
	return Vector3(TRACK_RADIUS_X * cos(angle), calculate_track_elevation(angle), TRACK_RADIUS_Z * sin(angle))

func _oval_tangent(angle: float) -> Vector3:
	return Vector3(-TRACK_RADIUS_X * sin(angle), calculate_track_elevation_slope(angle), TRACK_RADIUS_Z * cos(angle)).normalized()

func _oval_side(angle: float) -> Vector3:
	var tangent := _oval_tangent(angle)
	# Positive lateral offset and positive steering both mean the driver's left.
	# Rotate the horizontal left vector around the 3D tangent to form the banked road cross-section.
	var flat_side := Vector3(tangent.z, 0.0, -tangent.x).normalized()
	return flat_side.rotated(tangent, calculate_track_bank(angle)).normalized()

func _make_faceted_conifer_crown_mesh(base_radius: float, height: float, phase: float) -> ArrayMesh:
	# Asymmetric, layered boughs break the repeated traffic-cone silhouette.
	# A small deterministic radial wave gives every tier a natural faceted edge.
	var surface := SurfaceTool.new()
	surface.begin(Mesh.PRIMITIVE_TRIANGLES)
	var ring_heights: Array[float] = [-height * 0.5, -height * 0.12, height * 0.22, height * 0.5]
	var ring_radii: Array[float] = [base_radius * 0.76, base_radius, base_radius * 0.46, 0.0]
	var segments := 11
	for ring in range(ring_heights.size() - 1):
		for segment in range(segments):
			var next_segment := (segment + 1) % segments
			var angle0 := TAU * float(segment) / float(segments) + phase
			var angle1 := TAU * float(next_segment) / float(segments) + phase
			var wave0 := 1.0 + 0.13 * sin(float(segment) * 2.7 + phase + float(ring) * 1.3)
			var wave1 := 1.0 + 0.13 * sin(float(next_segment) * 2.7 + phase + float(ring) * 1.3)
			var lower0 := Vector3(cos(angle0) * ring_radii[ring] * wave0, ring_heights[ring], sin(angle0) * ring_radii[ring] * wave0)
			var lower1 := Vector3(cos(angle1) * ring_radii[ring] * wave1, ring_heights[ring], sin(angle1) * ring_radii[ring] * wave1)
			var upper0 := Vector3(cos(angle0) * ring_radii[ring + 1] * wave0, ring_heights[ring + 1], sin(angle0) * ring_radii[ring + 1] * wave0)
			var upper1 := Vector3(cos(angle1) * ring_radii[ring + 1] * wave1, ring_heights[ring + 1], sin(angle1) * ring_radii[ring + 1] * wave1)
			# Separate triangles preserve crisp low-poly facets under venue lighting.
			surface.add_vertex(lower0); surface.add_vertex(upper1); surface.add_vertex(lower1)
			surface.add_vertex(lower0); surface.add_vertex(upper0); surface.add_vertex(upper1)
	var bottom_center := Vector3(0.0, ring_heights[0], 0.0)
	for segment in range(segments):
		var next_segment := (segment + 1) % segments
		var angle0 := TAU * float(segment) / float(segments) + phase
		var angle1 := TAU * float(next_segment) / float(segments) + phase
		var edge0 := Vector3(cos(angle0) * ring_radii[0], ring_heights[0], sin(angle0) * ring_radii[0])
		var edge1 := Vector3(cos(angle1) * ring_radii[0], ring_heights[0], sin(angle1) * ring_radii[0])
		surface.add_vertex(bottom_center); surface.add_vertex(edge1); surface.add_vertex(edge0)
	surface.generate_normals()
	return surface.commit()

func _build_scenery() -> void:
	# Instanced low-poly trees keep scenery draw calls low on mobile.
	var trunk_mesh := CylinderMesh.new()
	trunk_mesh.top_radius = 0.24
	trunk_mesh.bottom_radius = 0.42
	trunk_mesh.height = 4.0
	trunk_mesh.radial_segments = 6

	# Layered tapered crowns replace the old round lollipop foliage with a
	# deliberate conifer silhouette while keeping the entire tree system instanced.
	var crown_mesh := _make_faceted_conifer_crown_mesh(2.25, 4.6, 1.0)
	var upper_crown_mesh := _make_faceted_conifer_crown_mesh(1.62, 3.2, 2.4)

	var tree_count := TRACK_SEGMENTS
	var trunks := MultiMesh.new()
	trunks.transform_format = MultiMesh.TRANSFORM_3D
	trunks.mesh = trunk_mesh
	trunks.instance_count = tree_count

	var crowns := MultiMesh.new()
	crowns.transform_format = MultiMesh.TRANSFORM_3D
	crowns.mesh = crown_mesh
	# Configure optional instance channels before allocating the instance buffer.
	crowns.use_colors = true
	crowns.instance_count = tree_count
	var upper_crowns := MultiMesh.new()
	upper_crowns.transform_format = MultiMesh.TRANSFORM_3D
	upper_crowns.mesh = upper_crown_mesh
	upper_crowns.use_colors = true
	upper_crowns.instance_count = tree_count
	var foliage_tones: Array[Color] = [
		Color(0.055, 0.25, 0.105),
		Color(0.075, 0.31, 0.13),
		Color(0.105, 0.34, 0.15),
		Color(0.065, 0.285, 0.17)
	]

	var instance_index := 0
	for index in range(0, TRACK_SEGMENTS, 2):
		var angle := TAU * float(index) / float(TRACK_SEGMENTS)
		for side_sign in [-1.0, 1.0]:
			var tree_position: Vector3 = _oval_point(angle) + _oval_side(angle) * side_sign * (ROAD_WIDTH * 0.5 + 22.0)
			var scale_factor := 1.0 + float((index + instance_index) % 3) * 0.08
			var trunk_transform := Transform3D(Basis().scaled(Vector3(scale_factor, scale_factor, scale_factor)), tree_position + Vector3.UP * 2.0)
			var crown_transform := Transform3D(Basis().scaled(Vector3(scale_factor, scale_factor, scale_factor)), tree_position + Vector3.UP * 5.0)
			var upper_crown_transform := Transform3D(Basis().scaled(Vector3(scale_factor * 0.78, scale_factor * 0.78, scale_factor * 0.78)), tree_position + Vector3.UP * 6.25)
			var foliage_tone := foliage_tones[(index + instance_index) % foliage_tones.size()]
			trunks.set_instance_transform(instance_index, trunk_transform)
			crowns.set_instance_transform(instance_index, crown_transform)
			crowns.set_instance_color(instance_index, foliage_tone)
			upper_crowns.set_instance_transform(instance_index, upper_crown_transform)
			upper_crowns.set_instance_color(instance_index, foliage_tone.lightened(0.08))
			instance_index += 1

	var trunk_instance := MultiMeshInstance3D.new()
	trunk_instance.name = "TreeTrunks"
	trunk_instance.multimesh = trunks
	trunk_instance.material_override = _material(Color(0.22, 0.12, 0.07), 0.95)
	add_child(trunk_instance)

	var foliage_material := _material(Color.WHITE, 0.92)
	foliage_material.vertex_color_use_as_albedo = true
	var crown_instance := MultiMeshInstance3D.new()
	crown_instance.name = "TreeCanopies"
	crown_instance.multimesh = crowns
	crown_instance.material_override = foliage_material
	add_child(crown_instance)
	var upper_crown_instance := MultiMeshInstance3D.new()
	upper_crown_instance.name = "TreeCanopyUpperLayers"
	upper_crown_instance.multimesh = upper_crowns
	upper_crown_instance.material_override = foliage_material
	add_child(upper_crown_instance)

func _make_faceted_mountain_ridge() -> ArrayMesh:
	# A low-poly ridge uses a broken, multi-peak crest instead of a cone.
	# Six profile stations create varied shoulders and saddles along its length.
	var crest_profile: Array[float] = [0.58, 0.82, 0.63, 1.0, 0.72, 0.91, 0.56]
	var surface := SurfaceTool.new()
	surface.begin(Mesh.PRIMITIVE_TRIANGLES)
	var half_length := 18.0
	var half_width := 17.0
	var peak_height := 25.0
	for index in range(crest_profile.size() - 1):
		var x0 := -half_length + 2.0 * half_length * float(index) / float(crest_profile.size() - 1)
		var x1 := -half_length + 2.0 * half_length * float(index + 1) / float(crest_profile.size() - 1)
		var y0 := crest_profile[index] * peak_height
		var y1 := crest_profile[index + 1] * peak_height
		var left0 := Vector3(x0, 0.0, -half_width)
		var left1 := Vector3(x1, 0.0, -half_width)
		var crest0 := Vector3(x0, y0, 0.0)
		var crest1 := Vector3(x1, y1, 0.0)
		var right0 := Vector3(x0, 0.0, half_width)
		var right1 := Vector3(x1, 0.0, half_width)
		# Left-facing and right-facing slopes are separately wound for outward normals.
		surface.add_vertex(left0); surface.add_vertex(crest1); surface.add_vertex(left1)
		surface.add_vertex(left0); surface.add_vertex(crest0); surface.add_vertex(crest1)
		surface.add_vertex(crest0); surface.add_vertex(right1); surface.add_vertex(crest1)
		surface.add_vertex(crest0); surface.add_vertex(right0); surface.add_vertex(right1)
	var first_left := Vector3(-half_length, 0.0, -half_width)
	var first_crest := Vector3(-half_length, crest_profile[0] * peak_height, 0.0)
	var first_right := Vector3(-half_length, 0.0, half_width)
	var last_x := half_length
	var last_left := Vector3(last_x, 0.0, -half_width)
	var last_crest := Vector3(last_x, crest_profile.back() * peak_height, 0.0)
	var last_right := Vector3(last_x, 0.0, half_width)
	surface.add_vertex(first_left); surface.add_vertex(first_right); surface.add_vertex(first_crest)
	surface.add_vertex(last_left); surface.add_vertex(last_crest); surface.add_vertex(last_right)
	surface.generate_normals()
	return surface.commit()

func _build_distant_landscape() -> void:
	# Layered low-poly ridges give the circuit a varied, natural night horizon.
	var mountain_mesh := _make_faceted_mountain_ridge()
	var mountain_instances := MultiMesh.new()
	mountain_instances.transform_format = MultiMesh.TRANSFORM_3D
	mountain_instances.use_colors = true
	mountain_instances.mesh = mountain_mesh
	mountain_instances.instance_count = 24
	var mountain_colors: Array[Color] = [
		Color(0.09, 0.13, 0.17), Color(0.11, 0.15, 0.19),
		Color(0.13, 0.17, 0.21), Color(0.075, 0.115, 0.16)
	]
	for index in range(24):
		var angle := TAU * float(index) / 24.0
		var height_scale := 0.72 + float((index * 7) % 9) * 0.075
		var width_scale := 0.78 + float((index * 5) % 6) * 0.09
		var mountain_position := Vector3(cos(angle) * 258.0, -0.5, sin(angle) * 258.0)
		var mountain_basis := Basis(Vector3.UP, angle * 0.37 + float(index % 3) * 0.19).scaled(Vector3(width_scale, height_scale, width_scale))
		mountain_instances.set_instance_transform(index, Transform3D(mountain_basis, mountain_position))
		mountain_instances.set_instance_color(index, mountain_colors[index % mountain_colors.size()])
	var mountains := MultiMeshInstance3D.new()
	mountains.name = "DistantMountainRing"
	mountains.multimesh = mountain_instances
	var mountain_material := _material(Color.WHITE, 1.0)
	mountain_material.vertex_color_use_as_albedo = true
	mountains.material_override = mountain_material
	add_child(mountains)

	# Slim paired circuit light poles add scale and recognizable race-venue detail.
	var pole_mesh := CylinderMesh.new()
	pole_mesh.top_radius = 0.09
	pole_mesh.bottom_radius = 0.16
	pole_mesh.height = 12.0
	pole_mesh.radial_segments = 6
	var pole_instances := MultiMesh.new()
	pole_instances.transform_format = MultiMesh.TRANSFORM_3D
	pole_instances.mesh = pole_mesh
	pole_instances.instance_count = 16
	var fixture_mesh := BoxMesh.new()
	fixture_mesh.size = Vector3(1.8, 0.28, 0.62)
	var fixture_instances := MultiMesh.new()
	fixture_instances.transform_format = MultiMesh.TRANSFORM_3D
	fixture_instances.mesh = fixture_mesh
	fixture_instances.instance_count = 16
	for index in range(8):
		var angle := TAU * float(index) / 8.0
		for side_index in range(2):
			var instance_index := index * 2 + side_index
			var side_sign := -1.0 if side_index == 0 else 1.0
			var pole_position := _oval_point(angle) + _oval_side(angle) * side_sign * (ROAD_WIDTH * 0.5 + 13.0)
			pole_instances.set_instance_transform(instance_index, Transform3D(Basis(), pole_position + Vector3.UP * 6.0))
			fixture_instances.set_instance_transform(instance_index, Transform3D(Basis(), pole_position + Vector3.UP * 12.0))
	var poles := MultiMeshInstance3D.new()
	poles.name = "CircuitLightPoles"
	poles.multimesh = pole_instances
	poles.material_override = _material(Color(0.24, 0.29, 0.34), 0.48)
	add_child(poles)
	var fixtures := MultiMeshInstance3D.new()
	fixtures.name = "CircuitLightFixtures"
	fixtures.multimesh = fixture_instances
	var fixture_material := _material(Color(0.7, 0.82, 1.0), 0.28)
	fixture_material.emission_enabled = true
	fixture_material.emission = Color(0.32, 0.48, 0.72)
	fixture_material.emission_energy_multiplier = 0.7
	fixtures.material_override = fixture_material
	add_child(fixtures)


func _build_city_skyline() -> void:
	# Original illuminated skyline: high-rise silhouettes and thousands of batched
	# emissive windows create a dense night-race backdrop without per-window nodes.
	var building_mesh := BoxMesh.new()
	building_mesh.size = Vector3(1.0, 1.0, 1.0)
	var building_batch := MultiMesh.new()
	building_batch.transform_format = MultiMesh.TRANSFORM_3D
	building_batch.use_colors = true
	building_batch.mesh = building_mesh
	const BUILDING_COUNT := 42
	building_batch.instance_count = BUILDING_COUNT
	var building_palette: Array[Color] = [
		Color(0.075, 0.09, 0.13), Color(0.095, 0.11, 0.15),
		Color(0.12, 0.13, 0.17), Color(0.065, 0.08, 0.12)
	]
	var window_mesh := BoxMesh.new()
	window_mesh.size = Vector3(1.02, 1.12, 0.09)
	var warm_transforms: Array[Transform3D] = []
	var cool_transforms: Array[Transform3D] = []
	var minimum_window_height := INF
	var maximum_window_height := -INF
	var architectural_transforms: Array[Transform3D] = []
	var architectural_colors: Array[Color] = []
	for index in range(BUILDING_COUNT):
		var angle := TAU * float(index) / float(BUILDING_COUNT)
		var radius := 224.0 + float((index * 13) % 7) * 8.0
		var width := 10.0 + float((index * 7) % 5) * 2.4
		var depth := 9.0 + float((index * 11) % 4) * 2.0
		var height := 22.0 + float((index * 17) % 13) * 2.5
		var center := Vector3(cos(angle) * radius, height * 0.5 - 0.5, sin(angle) * radius)
		var facing := Basis(Vector3.UP, PI * 0.5 - angle)
		var building_basis := facing.scaled(Vector3(width, height, depth))
		building_batch.set_instance_transform(index, Transform3D(building_basis, center))
		building_batch.set_instance_color(index, building_palette[index % building_palette.size()])
		# Roof caps, facade fins and sparse aerial beacons break up the repeated box silhouettes.
		var roof_position := center + Vector3.UP * (height * 0.5 + 0.34)
		architectural_transforms.append(Transform3D(facing.scaled(Vector3(width * 1.08, 0.68, depth * 1.08)), roof_position))
		architectural_colors.append(Color(0.16, 0.22, 0.31))
		for fin_side in [-1.0, 1.0]:
			var fin_local := Vector3(fin_side * width * 0.43, 0.0, -depth * 0.5 - 0.11)
			var fin_position := center + facing * fin_local
			architectural_transforms.append(Transform3D(facing.scaled(Vector3(0.2, height * 0.94, 0.16)), fin_position))
			architectural_colors.append(Color(0.12, 0.34, 0.48))
		if index % 3 == 0:
			var beacon_height := maxf(height * 0.2, 4.0)
			var beacon_position := center + Vector3.UP * (height * 0.5 + beacon_height * 0.5 + 0.55)
			architectural_transforms.append(Transform3D(facing.scaled(Vector3(0.16, beacon_height, 0.16)), beacon_position))
			architectural_colors.append(Color(0.95, 0.58, 0.24))
		var floors := int(height / 2.6)
		# Fine facade articulation turns the skyline from plain boxes into readable
		# glass-and-steel towers. Horizontal spandrels and vertical mullions share
		# the existing architecture MultiMesh, adding no per-window scene nodes.
		for floor_index in range(floors + 1):
			var band_y := 1.05 + float(floor_index) * 2.6
			var band_position := center + facing * Vector3(0.0, band_y, -depth * 0.5 - 0.13)
			architectural_transforms.append(Transform3D(facing.scaled(Vector3(width * 0.94, 0.12, 0.18)), band_position))
			architectural_colors.append(Color(0.075, 0.12, 0.17))
		for mullion_index in range(5):
			var mullion_x := (float(mullion_index) - 2.0) * width * 0.22
			var mullion_position := center + facing * Vector3(mullion_x, 0.0, -depth * 0.5 - 0.14)
			architectural_transforms.append(Transform3D(facing.scaled(Vector3(0.105, height * 0.91, 0.16)), mullion_position))
			architectural_colors.append(Color(0.11, 0.17, 0.23))
		for floor_index in range(floors):
			var window_y := 1.7 + float(floor_index) * 2.45
			for column_index in range(3):
				if (index * 17 + floor_index * 5 + column_index * 3) % 5 == 0:
					continue
				# Front facade: three vertical bays of recessed illuminated glazing.
				var front_local := Vector3((float(column_index) - 1.0) * width * 0.27, 0.0, -depth * 0.5 - 0.06)
				var front_position := center + facing * Vector3(front_local.x, window_y - center.y, front_local.z)
				var front_transform := Transform3D(facing, front_position)
				# Wrap the same floor grid around both side elevations. The rotated
				# window basis keeps each pane flush with the side wall, not floating.
				var side_basis := facing * Basis(Vector3.UP, PI * 0.5)
				for side_sign in [-1.0, 1.0]:
					var side_local := Vector3(side_sign * (width * 0.5 + 0.055), window_y - center.y, (float(column_index) - 1.0) * depth * 0.27)
					var side_position := center + facing * side_local
					var side_transform := Transform3D(side_basis, side_position)
					var side_key := index + floor_index + column_index + int(side_sign)
					if side_key % 4 == 0:
						cool_transforms.append(side_transform)
					else:
						warm_transforms.append(side_transform)
				minimum_window_height = minf(minimum_window_height, window_y)
				maximum_window_height = maxf(maximum_window_height, window_y)
				if (index + floor_index + column_index) % 4 == 0:
					cool_transforms.append(front_transform)
				else:
					warm_transforms.append(front_transform)
		# Side mullions and floor spandrels continue the steel rhythm around the tower.
		for side_sign in [-1.0, 1.0]:
			var side_basis := facing * Basis(Vector3.UP, PI * 0.5)
			for mullion_index in range(5):
				var local_z := (float(mullion_index) - 2.0) * depth * 0.22
				var mullion_position := center + facing * Vector3(side_sign * (width * 0.5 + 0.12), 0.0, local_z)
				architectural_transforms.append(Transform3D(side_basis.scaled(Vector3(0.105, height * 0.91, 0.16)), mullion_position))
				architectural_colors.append(Color(0.11, 0.17, 0.23))
			for floor_index in range(floors + 1):
				var band_position := center + facing * Vector3(side_sign * (width * 0.5 + 0.12), 1.05 + float(floor_index) * 2.6 - center.y, 0.0)
				architectural_transforms.append(Transform3D(side_basis.scaled(Vector3(depth * 0.94, 0.12, 0.18)), band_position))
				architectural_colors.append(Color(0.075, 0.12, 0.17))
	var facade_material := _material(Color.WHITE, 0.82)
	facade_material.vertex_color_use_as_albedo = true
	var buildings := MultiMeshInstance3D.new()
	buildings.name = "ASTRIONCityBuildings"
	buildings.multimesh = building_batch
	buildings.material_override = facade_material
	add_child(buildings)

	var architecture_mesh := BoxMesh.new()
	var architecture_batch := MultiMesh.new()
	architecture_batch.transform_format = MultiMesh.TRANSFORM_3D
	architecture_batch.use_colors = true
	architecture_batch.mesh = architecture_mesh
	architecture_batch.instance_count = architectural_transforms.size()
	for index in range(architectural_transforms.size()):
		architecture_batch.set_instance_transform(index, architectural_transforms[index])
		architecture_batch.set_instance_color(index, architectural_colors[index])
	var architecture_material := _material(Color.WHITE, 0.38)
	architecture_material.metallic = 0.52
	architecture_material.vertex_color_use_as_albedo = true
	var architecture := MultiMeshInstance3D.new()
	architecture.name = "ASTRIONCityArchitectureDetails"
	architecture.multimesh = architecture_batch
	architecture.material_override = architecture_material
	add_child(architecture)

	var warm_batch := MultiMesh.new()
	warm_batch.transform_format = MultiMesh.TRANSFORM_3D
	warm_batch.mesh = window_mesh
	warm_batch.instance_count = warm_transforms.size()
	for index in range(warm_transforms.size()):
		warm_batch.set_instance_transform(index, warm_transforms[index])
	var warm_material := StandardMaterial3D.new()
	warm_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	warm_material.albedo_color = Color(1.0, 0.67, 0.29)
	warm_material.emission_enabled = true
	warm_material.emission = Color(1.0, 0.48, 0.13)
	warm_material.emission_energy_multiplier = 4.2
	var warm_windows := MultiMeshInstance3D.new()
	warm_windows.name = "CityWindowsWarm"
	warm_windows.multimesh = warm_batch
	warm_windows.material_override = warm_material
	warm_windows.set_meta("minimum_window_height", minimum_window_height)
	warm_windows.set_meta("maximum_window_height", maximum_window_height)
	add_child(warm_windows)

	var cool_batch := MultiMesh.new()
	cool_batch.transform_format = MultiMesh.TRANSFORM_3D
	cool_batch.mesh = window_mesh
	cool_batch.instance_count = cool_transforms.size()
	for index in range(cool_transforms.size()):
		cool_batch.set_instance_transform(index, cool_transforms[index])
	var cool_material := StandardMaterial3D.new()
	cool_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	cool_material.albedo_color = Color(0.18, 0.68, 1.0)
	cool_material.emission_enabled = true
	cool_material.emission = Color(0.035, 0.34, 1.0)
	cool_material.emission_energy_multiplier = 3.8
	var cool_windows := MultiMeshInstance3D.new()
	cool_windows.name = "CityWindowsCool"
	cool_windows.multimesh = cool_batch
	cool_windows.material_override = cool_material
	add_child(cool_windows)


func _build_track_lighting() -> void:
	# Four broad, shadowless pools of practical circuit light illuminate the
	# racing surface. Emissive fixtures remain visible between the light pools.
	var lighting := Node3D.new()
	lighting.name = "ASTRIONTrackLighting"
	add_child(lighting)
	for index in range(8):
		var angle := TAU * float(index) / 8.0
		var light := OmniLight3D.new()
		light.name = "CircuitFloodlight" + str(index + 1)
		light.position = _oval_point(angle) + Vector3.UP * 10.5
		light.light_color = Color(0.72, 0.82, 1.0)
		light.light_energy = 5.5
		light.omni_range = 70.0
		light.omni_attenuation = 1.25
		light.shadow_enabled = false
		lighting.add_child(light)


func _build_circuit_reflection_probe() -> void:
	# One low-resolution, one-shot cubemap gives metallic bodywork environment reflections.
	var probe := ReflectionProbe.new()
	probe.name = "ASTRIONCircuitReflectionProbe"
	probe.position = Vector3(0.0, 10.0, 0.0)
	probe.size = Vector3(300.0, 64.0, 400.0)
	probe.mesh_lod_threshold = 1.5
	probe.max_distance = 260.0
	probe.update_mode = ReflectionProbe.UPDATE_ONCE
	probe.box_projection = true
	probe.enable_shadows = false
	add_child(probe)

func _build_venue() -> void:
	# A compact pit complex and grandstand turn the empty oval into a recognisable
	# race venue. Repeated seats are batched into one MultiMesh for mobile efficiency.
	var building := Node3D.new()
	building.name = "ASTRIONPitComplex"
	building.position = Vector3(0.0, 0.0, -190.0)
	add_child(building)

	# Dedicated pit lane parallels the start straight, separated from the racing surface.
	var pit_lane := Node3D.new()
	pit_lane.name = "ASTRIONPitLane"
	pit_lane.position = Vector3(0.0, 0.0, -174.5)
	add_child(pit_lane)
	var lane_surface := MeshInstance3D.new()
	var lane_surface_mesh := BoxMesh.new()
	lane_surface_mesh.size = Vector3(104.0, 0.08, 6.0)
	lane_surface.mesh = lane_surface_mesh
	lane_surface.position.y = 0.02
	lane_surface.material_override = _material(Color(0.105, 0.12, 0.145), 0.82)
	pit_lane.add_child(lane_surface)
	var pit_edge_material := _material(Color(0.96, 0.72, 0.12), 0.62)
	for edge_z in [-2.88, 2.88]:
		var edge_line := MeshInstance3D.new()
		var edge_mesh := BoxMesh.new()
		edge_mesh.size = Vector3(104.0, 0.045, 0.24)
		edge_line.mesh = edge_mesh
		edge_line.position = Vector3(0.0, 0.085, edge_z)
		edge_line.material_override = pit_edge_material
		pit_lane.add_child(edge_line)
	var pit_sign := Label3D.new()
	pit_sign.name = "PitLaneSign"
	pit_sign.text = "PIT LANE  •  60"
	pit_sign.font_size = 22
	pit_sign.pixel_size = 0.012
	pit_sign.modulate = Color(1.0, 0.82, 0.28)
	pit_sign.outline_size = 5
	pit_sign.outline_modulate = Color(0.035, 0.045, 0.06)
	pit_sign.position = Vector3(-39.0, 0.24, 0.0)
	pit_sign.rotation.x = -PI * 0.5
	pit_lane.add_child(pit_sign)

	var structure_material := _material(Color(0.025, 0.04, 0.065), 0.42)
	structure_material.metallic = 0.48
	var roof_material := _material(Color(0.075, 0.095, 0.12), 0.34)
	roof_material.metallic = 0.62
	var glass_material := _material(Color(0.045, 0.16, 0.23), 0.18)
	glass_material.metallic = 0.42
	var accent_material := _material(Color(0.025, 0.48, 0.88), 0.26)
	accent_material.emission_enabled = true
	accent_material.emission = Color(0.015, 0.16, 0.48)
	accent_material.emission_energy_multiplier = 1.1

	var shell := MeshInstance3D.new()
	var shell_mesh := BoxMesh.new()
	shell_mesh.size = Vector3(72.0, 10.0, 14.0)
	shell.mesh = shell_mesh
	shell.position = Vector3(0.0, 5.0, 0.0)
	shell.material_override = structure_material
	building.add_child(shell)

	var roof := MeshInstance3D.new()
	var roof_mesh := BoxMesh.new()
	roof_mesh.size = Vector3(76.0, 0.9, 17.0)
	roof.mesh = roof_mesh
	roof.position = Vector3(0.0, 10.35, 0.0)
	roof.material_override = roof_material
	building.add_child(roof)

	var window_band := MeshInstance3D.new()
	var window_mesh := BoxMesh.new()
	window_mesh.size = Vector3(68.0, 2.6, 0.18)
	window_band.mesh = window_mesh
	window_band.position = Vector3(0.0, 7.0, 7.08)
	window_band.material_override = glass_material
	building.add_child(window_band)

	var fascia := MeshInstance3D.new()
	var fascia_mesh := BoxMesh.new()
	fascia_mesh.size = Vector3(74.0, 0.42, 0.28)
	fascia.mesh = fascia_mesh
	fascia.position = Vector3(0.0, 9.45, 7.18)
	fascia.material_override = accent_material
	building.add_child(fascia)

	var venue_sign := Label3D.new()
	venue_sign.name = "VenueBranding"
	venue_sign.text = "ASTRION MOTORSPORT"
	venue_sign.font_size = 32
	venue_sign.pixel_size = 0.018
	venue_sign.modulate = Color(0.82, 0.93, 1.0)
	venue_sign.outline_size = 6
	venue_sign.outline_modulate = Color(0.015, 0.035, 0.065)
	venue_sign.position = Vector3(0.0, 8.55, 7.32)
	building.add_child(venue_sign)

	var garage_material := _material(Color(0.11, 0.14, 0.18), 0.62)
	for index in range(8):
		var garage := MeshInstance3D.new()
		var garage_mesh := BoxMesh.new()
		garage_mesh.size = Vector3(7.1, 4.2, 0.12)
		garage.mesh = garage_mesh
		garage.position = Vector3(-30.5 + float(index) * 8.7, 2.35, 7.12)
		garage.material_override = garage_material
		building.add_child(garage)
		var header := MeshInstance3D.new()
		var header_mesh := BoxMesh.new()
		header_mesh.size = Vector3(7.1, 0.16, 0.18)
		header.mesh = header_mesh
		header.position = Vector3(-30.5 + float(index) * 8.7, 4.55, 7.22)
		header.material_override = accent_material
		building.add_child(header)

	# Twin overhead LED strips and numbered bay markers make the pit building
	# legible at race speed. Geometry is batched; emissive surfaces avoid extra
	# dynamic lights and keep the mobile rendering cost predictable.
	var garage_light_material := _material(Color(0.66, 0.84, 1.0), 0.24)
	garage_light_material.emission_enabled = true
	garage_light_material.emission = Color(0.38, 0.68, 1.0)
	garage_light_material.emission_energy_multiplier = 2.4
	var garage_light_mesh := BoxMesh.new()
	garage_light_mesh.size = Vector3(5.8, 0.055, 0.22)
	var garage_light_batch := MultiMesh.new()
	garage_light_batch.transform_format = MultiMesh.TRANSFORM_3D
	garage_light_batch.mesh = garage_light_mesh
	garage_light_batch.instance_count = 16
	for bay_index in range(8):
		for strip_index in range(2):
			var strip_z := 2.1 + float(strip_index) * 2.8
			var strip_position := Vector3(-30.5 + float(bay_index) * 8.7, 9.78, strip_z)
			garage_light_batch.set_instance_transform(bay_index * 2 + strip_index, Transform3D(Basis(), strip_position))
	var garage_lights := MultiMeshInstance3D.new()
	garage_lights.name = "ASTRIONPitGarageLEDStrips"
	garage_lights.multimesh = garage_light_batch
	garage_lights.material_override = garage_light_material
	building.add_child(garage_lights)

	for bay_index in range(8):
		var bay_number := Label3D.new()
		bay_number.name = "PitGarageBayNumber" + str(bay_index + 1)
		bay_number.text = "%02d" % (bay_index + 1)
		bay_number.font_size = 34
		bay_number.pixel_size = 0.012
		bay_number.modulate = Color(0.55, 0.78, 1.0)
		bay_number.outline_size = 5
		bay_number.outline_modulate = Color(0.015, 0.035, 0.065)
		bay_number.position = Vector3(-30.5 + float(bay_index) * 8.7, 5.05, 7.34)
		building.add_child(bay_number)

	# Elevated grandstand with tiered seating, a cantilevered canopy and batched seats.
	var stand := Node3D.new()
	stand.name = "ASTRIONGrandstand"
	stand.position = Vector3(54.0, 0.0, -195.0)
	add_child(stand)

	var stand_base := MeshInstance3D.new()
	var base_mesh := BoxMesh.new()
	base_mesh.size = Vector3(66.0, 1.2, 15.0)
	stand_base.mesh = base_mesh
	stand_base.position = Vector3(0.0, 3.0, 0.0)
	stand_base.material_override = structure_material
	stand.add_child(stand_base)

	var step_material := _material(Color(0.16, 0.19, 0.23), 0.86)
	var seat_material := _material(Color.WHITE, 0.7)
	seat_material.vertex_color_use_as_albedo = true
	var seat_mesh := BoxMesh.new()
	seat_mesh.size = Vector3(0.72, 0.42, 0.48)
	var seat_batch := MultiMesh.new()
	seat_batch.transform_format = MultiMesh.TRANSFORM_3D
	seat_batch.use_colors = true
	seat_batch.mesh = seat_mesh
	seat_batch.instance_count = 12 * 42
	var seat_colors: Array[Color] = [
		Color(0.025, 0.38, 0.72), Color(0.08, 0.11, 0.16),
		Color(0.72, 0.78, 0.84), Color(0.025, 0.48, 0.82)
	]
	var seat_index := 0
	for row_index in range(12):
		for column_index in range(42):
			var x := -30.0 + float(column_index) * 1.46
			var z := -5.8 + float(row_index) * 1.05
			var y := 4.0 + float(row_index) * 0.55
			seat_batch.set_instance_transform(seat_index, Transform3D(Basis(), Vector3(x, y, z)))
			seat_batch.set_instance_color(seat_index, seat_colors[(column_index * 3 + row_index * 5) % seat_colors.size()])
			seat_index += 1

	var seats := MultiMeshInstance3D.new()
	seats.name = "GrandstandSeats"
	seats.multimesh = seat_batch
	seats.material_override = seat_material
	stand.add_child(seats)

	for row_index in range(12):
		var step := MeshInstance3D.new()
		var step_mesh := BoxMesh.new()
		step_mesh.size = Vector3(65.0, 0.22, 1.08)
		step.mesh = step_mesh
		step.position = Vector3(0.0, 3.65 + float(row_index) * 0.55, -6.0 + float(row_index) * 1.05)
		step.material_override = step_material
		stand.add_child(step)

	var canopy := MeshInstance3D.new()
	var canopy_mesh := BoxMesh.new()
	canopy_mesh.size = Vector3(70.0, 0.8, 18.0)
	canopy.mesh = canopy_mesh
	canopy.position = Vector3(0.0, 12.0, 0.0)
	canopy.material_override = roof_material
	stand.add_child(canopy)

	var canopy_edge := MeshInstance3D.new()
	var edge_mesh := BoxMesh.new()
	edge_mesh.size = Vector3(70.0, 0.32, 0.3)
	canopy_edge.mesh = edge_mesh
	canopy_edge.position = Vector3(0.0, 11.55, 9.0)
	canopy_edge.material_override = accent_material
	stand.add_child(canopy_edge)

func _build_start_arch() -> void:
	var arch := Node3D.new()
	arch.name = "ASTRIONStartFinishArch"
	arch.position = Vector3(0.0, 0.0, -TRACK_RADIUS_Z)
	add_child(arch)
	var pillar_material := _material(Color(0.025, 0.045, 0.075), 0.32)
	pillar_material.metallic = 0.55
	var accent_material := _material(Color(0.04, 0.55, 0.95), 0.24)
	accent_material.metallic = 0.35
	accent_material.emission_enabled = true
	accent_material.emission = Color(0.02, 0.22, 0.8)
	accent_material.emission_energy_multiplier = 1.4
	for x in [-11.0, 11.0]:
		var pillar := MeshInstance3D.new()
		var pillar_mesh := BoxMesh.new()
		pillar_mesh.size = Vector3(1.0, 8.0, 0.9)
		pillar.mesh = pillar_mesh
		pillar.position = Vector3(0.0, 4.0, x)
		pillar.material_override = pillar_material
		arch.add_child(pillar)
		var accent := MeshInstance3D.new()
		var accent_mesh := BoxMesh.new()
		accent_mesh.size = Vector3(1.08, 7.4, 0.12)
		accent.mesh = accent_mesh
		accent.position = Vector3(0.0, 4.0, x - signf(x) * 0.48)
		accent.material_override = accent_material
		arch.add_child(accent)
	var beam := MeshInstance3D.new()
	var beam_mesh := BoxMesh.new()
	beam_mesh.size = Vector3(1.2, 1.0, 23.0)
	beam.mesh = beam_mesh
	beam.position = Vector3(0.0, 8.0, 0.0)
	beam.material_override = pillar_material
	arch.add_child(beam)
	var sign := MeshInstance3D.new()
	var sign_mesh := BoxMesh.new()
	sign_mesh.size = Vector3(0.12, 0.58, 11.0)
	sign.mesh = sign_mesh
	sign.position = Vector3(-0.68, 8.0, 0.0)
	sign.material_override = accent_material
	arch.add_child(sign)

	start_light_red_material = _material(Color(1.0, 0.035, 0.025), 0.18)
	start_light_red_material.emission_enabled = true
	start_light_red_material.emission = Color(1.0, 0.015, 0.008)
	start_light_red_material.emission_energy_multiplier = 3.2
	start_light_green_material = _material(Color(0.04, 1.0, 0.28), 0.18)
	start_light_green_material.emission_enabled = true
	start_light_green_material.emission = Color(0.02, 1.0, 0.16)
	start_light_green_material.emission_energy_multiplier = 3.2
	for light_index in range(5):
		var start_light := MeshInstance3D.new()
		start_light.name = "RaceStartLight%02d" % light_index
		var light_mesh := SphereMesh.new()
		light_mesh.radius = 0.27
		light_mesh.height = 0.54
		start_light.mesh = light_mesh
		start_light.position = Vector3(0.0, 8.82, -4.0 + float(light_index) * 2.0)
		start_light.material_override = start_light_red_material
		arch.add_child(start_light)
		start_light_meshes.append(start_light)

	var arch_title := Label3D.new()
	arch_title.name = "StartFinishBranding"
	arch_title.text = "ASTRION  •  RACING"
	arch_title.font_size = 34
	arch_title.pixel_size = 0.014
	arch_title.modulate = Color(0.9, 0.97, 1.0)
	arch_title.outline_size = 7
	arch_title.outline_modulate = Color(0.01, 0.025, 0.05)
	# Keep the fascia branding inside the chase camera safe area.
	arch_title.position = Vector3(-0.78, 7.15, 0.0)
	arch_title.rotation.y = -PI * 0.5
	arch.add_child(arch_title)



func _load_spectral_vehicle() -> Node3D:
	# The CC0 GLB is stored as six local base64 resource chunks to keep each
	# Git blob upload manageable; this reconstructs it offline with no network.
	var encoded_glb := ""
	for part_index in range(6):
		var part_path := "res://assets/vehicles/spectral_gt_rs_game_ready.part%02d.b64" % (part_index + 1)
		var part_text := FileAccess.get_file_as_string(part_path)
		if part_text.is_empty():
			push_warning("ASTRION hero vehicle data chunk missing: " + part_path)
			return null
		encoded_glb += part_text
	var glb_bytes := Marshalls.base64_to_raw(encoded_glb)
	if glb_bytes.is_empty():
		push_warning("ASTRION hero vehicle data could not be decoded.")
		return null
	var document := GLTFDocument.new()
	var state := GLTFState.new()
	var parse_error := document.append_from_buffer(glb_bytes, "res://assets/vehicles/", state)
	if parse_error != OK:
		push_warning("ASTRION hero vehicle GLB import failed: " + error_string(parse_error))
		return null
	return document.generate_scene(state) as Node3D

func _tune_spectral_paint_materials(model: Node3D) -> void:
	# The source car uses near-black blue PBR factors that lose their body shape
	# under a night camera. Lift only its two blue paint families; preserve glass,
	# carbon, rubber, brake and emissive materials unchanged.
	for node in model.find_children("*", "MeshInstance3D", true, false):
		var mesh_instance := node as MeshInstance3D
		if mesh_instance.mesh == null:
			continue
		for surface_index in range(mesh_instance.mesh.get_surface_count()):
			var source_material := mesh_instance.get_active_material(surface_index)
			if not source_material is StandardMaterial3D:
				continue
			var source_standard := source_material as StandardMaterial3D
			var material_name := source_standard.resource_name
			if material_name not in ["Spectral Blue — Clearcoat", "Midnight Blue — Shadow Panels", "Smoked Smart Glass", "Burgundy Performance Leather"]:
				continue
			var tuned := source_standard.duplicate() as StandardMaterial3D
			match material_name:
				"Spectral Blue — Clearcoat":
					tuned.albedo_color = Color(0.055, 0.24, 0.62, source_standard.albedo_color.a)
					tuned.metallic = 0.72
					tuned.roughness = 0.23
					tuned.clearcoat_enabled = true
					tuned.clearcoat = 0.9
					tuned.clearcoat_roughness = 0.16
				"Midnight Blue — Shadow Panels":
					tuned.albedo_color = Color(0.018, 0.055, 0.15, source_standard.albedo_color.a)
					tuned.metallic = 0.58
					tuned.roughness = 0.29
				"Smoked Smart Glass":
					# Darken the panoramic glazing so the cockpit reads as a sealed
					# performance-car cabin instead of exposing bright seat shapes.
					tuned.albedo_color = Color(0.002, 0.006, 0.014, source_standard.albedo_color.a)
					tuned.metallic = 0.42
					tuned.roughness = 0.16
					tuned.clearcoat_enabled = true
					tuned.clearcoat = 0.95
					tuned.clearcoat_roughness = 0.08
				"Burgundy Performance Leather":
					# Keep the cockpit upholstery detailed but visually subordinate
					# beneath the dark panoramic roof glass.
					tuned.albedo_color = Color(0.035, 0.008, 0.012, source_standard.albedo_color.a)
					tuned.roughness = 0.72
			mesh_instance.set_surface_override_material(surface_index, tuned)

func _configure_spectral_vehicle_wheels(model: Node3D) -> void:
	_group_spectral_wheel(model, "FrontLeftWheelPivot", "Front_Left_", true)
	_group_spectral_wheel(model, "FrontRightWheelPivot", "Front_Right_", true)
	_group_spectral_wheel(model, "RearLeftWheelPivot", "Rear_Left_", false)
	_group_spectral_wheel(model, "RearRightWheelPivot", "Rear_Right_", false)

func _group_spectral_wheel(model: Node3D, pivot_name: String, prefix: String, is_front: bool) -> void:
	var tire := model.find_child(prefix + "Tire", true, false) as Node3D
	if tire == null:
		push_warning("ASTRION hero vehicle wheel component missing: " + prefix)
		return
	var pivot := Node3D.new()
	pivot.name = pivot_name
	pivot.position = tire.position
	model.add_child(pivot)
	var component_suffixes: Array[String] = [
		"Tire", "Sidewall_Bead", "Brake_Disc", "Brake_Hat", "Brake_Caliper",
		"Rim_Base", "Spoke_1", "Spoke_2", "Spoke_3", "Spoke_4", "Spoke_5", "Spoke_6",
		"Hub", "Hub_Cap", "Tire_Block_1", "Tire_Block_2", "Tire_Block_3", "Tire_Block_4"
	]
	for suffix in component_suffixes:
		var component := model.find_child(prefix + suffix, true, false) as Node3D
		if component != null:
			component.reparent(pivot, true)
	player_wheel_spin_pivots.append(pivot)
	if is_front:
		player_front_wheel_pivots.append(pivot)

func _build_drift_smoke() -> void:
	# Two bounded GPU emitters keep drift feedback inexpensive on the mobile renderer.
	var smoke_material := StandardMaterial3D.new()
	smoke_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	smoke_material.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	smoke_material.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	smoke_material.albedo_color = Color(0.62, 0.7, 0.8, 0.32)
	var smoke_quad := QuadMesh.new()
	smoke_quad.size = Vector2(0.46, 0.46)
	smoke_quad.material = smoke_material
	for x in [-0.94, 0.94]:
		var smoke := GPUParticles3D.new()
		smoke.name = "ASTRIONRearTireSmoke"
		smoke.position = Vector3(x, 0.08, 1.32)
		smoke.amount = 12
		smoke.lifetime = 0.58
		smoke.explosiveness = 0.0
		smoke.randomness = 0.62
		smoke.emitting = false
		var process_material := ParticleProcessMaterial.new()
		process_material.direction = Vector3(0.0, 0.28, 1.0)
		process_material.spread = 24.0
		process_material.gravity = Vector3(0.0, 0.42, 0.0)
		process_material.initial_velocity_min = 0.45
		process_material.initial_velocity_max = 1.35
		process_material.scale_min = 0.18
		process_material.scale_max = 0.42
		process_material.color = Color(0.62, 0.7, 0.8, 0.32)
		smoke.process_material = process_material
		smoke.draw_pass_1 = smoke_quad
		car.add_child(smoke)
		tire_smoke_emitters.append(smoke)

func _build_wet_tire_spray() -> void:
	# Two small GPU emitters add localized water spray only when the tires cross puddles.
	var spray_material := StandardMaterial3D.new()
	spray_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	spray_material.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	spray_material.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	spray_material.albedo_color = Color(0.36, 0.72, 0.94, 0.34)
	var spray_quad := QuadMesh.new()
	spray_quad.size = Vector2(0.14, 0.14)
	spray_quad.material = spray_material
	for x in [-0.94, 0.94]:
		var spray := GPUParticles3D.new()
		spray.name = "ASTRIONRearTireWaterSpray"
		spray.position = Vector3(x, 0.1, 1.32)
		spray.amount = 10
		spray.lifetime = 0.34
		spray.explosiveness = 0.0
		spray.randomness = 0.48
		spray.emitting = false
		var process_material := ParticleProcessMaterial.new()
		process_material.direction = Vector3(0.0, 0.12, 1.0)
		process_material.spread = 30.0
		process_material.gravity = Vector3(0.0, -1.1, 0.0)
		process_material.initial_velocity_min = 1.1
		process_material.initial_velocity_max = 2.8
		process_material.scale_min = 0.05
		process_material.scale_max = 0.13
		process_material.color = Color(0.36, 0.72, 0.94, 0.34)
		spray.process_material = process_material
		spray.draw_pass_1 = spray_quad
		car.add_child(spray)
		tire_spray_emitters.append(spray)

func _build_opponent_wet_tire_spray(opponent: Node3D) -> Array[GPUParticles3D]:
	# Keep rival spray restrained and local to the rear tyres; no spray on dry asphalt.
	var emitters: Array[GPUParticles3D] = []
	var spray_material := StandardMaterial3D.new()
	spray_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	spray_material.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	spray_material.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	spray_material.albedo_color = Color(0.36, 0.72, 0.94, 0.28)
	var spray_quad := QuadMesh.new()
	spray_quad.size = Vector2(0.12, 0.12)
	spray_quad.material = spray_material
	for x in [-0.96, 0.96]:
		var spray := GPUParticles3D.new()
		spray.name = "ASTRIONOpponentRearTireWaterSpray"
		spray.position = Vector3(x, 0.1, 1.3)
		spray.amount = 8
		spray.lifetime = 0.34
		spray.explosiveness = 0.0
		spray.randomness = 0.48
		spray.emitting = false
		var process_material := ParticleProcessMaterial.new()
		process_material.direction = Vector3(0.0, 0.12, 1.0)
		process_material.spread = 30.0
		process_material.gravity = Vector3(0.0, -1.1, 0.0)
		process_material.initial_velocity_min = 1.0
		process_material.initial_velocity_max = 2.4
		process_material.scale_min = 0.045
		process_material.scale_max = 0.11
		process_material.color = Color(0.36, 0.72, 0.94, 0.28)
		spray.process_material = process_material
		spray.draw_pass_1 = spray_quad
		opponent.add_child(spray)
		emitters.append(spray)
	return emitters

func _build_spectral_brake_lights() -> void:
	# The imported GLB's tail optics remain art-driven; these ASTRION-owned emissive
	# brake strips provide a reliable, reactive stop-light signal across renderers.
	player_brake_light_material = _material(Color(0.8, 0.025, 0.035), 0.2)
	player_brake_light_material.emission_enabled = true
	player_brake_light_material.emission = Color(0.7, 0.015, 0.02)
	player_brake_light_material.emission_energy_multiplier = 0.8
	for x in [-0.72, 0.72]:
		var lamp := MeshInstance3D.new()
		lamp.name = "ASTRIONReactiveBrakeLamp"
		var lamp_mesh := BoxMesh.new()
		lamp_mesh.size = Vector3(0.42, 0.085, 0.055)
		lamp.mesh = lamp_mesh
		lamp.position = Vector3(x, 0.39, 2.22)
		lamp.material_override = player_brake_light_material
		car.add_child(lamp)
		player_brake_lights.append(lamp)

func _build_spectral_nitro_flames() -> void:
	var flame_material := _material(Color(0.12, 0.62, 1.0), 0.22)
	flame_material.emission_enabled = true
	flame_material.emission = Color(0.08, 0.48, 1.0)
	flame_material.emission_energy_multiplier = 3.0
	for x in [-0.44, 0.44]:
		var flame := MeshInstance3D.new()
		flame.name = "NitroFlame"
		var flame_mesh := CylinderMesh.new()
		flame_mesh.top_radius = 0.015
		flame_mesh.bottom_radius = 0.16
		flame_mesh.height = 0.72
		flame_mesh.radial_segments = 10
		flame.mesh = flame_mesh
		flame.rotation_degrees.x = 90.0
		flame.position = Vector3(x, 0.28, 2.55)
		flame.material_override = flame_material
		flame.visible = false
		car.add_child(flame)
		nitro_flames.append(flame)

func _make_hypercar_canopy_mesh() -> ArrayMesh:
	# Cross-sections shape the low windscreen, wide shoulder, roof and tapered rear.
	var profile: Array[Vector3] = [
		Vector3(0.42, 0.78, -1.02),
		Vector3(0.66, 1.08, -0.62),
		Vector3(0.72, 1.24, -0.08),
		Vector3(0.64, 1.10, 0.56),
		Vector3(0.42, 0.76, 1.02)
	]
	var ring_segments := 20
	var surface := SurfaceTool.new()
	surface.begin(Mesh.PRIMITIVE_TRIANGLES)
	for ring_index in range(profile.size() - 1):
		var first: Vector3 = profile[ring_index]
		var second: Vector3 = profile[ring_index + 1]
		for segment_index in range(ring_segments):
			var angle_a := TAU * float(segment_index) / float(ring_segments)
			var angle_b := TAU * float(segment_index + 1) / float(ring_segments)
			var a := Vector3(first.x * cos(angle_a), 0.42 + (first.y - 0.42) * (0.5 + 0.5 * sin(angle_a)), first.z)
			var b := Vector3(first.x * cos(angle_b), 0.42 + (first.y - 0.42) * (0.5 + 0.5 * sin(angle_b)), first.z)
			var c := Vector3(second.x * cos(angle_a), 0.42 + (second.y - 0.42) * (0.5 + 0.5 * sin(angle_a)), second.z)
			var d := Vector3(second.x * cos(angle_b), 0.42 + (second.y - 0.42) * (0.5 + 0.5 * sin(angle_b)), second.z)
			surface.add_vertex(a)
			surface.add_vertex(c)
			surface.add_vertex(b)
			surface.add_vertex(b)
			surface.add_vertex(c)
			surface.add_vertex(d)
	surface.generate_normals()
	return surface.commit()

func _make_hypercar_body_mesh() -> ArrayMesh:
	# Longitudinal profile: half-width, vertical radius and centre height,
	# sampled from the pointed front splitter to the broad rear haunch.
	var profile: Array[Vector3] = [
		Vector3(0.36, 0.13, -2.38),
		Vector3(0.72, 0.24, -2.08),
		Vector3(0.98, 0.31, -1.48),
		Vector3(1.04, 0.34, -0.72),
		Vector3(1.02, 0.34, 0.42),
		Vector3(0.98, 0.32, 1.35),
		Vector3(0.88, 0.28, 2.02),
		Vector3(0.62, 0.19, 2.36)
	]
	var ring_segments := 24
	var surface := SurfaceTool.new()
	surface.begin(Mesh.PRIMITIVE_TRIANGLES)
	for ring_index in range(profile.size() - 1):
		var first: Vector3 = profile[ring_index]
		var second: Vector3 = profile[ring_index + 1]
		for segment_index in range(ring_segments):
			var angle_a := TAU * float(segment_index) / float(ring_segments)
			var angle_b := TAU * float(segment_index + 1) / float(ring_segments)
			var a := Vector3(first.x * cos(angle_a), 0.20 + first.y * sin(angle_a), first.z)
			var b := Vector3(first.x * cos(angle_b), 0.20 + first.y * sin(angle_b), first.z)
			var c := Vector3(second.x * cos(angle_a), 0.20 + second.y * sin(angle_a), second.z)
			var d := Vector3(second.x * cos(angle_b), 0.20 + second.y * sin(angle_b), second.z)
			surface.add_vertex(a)
			surface.add_vertex(b)
			surface.add_vertex(c)
			surface.add_vertex(b)
			surface.add_vertex(d)
			surface.add_vertex(c)
	surface.generate_normals()
	var result := surface.commit()
	return result

func _build_car() -> void:
	car = Node3D.new()
	add_child(car)
	# Production hero vehicle: original, unbranded CC0 sports-car asset with
	# separate paint, glass, aero, cockpit, brake and wheel materials.
	var spectral_model := _load_spectral_vehicle()
	if spectral_model != null:
		spectral_model.name = "ASTRION_SPECTRAL_GT_RS"
		_tune_spectral_paint_materials(spectral_model)
		# The source asset faces +X; ASTRION's driving convention is -Z.
		spectral_model.rotation.y = PI * 0.5
		# The source GLB's long axis is +X and its width axis is Z. Parent the
		# lights to that rotated model so they land on the actual left/right flanks,
		# not the car's front/rear centreline (which caused the roof hotspots).
		for side in [-1.0, 1.0]:
			var rim_light := OmniLight3D.new()
			rim_light.name = "ASTRIONHeroRimLightLeft" if side < 0.0 else "ASTRIONHeroRimLightRight"
			rim_light.position = Vector3(0.0, 0.38, side * 1.28)
			rim_light.light_color = Color(0.48, 0.68, 1.0) if side < 0.0 else Color(1.0, 0.72, 0.5)
			rim_light.light_energy = 0.62
			rim_light.omni_range = 5.5
			rim_light.omni_attenuation = 1.4
			rim_light.shadow_enabled = false
			spectral_model.add_child(rim_light)
		player_chassis_visual = Node3D.new()
		player_chassis_visual.name = "PlayerChassisMotionPivot"
		car.add_child(player_chassis_visual)
		player_chassis_visual.add_child(spectral_model)
		_build_spectral_brake_lights()
		_build_drift_smoke()
		_build_wet_tire_spray()
		_configure_spectral_vehicle_wheels(spectral_model)
		_build_spectral_nitro_flames()
		_build_vehicle_headlights()
		# A dedicated clear-coated metallic hood blade keeps the hero livery consistent
		# across GLTF importer/material variants while adding a readable specular accent.
		var hood_livery := _add_ellipsoid_part(car, "ASTRIONMetallicHoodLivery", Vector3(0.72, 0.045, 1.05), Vector3(0.0, 0.49, -1.12), Color(0.025, 0.19, 0.68), 0.2, 0.78)
		var hood_finish := hood_livery.material_override as StandardMaterial3D
		hood_finish.clearcoat_enabled = true
		hood_finish.clearcoat = 0.82
		hood_finish.clearcoat_roughness = 0.12
		return
	# The procedural vehicle below remains a safe fallback if the CC0 asset cannot load.

	# Original continuous multi-section hypercar shell with a tapered nose,
	# sculpted shoulder volume and a wide rear haunch; no primitive sphere body.
	var body_shell := MeshInstance3D.new()
	body_shell.name = "PlayerSculptedBody"
	body_shell.mesh = _make_hypercar_body_mesh()
	var body_finish := _material(Color(0.025, 0.19, 0.68), 0.22)
	body_finish.metallic = 0.72
	body_finish.clearcoat_enabled = true
	body_finish.clearcoat = 0.72
	body_finish.clearcoat_roughness = 0.16
	body_shell.material_override = body_finish
	car.add_child(body_shell)
	for x in [-0.94, 0.94]:
		for z in [-1.38, 1.38]:
			_add_ellipsoid_part(car, "WheelArch", Vector3(0.34, 0.34, 0.76), Vector3(x, 0.08, z), Color(0.035, 0.28, 0.82), 0.24, 0.58)
	_add_box_part(car, Vector3(1.98, 0.22, 4.25), Vector3(0.0, -0.12, 0.05), Color(0.025, 0.03, 0.045), 0.62)
	# Aero details: splitter, grille, side skirts and rear diffuser.
	_add_box_part(car, Vector3(2.12, 0.1, 0.3), Vector3(0.0, -0.17, -2.2), Color(0.012, 0.016, 0.022), 0.42, 0.35)
	_add_box_part(car, Vector3(0.92, 0.15, 0.065), Vector3(0.0, 0.02, -2.32), Color(0.008, 0.012, 0.018), 0.82)
	for x in [-0.68, 0.68]:
		_add_box_part(car, Vector3(0.38, 0.2, 0.07), Vector3(x, 0.04, -2.31), Color(0.012, 0.018, 0.024), 0.72)
		_add_box_part(car, Vector3(0.11, 0.045, 0.075), Vector3(x, -0.09, -2.29), Color(0.65, 0.78, 0.92), 0.22, 0.35)
		_add_box_part(car, Vector3(0.13, 0.16, 3.15), Vector3(x * 1.01, -0.16, 0.05), Color(0.018, 0.024, 0.032), 0.58, 0.28)
	_add_box_part(car, Vector3(1.7, 0.14, 0.28), Vector3(0.0, -0.17, 2.23), Color(0.012, 0.016, 0.022), 0.48, 0.42)
	for x in [-0.62, -0.22, 0.22, 0.62]:
		_add_box_part(car, Vector3(0.055, 0.15, 0.3), Vector3(x, -0.19, 2.24), Color(0.08, 0.09, 0.105), 0.48, 0.55)
	var exhaust_material := _material(Color(0.34, 0.39, 0.45), 0.24)
	exhaust_material.metallic = 0.92
	for x in [-0.48, 0.48]:
		var exhaust := MeshInstance3D.new()
		var exhaust_mesh := CylinderMesh.new()
		exhaust_mesh.top_radius = 0.095
		exhaust_mesh.bottom_radius = 0.095
		exhaust_mesh.height = 0.18
		exhaust_mesh.radial_segments = 12
		exhaust.mesh = exhaust_mesh
		exhaust.rotation_degrees.x = 90.0
		exhaust.position = Vector3(x, -0.02, 2.34)
		exhaust.material_override = exhaust_material
		car.add_child(exhaust)
	_add_ellipsoid_part(car, "SculptedFrontHood", Vector3(1.94, 0.18, 1.42), Vector3(0.0, 0.43, -1.45), Color(0.035, 0.28, 0.82), 0.22, 0.58)
	_add_ellipsoid_part(car, "SculptedRearDeck", Vector3(1.88, 0.16, 0.94), Vector3(0.0, 0.42, 1.63), Color(0.035, 0.28, 0.82), 0.22, 0.58)

	# Tapered, multi-section glasshouse replaces the ellipsoid cabin block.
	var canopy := MeshInstance3D.new()
	canopy.name = "HypercarCanopy"
	canopy.mesh = _make_hypercar_canopy_mesh()
	var canopy_finish := _material(Color(0.012, 0.035, 0.062), 0.12)
	canopy_finish.metallic = 0.58
	canopy_finish.clearcoat_enabled = true
	canopy_finish.clearcoat = 0.92
	canopy_finish.clearcoat_roughness = 0.08
	canopy.material_override = canopy_finish
	car.add_child(canopy)
	# Sloped laminated windshield and rear glass, inset into the canopy silhouette.
	var glass_material := _material(Color(0.025, 0.12, 0.19), 0.1)
	glass_material.metallic = 0.48
	glass_material.clearcoat_enabled = true
	glass_material.clearcoat = 0.85
	_add_box_part(car, Vector3(1.22, 0.045, 0.58), Vector3(0.0, 0.78, -0.78), Color(0.025, 0.12, 0.19), 0.1, 0.52, Vector3(-34.0, 0.0, 0.0))
	_add_box_part(car, Vector3(1.16, 0.04, 0.5), Vector3(0.0, 0.78, 0.76), Color(0.025, 0.12, 0.19), 0.1, 0.52, Vector3(34.0, 0.0, 0.0))
	_add_box_part(car, Vector3(0.035, 0.025, 1.12), Vector3(0.0, 1.245, 0.0), Color(0.015, 0.72, 0.94), 0.24, 0.72)

	_add_box_part(car, Vector3(2.02, 0.16, 0.22), Vector3(0.0, -0.03, -2.3), Color(0.018, 0.02, 0.026), 0.48)
	_add_box_part(car, Vector3(2.02, 0.18, 0.24), Vector3(0.0, -0.04, 2.3), Color(0.018, 0.02, 0.026), 0.48)
	_add_box_part(car, Vector3(0.12, 0.025, 1.1), Vector3(0.0, 0.55, -1.52), Color(0.86, 0.9, 0.98), 0.3, 0.2)

	var headlight_material := _material(Color(0.7, 0.86, 1.0), 0.18)
	headlight_material.emission_enabled = true
	headlight_material.emission = Color(0.65, 0.82, 1.0)
	headlight_material.emission_energy_multiplier = 1.2
	for x in [-0.68, 0.68]:
		var headlight := MeshInstance3D.new()
		var headlight_mesh := BoxMesh.new()
		headlight_mesh.size = Vector3(0.42, 0.1, 0.05)
		headlight.mesh = headlight_mesh
		headlight.position = Vector3(x, 0.27, -2.31)
		headlight.material_override = headlight_material
		car.add_child(headlight)

	player_brake_light_material = _material(Color(0.8, 0.025, 0.035), 0.2)
	player_brake_light_material.emission_enabled = true
	player_brake_light_material.emission = Color(0.7, 0.015, 0.02)
	player_brake_light_material.emission_energy_multiplier = 0.8
	for x in [-0.7, 0.7]:
		var taillight := MeshInstance3D.new()
		var taillight_mesh := BoxMesh.new()
		taillight_mesh.size = Vector3(0.42, 0.12, 0.05)
		taillight.mesh = taillight_mesh
		taillight.position = Vector3(x, 0.28, 2.31)
		taillight.material_override = player_brake_light_material
		car.add_child(taillight)
		player_brake_lights.append(taillight)

	for x in [-1.0, 1.0]:
		_add_box_part(car, Vector3(0.2, 0.13, 0.28), Vector3(x * 1.03, 0.62, -0.42), Color(0.025, 0.035, 0.05), 0.22, 0.35)
		_add_box_part(car, Vector3(0.09, 0.28, 0.1), Vector3(x * 0.58, 0.76, 1.82), Color(0.025, 0.03, 0.04), 0.5)
	_add_box_part(car, Vector3(2.12, 0.12, 0.34), Vector3(0.0, 0.92, 1.82), Color(0.025, 0.03, 0.04), 0.35, 0.35)

	var tire_material := _material(Color(0.018, 0.02, 0.025), 0.96)
	var rim_material := _material(Color(0.52, 0.58, 0.66), 0.24)
	rim_material.metallic = 0.88
	for x in [-1.0, 1.0]:
		for z in [-1.38, 1.38]:
			# Front wheel assemblies pivot as a unit, so steering is visible from the chase camera.
			var wheel_mount := Node3D.new()
			wheel_mount.name = "FrontSteeringPivot" if z < 0.0 else "RearWheelMount"
			wheel_mount.position = Vector3(x, -0.12, z)
			car.add_child(wheel_mount)
			if z < 0.0:
				player_front_wheel_pivots.append(wheel_mount)
			var tire := MeshInstance3D.new()
			var tire_mesh := CylinderMesh.new()
			tire_mesh.top_radius = 0.39
			tire_mesh.bottom_radius = 0.39
			tire_mesh.height = 0.28
			tire_mesh.radial_segments = 12
			tire.mesh = tire_mesh
			tire.rotation_degrees.z = 90.0
			tire.material_override = tire_material
			wheel_mount.add_child(tire)
			player_wheel_meshes.append(tire)

			var brake_disc := MeshInstance3D.new()
			brake_disc.name = "BrakeDisc"
			var disc_mesh := CylinderMesh.new()
			disc_mesh.top_radius = 0.29
			disc_mesh.bottom_radius = 0.29
			disc_mesh.height = 0.055
			disc_mesh.radial_segments = 32
			brake_disc.mesh = disc_mesh
			brake_disc.rotation_degrees.z = 90.0
			brake_disc.position.x = signf(x) * 0.075
			var disc_material := _material(Color(0.32, 0.36, 0.42), 0.3)
			disc_material.metallic = 0.92
			brake_disc.material_override = disc_material
			wheel_mount.add_child(brake_disc)
			var brake_caliper := MeshInstance3D.new()
			brake_caliper.name = "BrakeCaliper"
			var caliper_mesh := BoxMesh.new()
			caliper_mesh.size = Vector3(0.12, 0.28, 0.16)
			brake_caliper.mesh = caliper_mesh
			brake_caliper.position = Vector3(signf(x) * 0.13, 0.13, 0.12)
			brake_caliper.material_override = _material(Color(0.72, 0.035, 0.045), 0.28)
			wheel_mount.add_child(brake_caliper)

			var rim := MeshInstance3D.new()
			var rim_mesh := TorusMesh.new()
			rim_mesh.inner_radius = 0.135
			rim_mesh.outer_radius = 0.235
			rim_mesh.rings = 10
			rim_mesh.ring_segments = 20
			rim.mesh = rim_mesh
			rim.rotation_degrees.y = 90.0
			rim.position = Vector3(x * 0.01, 0.0, 0.0)
			rim.material_override = rim_material
			wheel_mount.add_child(rim)
			player_wheel_meshes.append(rim)



	# Original ASTRION hypercar detailing pass: layered shoulder surfacing,
	# functional-looking side intakes, hood channels and aero edge elements.
	var carbon_material := Color(0.012, 0.018, 0.026)
	var accent_material := Color(0.015, 0.72, 0.94)
	for side_sign in [-1.0, 1.0]:
		# Raised fender shoulders visually connect the body to each wheel arch.
		for wheel_z in [-1.38, 1.38]:
			_add_ellipsoid_part(car, "FenderShoulder", Vector3(0.34, 0.22, 1.08), Vector3(side_sign * 0.91, 0.43, wheel_z), Color(0.035, 0.28, 0.82), 0.22, 0.58)
		# Deep sidepod inlet and its thin cyan perimeter blade.
		_add_ellipsoid_part(car, "SidepodIntakeShadow", Vector3(0.045, 0.22, 0.78), Vector3(side_sign * 1.045, 0.22, 0.42), carbon_material, 0.34, 0.25)
		_add_box_part(car, Vector3(0.045, 0.035, 0.62), Vector3(side_sign * 1.055, 0.36, 0.42), accent_material, 0.28, 0.42, Vector3(0.0, 0.0, side_sign * -8.0))
		# Door shut-line and lower sill highlight.
		_add_box_part(car, Vector3(0.025, 0.018, 1.12), Vector3(side_sign * 1.02, 0.19, 0.12), carbon_material, 0.55)
		_add_box_part(car, Vector3(0.035, 0.045, 2.72), Vector3(side_sign * 1.015, -0.235, 0.02), accent_material, 0.3, 0.45)
		# Front corner canard and rear diffuser strake.
		_add_box_part(car, Vector3(0.42, 0.055, 0.22), Vector3(side_sign * 0.82, -0.13, -2.18), carbon_material, 0.42, 0.25, Vector3(0.0, side_sign * 12.0, 0.0))
		_add_box_part(car, Vector3(0.055, 0.16, 0.48), Vector3(side_sign * 0.68, -0.2, 2.32), carbon_material, 0.5, 0.35)
	# Two recessed hood channels and a narrow centre spine catch the sunlight.
	for x in [-0.58, 0.58]:
		_add_box_part(car, Vector3(0.055, 0.018, 1.12), Vector3(x, 0.535, -1.48), Color(0.018, 0.09, 0.2), 0.36, 0.3)
	_add_box_part(car, Vector3(0.035, 0.022, 1.34), Vector3(0.0, 0.548, -1.45), accent_material, 0.28, 0.52)
	# Wing endplates and support stays make the rear aero assembly legible.
	for x in [-0.99, 0.99]:
		_add_box_part(car, Vector3(0.055, 0.28, 0.42), Vector3(x, 0.94, 1.82), carbon_material, 0.38, 0.45)
		_add_box_part(car, Vector3(0.07, 0.42, 0.08), Vector3(x * 0.62, 0.72, 1.82), carbon_material, 0.38, 0.5)
	_add_box_part(car, Vector3(1.52, 0.025, 0.045), Vector3(0.0, 0.995, 1.82), accent_material, 0.24, 0.55)

	# Five slim metallic spokes per wheel give the rims a machined multi-piece look.
	var spoke_material := Color(0.66, 0.73, 0.82)
	for wheel_mount in car.get_children():
		if not wheel_mount is Node3D or not (String(wheel_mount.name).contains("Wheel") or String(wheel_mount.name).contains("Pivot")):
			continue
		for spoke_index in range(5):
			var spoke := _add_box_part(wheel_mount, Vector3(0.035, 0.29, 0.055), Vector3(0.0, 0.0, 0.0), spoke_material, 0.22, 0.92)
			spoke.rotation.x = TAU * float(spoke_index) / 5.0

	# Twin reactive nitro plumes: emissive cones are cheap enough for mobile and
	# make the boost state readable from the chase camera.
	var flame_material := _material(Color(0.12, 0.62, 1.0), 0.22)
	flame_material.emission_enabled = true
	flame_material.emission = Color(0.08, 0.48, 1.0)
	flame_material.emission_energy_multiplier = 3.0
	for x in [-0.48, 0.48]:
		var flame := MeshInstance3D.new()
		flame.name = "NitroFlame"
		var flame_mesh := CylinderMesh.new()
		flame_mesh.top_radius = 0.015
		flame_mesh.bottom_radius = 0.16
		flame_mesh.height = 0.72
		flame_mesh.radial_segments = 8
		flame.mesh = flame_mesh
		flame.rotation_degrees.x = 90.0
		flame.position = Vector3(x, -0.02, 2.78)
		flame.material_override = flame_material
		flame.visible = false
		car.add_child(flame)
		nitro_flames.append(flame)


func _build_vehicle_headlights() -> void:
	# Twin forward-facing, shadowless spotlights illuminate nearby road geometry
	# without the cost of real-time shadow maps on the mobile renderer.
	for x in [-0.62, 0.62]:
		var lamp := SpotLight3D.new()
		lamp.name = "ASTRIONHeadlight"
		lamp.position = Vector3(x, 0.34, -2.02)
		lamp.rotation = Vector3.ZERO
		lamp.light_color = Color(0.78, 0.88, 1.0)
		lamp.light_energy = 3.8
		lamp.spot_range = 82.0
		lamp.spot_angle = 34.0
		lamp.spot_angle_attenuation = 1.35
		lamp.shadow_enabled = false
		car.add_child(lamp)

func _build_opponents() -> void:
	# Three lightweight original AI cars keep the first race readable on mobile.
	var colors: Array[Color] = [
		Color(0.82, 0.08, 0.07),
		Color(0.96, 0.62, 0.04),
		Color(0.08, 0.62, 0.36)
	]
	var start_angles: Array[float] = [0.55, 1.1, 1.65]
	# Share the sculpted body and tapered canopy meshes across all rivals. Each car
	# keeps its own clear-coated livery while avoiding duplicate geometry uploads.
	var shared_opponent_body_mesh := _make_hypercar_body_mesh()
	var shared_opponent_canopy_mesh := _make_hypercar_canopy_mesh()
	var shared_opponent_canopy_material := _material(Color(0.008, 0.025, 0.045), 0.12)
	shared_opponent_canopy_material.metallic = 0.58
	shared_opponent_canopy_material.clearcoat_enabled = true
	shared_opponent_canopy_material.clearcoat = 0.92
	shared_opponent_canopy_material.clearcoat_roughness = 0.08
	for index in range(colors.size()):
		var opponent_wheels: Array[MeshInstance3D] = []
		var opponent_front_wheels: Array[MeshInstance3D] = []
		var opponent := Node3D.new()
		var body := MeshInstance3D.new()
		body.name = "OpponentSculptedBody"
		body.mesh = shared_opponent_body_mesh
		var body_material := _material(colors[index], 0.22)
		body_material.metallic = 0.72
		body_material.clearcoat_enabled = true
		body_material.clearcoat = 0.82
		body_material.clearcoat_roughness = 0.14
		body.material_override = body_material
		opponent.add_child(body)
		var canopy := MeshInstance3D.new()
		canopy.name = "OpponentGlassCanopy"
		canopy.mesh = shared_opponent_canopy_mesh
		canopy.material_override = shared_opponent_canopy_material
		opponent.add_child(canopy)
		_add_box_part(opponent, Vector3(1.72, 0.12, 0.42), Vector3(0.0, 0.43, -1.62), colors[index].lightened(0.18), 0.28, 0.35)
		var tire_material := _material(Color(0.018, 0.02, 0.025), 0.96)
		var rim_material := _material(Color(0.48, 0.54, 0.62), 0.26)
		rim_material.metallic = 0.82
		for x in [-0.96, 0.96]:
			for z in [-1.28, 1.28]:
				var tire := MeshInstance3D.new()
				var tire_mesh := CylinderMesh.new()
				tire_mesh.top_radius = 0.36
				tire_mesh.bottom_radius = 0.36
				tire_mesh.height = 0.26
				tire_mesh.radial_segments = 10
				tire.mesh = tire_mesh
				tire.rotation_degrees.z = 90.0
				tire.position = Vector3(x, -0.12, z)
				tire.material_override = tire_material
				opponent.add_child(tire)
				opponent_wheels.append(tire)
				if is_equal_approx(z, -1.28):
					opponent_front_wheels.append(tire)

				var rim := MeshInstance3D.new()
				var rim_mesh := CylinderMesh.new()
				rim_mesh.top_radius = 0.19
				rim_mesh.bottom_radius = 0.19
				rim_mesh.height = 0.28
				rim_mesh.radial_segments = 10
				rim.mesh = rim_mesh
				rim.rotation_degrees.z = 90.0
				rim.position = Vector3(x * 1.01, -0.12, z)
				rim.material_override = rim_material
				opponent.add_child(rim)
				opponent_wheels.append(rim)
				if is_equal_approx(z, -1.28):
					opponent_front_wheels.append(rim)

		# Aerodynamic details give every field car a readable GT silhouette.
		var splitter := _add_box_part(opponent, Vector3(2.08, 0.07, 0.48), Vector3(0.0, -0.12, -1.98), Color(0.025, 0.032, 0.042), 0.42, 0.58)
		splitter.name = "ASTRIONOpponentFrontSplitter"
		var diffuser := _add_box_part(opponent, Vector3(1.72, 0.12, 0.42), Vector3(0.0, -0.12, 1.94), Color(0.025, 0.032, 0.042), 0.5, 0.48)
		diffuser.name = "ASTRIONOpponentRearDiffuser"
		for x in [-1.0, 1.0]:
			var skirt := _add_box_part(opponent, Vector3(0.14, 0.16, 2.55), Vector3(x, -0.08, 0.0), Color(0.035, 0.045, 0.06), 0.46, 0.42)
			skirt.name = "ASTRIONOpponentSideSkirt"
			var wing_support := _add_box_part(opponent, Vector3(0.075, 0.42, 0.09), Vector3(x * 0.64, 0.62, 1.83), Color(0.045, 0.052, 0.065), 0.35, 0.7)
			wing_support.name = "ASTRIONOpponentWingSupport"
			var mirror := _add_box_part(opponent, Vector3(0.24, 0.13, 0.28), Vector3(x * 1.03, 0.48, -0.72), colors[index].darkened(0.18), 0.3, 0.32)
			mirror.name = "ASTRIONOpponentMirror"
		var rear_wing := _add_box_part(opponent, Vector3(2.02, 0.09, 0.42), Vector3(0.0, 0.86, 1.83), Color(0.035, 0.043, 0.055), 0.3, 0.72)
		rear_wing.name = "ASTRIONOpponentRearWing"
		var hood_accent := _add_box_part(opponent, Vector3(0.16, 0.025, 1.15), Vector3(0.0, 0.405, -0.32), colors[index].lightened(0.3), 0.3, 0.25)
		hood_accent.name = "ASTRIONOpponentHoodAccent"
		var headlight_material := _material(Color(0.68, 0.84, 1.0), 0.2)
		headlight_material.emission_enabled = true
		headlight_material.emission = Color(0.38, 0.68, 1.0)
		headlight_material.emission_energy_multiplier = 2.2
		# A single broad, shadowless beam per rival lights the road without adding
		# two separate dynamic lights to every AI vehicle on mobile hardware.
		var headlight_beam := SpotLight3D.new()
		headlight_beam.name = "ASTRIONOpponentHeadlightBeam"
		headlight_beam.position = Vector3(0.0, 0.34, -2.0)
		headlight_beam.light_color = Color(0.72, 0.84, 1.0)
		headlight_beam.light_energy = 2.4
		headlight_beam.spot_range = 38.0
		headlight_beam.spot_angle = 42.0
		headlight_beam.spot_angle_attenuation = 1.4
		headlight_beam.shadow_enabled = false
		opponent.add_child(headlight_beam)
		var taillight_material := _material(Color(0.95, 0.035, 0.025), 0.22)
		taillight_material.emission_enabled = true
		taillight_material.emission = Color(1.0, 0.018, 0.008)
		taillight_material.emission_energy_multiplier = 1.8
		opponent_brake_light_materials.append(taillight_material)
		var nitro_flames_for_car: Array[MeshInstance3D] = []
		var nitro_material := _material(Color(1.0, 0.22, 0.035), 0.24)
		nitro_material.emission_enabled = true
		nitro_material.emission = Color(1.0, 0.12, 0.015)
		nitro_material.emission_energy_multiplier = 5.0
		for x in [-0.48, 0.48]:
			var flame := MeshInstance3D.new()
			var flame_mesh := SphereMesh.new()
			flame_mesh.radius = 0.5
			flame_mesh.height = 1.0
			flame.mesh = flame_mesh
			flame.scale = Vector3(0.12, 0.12, 0.58)
			flame.position = Vector3(x, 0.12, 2.22)
			flame.material_override = nitro_material
			flame.visible = false
			flame.name = "ASTRIONOpponentNitroFlame"
			opponent.add_child(flame)
			nitro_flames_for_car.append(flame)
		opponent_nitro_flames.append(nitro_flames_for_car)
		opponent_tire_spray_emitters.append(_build_opponent_wet_tire_spray(opponent))
		for x in [-0.62, 0.62]:
			var headlight := _add_box_part(opponent, Vector3(0.48, 0.075, 0.07), Vector3(x, 0.36, -1.93), Color.WHITE, 0.2)
			headlight.name = "ASTRIONOpponentHeadlight"
			headlight.material_override = headlight_material
			var taillight := _add_box_part(opponent, Vector3(0.46, 0.07, 0.06), Vector3(x, 0.34, 1.96), Color.WHITE, 0.2)
			taillight.name = "ASTRIONOpponentTaillight"
			taillight.material_override = taillight_material
		add_child(opponent)
		opponent_cars.append(opponent)
		opponent_wheel_meshes.append(opponent_wheels)
		opponent_front_wheel_meshes.append(opponent_front_wheels)
		opponent_angles.append(start_angles[index])
		var initial_gap := wrapf(start_angles[index] - track_angle, -PI, PI) * TRACK_RADIUS_Z
		previous_opponent_pass_gaps.append(initial_gap)
		opponent_near_miss_lap_rewards.append(-1)
		opponent_lane_offsets.append(opponent_offsets[index])
		opponent_actual_speeds.append(opponent_speeds[index])
		opponent_nitro_charges.append(100.0)
		opponent_nitro_active.append(false)
		_update_opponent_pose(index)

func _update_opponent_pose(index: int, delta: float = 0.0, traffic_angles: Array[float] = [], traffic_lanes: Array[float] = [], traffic_speeds: Array[float] = []) -> void:
	var has_traffic_snapshot := traffic_angles.size() == opponent_cars.size() and traffic_lanes.size() == opponent_cars.size() and traffic_speeds.size() == opponent_cars.size()
	var traffic_angle := traffic_angles[index] if has_traffic_snapshot else opponent_angles[index]
	var current_lane := traffic_lanes[index] if has_traffic_snapshot else opponent_lane_offsets[index]
	var current_speed := traffic_speeds[index] if has_traffic_snapshot else opponent_actual_speeds[index]
	var angle := opponent_angles[index] - PI * 0.5
	var tangent := _oval_tangent(angle)
	var center := _oval_point(angle)
	var side := _oval_side(angle)
	var base_lane := calculate_ai_lane_offset(opponent_offsets[index], traffic_angle, float(index) * 2.1)
	base_lane += calculate_ai_apex_offset(traffic_angle, calculate_ai_driver_apex_shift(index))
	var local_radius := maxf(Vector3(-TRACK_RADIUS_X * sin(traffic_angle - PI * 0.5), 0.0, TRACK_RADIUS_Z * cos(traffic_angle - PI * 0.5)).length(), 1.0)
	var player_gap := wrapf(track_angle - traffic_angle, -PI, PI) * local_radius
	var nearby_offsets: Array[float] = []
	var nearby_gaps: Array[float] = []
	var nearby_closing_speeds: Array[float] = []
	for other_index in range(opponent_cars.size()):
		if other_index == index:
			continue
		var other_angle := traffic_angles[other_index] if has_traffic_snapshot else opponent_angles[other_index]
		var other_lane := traffic_lanes[other_index] if has_traffic_snapshot else opponent_lane_offsets[other_index]
		var other_speed := traffic_speeds[other_index] if has_traffic_snapshot else opponent_actual_speeds[other_index]
		var other_gap := wrapf(other_angle - traffic_angle, -PI, PI) * local_radius
		if absf(other_gap) < 14.0:
			nearby_offsets.append(other_lane)
			nearby_gaps.append(other_gap)
			var relative_closing_speed := current_speed - other_speed
			nearby_closing_speeds.append(relative_closing_speed)
	var player_closing_speed := current_speed - speed
	var driver_personality := calculate_ai_driver_personality(index)
	var current_surface_point := center + side * current_lane
	var current_surface_grip := calculate_wet_surface_grip(current_surface_point.x, current_surface_point.z)
	var candidate_surface_grips: Array[float] = []
	for candidate_lane in [-5.4, -2.7, 0.0, 2.7, 5.4]:
		var candidate_surface_point := center + side * float(candidate_lane)
		candidate_surface_grips.append(calculate_wet_surface_grip(candidate_surface_point.x, candidate_surface_point.z))
	var target_lane := choose_ai_tactical_lane(base_lane, current_lane, float(index) * 2.1, player_gap, lateral_offset, nearby_offsets, nearby_gaps, nearby_closing_speeds, player_closing_speed, driver_personality["traffic_caution"], driver_personality["side_bias"], current_surface_grip, candidate_surface_grips)
	if delta > 0.0:
		var driver_aggression := calculate_ai_driver_aggression(ai_tactical_aggression, index)
		opponent_lane_offsets[index] = move_toward(current_lane, target_lane, calculate_ai_lane_change_rate(current_speed, driver_aggression) * delta)
	else:
		opponent_lane_offsets[index] = target_lane
	var lane_velocity := (opponent_lane_offsets[index] - current_lane) / delta if delta > 0.0 else 0.0
	var target_roll := calculate_ai_chassis_roll(lane_velocity) + calculate_track_bank(angle)
	var target_steer := calculate_ai_front_wheel_steer(lane_velocity)
	for wheel in opponent_front_wheel_meshes[index]:
		wheel.rotation.y = lerpf(wheel.rotation.y, target_steer, clampf(delta * 10.0, 0.0, 1.0)) if delta > 0.0 else target_steer
	opponent_cars[index].position = center + side * opponent_lane_offsets[index] + Vector3.UP * 0.65
	opponent_cars[index].rotation.y = atan2(-tangent.x, -tangent.z)
	opponent_cars[index].rotation.x = atan2(tangent.y, Vector2(tangent.x, tangent.z).length())
	opponent_cars[index].rotation.z = lerpf(opponent_cars[index].rotation.z, target_roll, clampf(delta * 8.0, 0.0, 1.0)) if delta > 0.0 else target_roll
	var spray_surface_point := center + side * opponent_lane_offsets[index]
	var spray_wet_grip := calculate_wet_surface_grip(spray_surface_point.x, spray_surface_point.z)
	var spray_intensity := calculate_wet_spray_intensity(spray_wet_grip, opponent_actual_speeds[index])
	for spray in opponent_tire_spray_emitters[index]:
		spray.amount_ratio = spray_intensity
		spray.emitting = spray_intensity > 0.05

func _update_opponent_poses(delta: float) -> void:
	# Every rival plans from one shared race-state snapshot, avoiding update-order advantages.
	var angle_snapshot: Array[float] = opponent_angles.duplicate()
	var lane_snapshot: Array[float] = opponent_lane_offsets.duplicate()
	var speed_snapshot: Array[float] = opponent_actual_speeds.duplicate()
	for index in range(opponent_cars.size()):
		var driver_personality := calculate_ai_driver_personality(index)
		var angle := angle_snapshot[index] - PI * 0.5
		var derivative := Vector3(-TRACK_RADIUS_X * sin(angle), 0.0, TRACK_RADIUS_Z * cos(angle))
		var local_radius := maxf(derivative.length(), 1.0)
		var draft_bonus := 0.0
		var overtake_bonus := 0.0
		var traffic_brake := 0.0
		for other_index in range(opponent_cars.size()):
			if other_index == index:
				continue
			var gap_ahead := wrapf(angle_snapshot[other_index] - angle_snapshot[index], -PI, PI) * local_radius
			var lane_gap := absf(lane_snapshot[other_index] - lane_snapshot[index])
			draft_bonus = maxf(draft_bonus, calculate_ai_draft_bonus(gap_ahead, lane_gap))
			overtake_bonus = maxf(overtake_bonus, calculate_ai_overtake_bonus(gap_ahead, lane_gap, driver_personality["pass_patience"]))
			var closing_speed := speed_snapshot[index] - speed_snapshot[other_index]
			var proximity := calculate_opponent_proximity_awareness(Vector2(gap_ahead, lane_gap).length(), closing_speed)
			var base_traffic_brake := calculate_ai_traffic_brake(gap_ahead, lane_gap, closing_speed, 9.0, 2.5 * driver_personality["defensive_awareness"])
			traffic_brake = maxf(traffic_brake, base_traffic_brake * (1.0 + proximity * 0.25))
		# Treat the player as a real rival: draft behind them, then use an open
		# adjacent lane and a short acceleration burst to attempt a clean pass.
		var player_gap_ahead := wrapf(track_angle - angle_snapshot[index], -PI, PI) * local_radius
		var player_lane_gap := absf(lateral_offset - lane_snapshot[index])
		draft_bonus = maxf(draft_bonus, calculate_ai_draft_bonus(player_gap_ahead, player_lane_gap))
		overtake_bonus = maxf(overtake_bonus, calculate_ai_overtake_bonus(player_gap_ahead, player_lane_gap, driver_personality["pass_patience"]))
		var player_closing_speed := speed_snapshot[index] - speed
		var player_proximity := calculate_opponent_proximity_awareness(Vector2(player_gap_ahead, player_lane_gap).length(), player_closing_speed)
		var player_traffic_brake := calculate_ai_traffic_brake(player_gap_ahead, player_lane_gap, player_closing_speed, 9.0, 2.5 * driver_personality["defensive_awareness"])
		traffic_brake = maxf(traffic_brake, player_traffic_brake * (1.0 + player_proximity * 0.25))
		var driver_aggression := calculate_ai_driver_aggression(ai_tactical_aggression, index)
		var driver_performance: Dictionary = opponent_driver_performance[index]
		var skill_factor := calculate_ai_skill_factor(race_elapsed, index)
		# Slow for the circuit's tighter elliptical bends; apply the driver's live pace rhythm to grip.
		var corner_speed_limit := calculate_ai_corner_speed_limit(angle_snapshot[index])
		if index < opponent_speed_profiles.size():
			corner_speed_limit = sample_ai_speed_profile(opponent_speed_profiles[index], angle_snapshot[index])
		corner_speed_limit *= sqrt(skill_factor)
		var opponent_surface_point := _oval_point(angle) + _oval_side(angle) * lane_snapshot[index]
		var opponent_wet_grip := calculate_wet_surface_grip(opponent_surface_point.x, opponent_surface_point.z)
		corner_speed_limit = calculate_wet_corner_speed_limit(corner_speed_limit, opponent_wet_grip)
		var ai_nitro := should_activate_ai_nitro(player_gap_ahead, player_lane_gap, corner_speed_limit, traffic_brake, speed_snapshot[index], opponent_nitro_charges[index], opponent_nitro_active[index])
		opponent_nitro_active[index] = ai_nitro
		opponent_nitro_charges[index] = calculate_ai_nitro_charge(opponent_nitro_charges[index], ai_nitro, delta)
		for flame in opponent_nitro_flames[index]:
			flame.visible = ai_nitro
		var ai_top_speed: float = driver_performance["top_speed"] * skill_factor * (1.12 if ai_nitro else 1.0)
		var ai_acceleration: float = driver_performance["acceleration"] * skill_factor * (1.45 if ai_nitro else 1.0)
		var ai_corner_speed_limit := calculate_ai_nitro_corner_speed_limit(corner_speed_limit, driver_performance["top_speed"] * skill_factor, ai_nitro)
		var target_speed := calculate_ai_target_speed(
			opponent_speeds[index] * skill_factor,
			draft_bonus,
			overtake_bonus,
			driver_aggression,
			traffic_brake,
			ai_top_speed,
			ai_corner_speed_limit
		)
		var corner_brake := calculate_ai_corner_brake(speed_snapshot[index], ai_corner_speed_limit)
		var visible_brake := maxf(traffic_brake, corner_brake)
		opponent_brake_light_materials[index].emission_energy_multiplier = calculate_ai_brake_light_intensity(visible_brake)
		var speed_response := calculate_ai_speed_response(
			speed_snapshot[index],
			target_speed,
			ai_acceleration,
			driver_performance["braking"] * skill_factor
		)
		opponent_actual_speeds[index] = move_toward(speed_snapshot[index], target_speed, speed_response * delta)
		opponent_angles[index] = angle_snapshot[index] + opponent_actual_speeds[index] * delta / local_radius
		var wheel_step := opponent_actual_speeds[index] * delta / 0.36
		for wheel in opponent_wheel_meshes[index]:
			wheel.rotation.x += wheel_step
	for index in range(opponent_cars.size()):
		_update_opponent_pose(index, delta, angle_snapshot, lane_snapshot, speed_snapshot)
func _update_near_miss_rewards(delta: float) -> void:
	near_miss_flash_remaining = maxf(near_miss_flash_remaining - delta, 0.0)
	near_miss_label.visible = near_miss_flash_remaining > 0.0
	for index in range(opponent_cars.size()):
		var local_radius := maxf(Vector3(-TRACK_RADIUS_X * sin(opponent_angles[index] - PI * 0.5), 0.0, TRACK_RADIUS_Z * cos(opponent_angles[index] - PI * 0.5)).length(), 1.0)
		var gap_ahead := wrapf(opponent_angles[index] - track_angle, -PI, PI) * local_radius
		var previous_gap := previous_opponent_pass_gaps[index]
		var lateral_gap := absf(lateral_offset - opponent_lane_offsets[index])
		var closing_speed := speed - opponent_actual_speeds[index]
		# A positive-to-negative gap crossing is a completed player overtake, not a rival passing the player.
		if previous_gap > 0.75 and gap_ahead <= 0.75 and opponent_near_miss_lap_rewards[index] != completed_laps:
			var bonus := calculate_near_miss_nitro_bonus(lateral_gap, closing_speed)
			if bonus > 0.0:
				nitro_charge = minf(nitro_charge + bonus, 100.0)
				opponent_near_miss_lap_rewards[index] = completed_laps
				near_miss_label.text = "NEAR MISS  +%d%% NITRO" % int(round(bonus))
				near_miss_flash_remaining = 1.25
				near_miss_label.visible = true
		previous_opponent_pass_gaps[index] = gap_ahead

func _get_race_position() -> int:
	var opponents_ahead := 0
	for opponent_angle in opponent_angles:
		if opponent_angle > track_angle:
			opponents_ahead += 1
	return opponents_ahead + 1

func _add_ellipsoid_part(parent: Node3D, part_name: String, size: Vector3, position: Vector3, color: Color, roughness: float, metallic: float = 0.0) -> MeshInstance3D:
	var part := MeshInstance3D.new()
	part.name = part_name
	var mesh := SphereMesh.new()
	mesh.radius = 0.5
	mesh.height = 1.0
	mesh.radial_segments = 24
	mesh.rings = 12
	part.mesh = mesh
	part.scale = size
	part.position = position
	part.material_override = _cached_box_material(color, roughness, metallic)
	parent.add_child(part)
	return part

func _add_box_part(parent: Node3D, size: Vector3, position: Vector3, color: Color, roughness: float, metallic: float = 0.0, rotation_degrees: Vector3 = Vector3.ZERO) -> MeshInstance3D:
	var part := MeshInstance3D.new()
	var mesh := BoxMesh.new()
	mesh.size = size
	part.mesh = mesh
	part.position = position
	part.rotation_degrees = rotation_degrees
	part.material_override = _cached_box_material(color, roughness, metallic)
	parent.add_child(part)
	return part

func _cached_box_material(color: Color, roughness: float, metallic: float) -> StandardMaterial3D:
	# Primitive vehicle parts with identical PBR values share one material resource.
	var cache_key := "%s|%.3f|%.3f" % [color.to_html(true), roughness, metallic]
	if _box_material_cache.has(cache_key):
		return _box_material_cache[cache_key] as StandardMaterial3D
	var material := _material(color, roughness)
	material.metallic = metallic
	_box_material_cache[cache_key] = material
	return material

func _build_hud() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)

	var hud := Control.new()
	hud.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layer.add_child(hud)

	countdown_label = Label.new()
	countdown_label.name = "RaceStartCountdown"
	countdown_label.text = "3"
	countdown_label.set_anchors_and_offsets_preset(Control.PRESET_CENTER_TOP)
	countdown_label.anchor_top = 0.29
	countdown_label.anchor_bottom = 0.29
	countdown_label.offset_left = -100.0
	countdown_label.offset_right = 100.0
	countdown_label.offset_top = -42.0
	countdown_label.offset_bottom = 58.0
	countdown_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	countdown_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	countdown_label.add_theme_font_size_override("font_size", 76)
	countdown_label.add_theme_color_override("font_color", Color(0.9, 0.97, 1.0))
	countdown_label.add_theme_color_override("font_outline_color", Color(0.01, 0.035, 0.075, 0.96))
	countdown_label.add_theme_constant_override("outline_size", 12)
	hud.add_child(countdown_label)

	var info_panel := PanelContainer.new()
	info_panel.name = "RaceTelemetryPanel"
	info_panel.position = Vector2(24.0, 24.0)
	info_panel.custom_minimum_size = Vector2(400.0, 190.0)
	info_panel.add_theme_stylebox_override("panel", _make_hud_panel_style(Color(0.08, 0.72, 1.0)))
	hud.add_child(info_panel)

	var info_column := VBoxContainer.new()
	info_panel.add_child(info_column)
	speed_label = Label.new()
	speed_label.text = "ASTRION RACING  |  0 km/h  |  LAP 01"
	speed_label.add_theme_font_size_override("font_size", 24)
	speed_label.add_theme_color_override("font_color", Color(0.88, 0.96, 1.0))
	info_column.add_child(speed_label)
	gear_label = Label.new()
	gear_label.name = "EngineGearTelemetry"
	gear_label.text = "GEAR 1  |  RPM 2240"
	gear_label.add_theme_font_size_override("font_size", 16)
	gear_label.add_theme_color_override("font_color", Color(0.24, 0.88, 1.0))
	info_column.add_child(gear_label)
	rpm_gauge = _make_hud_gauge("EngineRpmGauge", Color(0.16, 0.82, 1.0))
	info_column.add_child(rpm_gauge)
	assist_label = Label.new()
	assist_label.name = "DrivingAssistTelemetry"
	assist_label.text = "TCS READY  |  ABS READY"
	assist_label.add_theme_font_size_override("font_size", 13)
	assist_label.add_theme_color_override("font_color", Color(0.42, 0.84, 1.0))
	info_column.add_child(assist_label)
	lap_label = Label.new()
	lap_label.text = "LAP 01  |  TIME 00:00.00  |  BEST --:--.--"
	lap_label.add_theme_font_size_override("font_size", 16)
	lap_label.add_theme_color_override("font_color", Color(0.66, 0.81, 0.92))
	info_column.add_child(lap_label)
	sector_label = Label.new()
	sector_label.name = "SectorTimingLabel"
	sector_label.text = "SECTOR 01  |  LAST --:--.--  |  BEST --:--.--"
	sector_label.add_theme_font_size_override("font_size", 14)
	sector_label.add_theme_color_override("font_color", Color(0.42, 0.84, 1.0))
	info_column.add_child(sector_label)
	race_position_label = Label.new()
	race_position_label.text = "POSITION 4/4"
	race_position_label.add_theme_font_size_override("font_size", 16)
	race_position_label.add_theme_color_override("font_color", Color(0.66, 0.81, 0.92))
	info_column.add_child(race_position_label)
	near_miss_label = Label.new()
	near_miss_label.text = ""
	near_miss_label.visible = false
	near_miss_label.add_theme_font_size_override("font_size", 15)
	near_miss_label.add_theme_color_override("font_color", Color(0.18, 0.92, 1.0))
	info_column.add_child(near_miss_label)
	nitro_label = Label.new()
	nitro_label.text = "NITRO 100%"
	nitro_label.add_theme_font_size_override("font_size", 16)
	nitro_label.add_theme_color_override("font_color", Color(0.66, 0.81, 0.92))
	info_column.add_child(nitro_label)
	damage_label = Label.new()
	damage_label.text = "DAMAGE 0%"
	damage_label.add_theme_font_size_override("font_size", 16)
	damage_label.add_theme_color_override("font_color", Color(0.66, 0.81, 0.92))
	info_column.add_child(damage_label)

	nitro_gauge = _make_hud_gauge("NitroGauge", Color(0.08, 0.78, 1.0))
	info_column.add_child(nitro_gauge)
	damage_gauge = _make_hud_gauge("DamageGauge", Color(1.0, 0.28, 0.18))
	damage_gauge.fill_mode = ProgressBar.FILL_END_TO_BEGIN
	info_column.add_child(damage_gauge)

	var top_bar := HBoxContainer.new()
	top_bar.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	top_bar.position = Vector2(-424.0, 24.0)
	top_bar.size = Vector2(400.0, 48.0)
	hud.add_child(top_bar)

	var quality_selector := OptionButton.new()
	quality_selector.custom_minimum_size = Vector2(112.0, 44.0)
	quality_selector.add_item("Auto quality", 0)
	quality_selector.add_item("Performance", 1)
	quality_selector.add_item("Balanced", 2)
	quality_selector.add_item("Ultra", 3)
	quality_selector.selected = 0
	_style_hud_button(quality_selector, Color(0.08, 0.72, 1.0))
	quality_selector.item_selected.connect(_on_quality_selected)
	top_bar.add_child(quality_selector)

	difficulty_button = Button.new()
	difficulty_button.text = "AI: NORMAL"
	difficulty_button.custom_minimum_size = Vector2(100.0, 44.0)
	difficulty_button.pressed.connect(_cycle_difficulty)
	_style_hud_button(difficulty_button, Color(0.08, 0.72, 1.0))
	top_bar.add_child(difficulty_button)

	pause_button = Button.new()
	pause_button.text = "Pause"
	pause_button.custom_minimum_size = Vector2(84.0, 44.0)
	pause_button.pressed.connect(_toggle_pause)
	_style_hud_button(pause_button, Color(0.08, 0.72, 1.0))
	top_bar.add_child(pause_button)

	var restart_button := Button.new()
	restart_button.text = "Restart"
	restart_button.custom_minimum_size = Vector2(84.0, 44.0)
	restart_button.pressed.connect(_restart_race)
	_style_hud_button(restart_button, Color(1.0, 0.48, 0.22))
	top_bar.add_child(restart_button)

	var minimap_panel := PanelContainer.new()
	minimap_panel.name = "RaceMinimapPanel"
	minimap_panel.anchor_left = 1.0
	minimap_panel.anchor_right = 1.0
	minimap_panel.offset_left = -214.0
	minimap_panel.offset_right = -24.0
	minimap_panel.offset_top = 82.0
	minimap_panel.offset_bottom = 222.0
	minimap_panel.add_theme_stylebox_override("panel", _make_hud_panel_style(Color(0.08, 0.72, 1.0)))
	hud.add_child(minimap_panel)
	race_minimap = Control.new()
	race_minimap.name = "RaceMinimap"
	race_minimap.set_script(RaceMinimapScript)
	race_minimap.custom_minimum_size = Vector2(160.0, 112.0)
	race_minimap.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	minimap_panel.add_child(race_minimap)

	var steering_group := HBoxContainer.new()
	steering_group.anchor_top = 1.0
	steering_group.anchor_bottom = 1.0
	steering_group.offset_left = 24.0
	steering_group.offset_top = -112.0
	steering_group.offset_right = 224.0
	steering_group.offset_bottom = -20.0
	hud.add_child(steering_group)
	_add_hold_button(steering_group, "◀", _set_touch_left)
	_add_hold_button(steering_group, "▶", _set_touch_right)

	var pedal_group := HBoxContainer.new()
	pedal_group.anchor_left = 1.0
	pedal_group.anchor_top = 1.0
	pedal_group.anchor_right = 1.0
	pedal_group.anchor_bottom = 1.0
	pedal_group.offset_left = -416.0
	pedal_group.offset_top = -112.0
	pedal_group.offset_right = -24.0
	pedal_group.offset_bottom = -20.0
	hud.add_child(pedal_group)
	_add_hold_button(pedal_group, "NITRO", _set_touch_nitro)
	_add_hold_button(pedal_group, "DRIFT", _set_touch_drift)
	_add_hold_button(pedal_group, "Brake", _set_touch_brake)
	_add_hold_button(pedal_group, "GO", _set_touch_accelerate)

	finish_panel = PanelContainer.new()
	finish_panel.anchor_left = 0.5
	finish_panel.anchor_top = 0.5
	finish_panel.anchor_right = 0.5
	finish_panel.anchor_bottom = 0.5
	finish_panel.offset_left = -230.0
	finish_panel.offset_top = -132.0
	finish_panel.offset_right = 230.0
	finish_panel.offset_bottom = 132.0
	finish_panel.add_theme_stylebox_override("panel", _make_hud_panel_style(Color(0.08, 0.9, 0.68)))
	finish_panel.visible = false
	hud.add_child(finish_panel)
	finish_label = Label.new()
	finish_label.text = "RACE COMPLETE"
	finish_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	finish_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	finish_label.add_theme_font_size_override("font_size", 26)
	finish_label.custom_minimum_size = Vector2(420.0, 220.0)
	finish_panel.add_child(finish_label)

func _make_hud_panel_style(accent: Color) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = Color(0.012, 0.026, 0.055, 0.84)
	style.border_color = Color(accent.r, accent.g, accent.b, 0.68)
	style.set_border_width_all(1)
	style.set_corner_radius_all(10)
	style.content_margin_left = 14.0
	style.content_margin_right = 14.0
	style.content_margin_top = 10.0
	style.content_margin_bottom = 10.0
	return style

func _make_hud_gauge(gauge_name: String, accent: Color) -> ProgressBar:
	var gauge := ProgressBar.new()
	gauge.name = gauge_name
	gauge.custom_minimum_size = Vector2(260.0, 7.0)
	gauge.min_value = 0.0
	gauge.max_value = 100.0
	gauge.show_percentage = false
	gauge.value = 100.0 if gauge_name == "NitroGauge" else 0.0
	var track := StyleBoxFlat.new()
	track.bg_color = Color(0.08, 0.13, 0.19, 0.92)
	track.set_corner_radius_all(4)
	var fill := StyleBoxFlat.new()
	fill.bg_color = accent
	fill.set_corner_radius_all(4)
	gauge.add_theme_stylebox_override("background", track)
	gauge.add_theme_stylebox_override("fill", fill)
	return gauge

func _style_hud_button(button: Button, accent: Color) -> void:
	var normal := StyleBoxFlat.new()
	normal.bg_color = Color(0.018, 0.038, 0.075, 0.88)
	normal.border_color = Color(accent.r, accent.g, accent.b, 0.55)
	normal.set_border_width_all(1)
	normal.set_corner_radius_all(8)
	normal.content_margin_left = 9.0
	normal.content_margin_right = 9.0
	var hover := normal.duplicate() as StyleBoxFlat
	hover.bg_color = Color(0.035, 0.095, 0.15, 0.96)
	hover.border_color = Color(accent.r, accent.g, accent.b, 0.95)
	var pressed := normal.duplicate() as StyleBoxFlat
	pressed.bg_color = Color(accent.r * 0.16, accent.g * 0.16, accent.b * 0.16, 0.96)
	button.add_theme_stylebox_override("normal", normal)
	button.add_theme_stylebox_override("hover", hover)
	button.add_theme_stylebox_override("pressed", pressed)
	button.add_theme_color_override("font_color", Color(0.88, 0.95, 1.0))
	button.add_theme_color_override("font_hover_color", Color.WHITE)
	button.add_theme_color_override("font_pressed_color", Color.WHITE)

func _add_hold_button(parent: HBoxContainer, caption: String, callback: Callable) -> void:
	var button := Button.new()
	button.text = caption
	button.custom_minimum_size = Vector2(92.0, 76.0)
	button.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	button.add_theme_font_size_override("font_size", 22)
	_style_hud_button(button, Color(0.08, 0.72, 1.0))
	button.button_down.connect(callback.bind(true))
	button.button_up.connect(callback.bind(false))
	parent.add_child(button)

func _set_touch_left(value: bool) -> void:
	touch_left = value

func _set_touch_right(value: bool) -> void:
	touch_right = value

func _set_touch_brake(value: bool) -> void:
	touch_brake = value

func _set_touch_accelerate(value: bool) -> void:
	touch_accelerate = value

func _set_touch_drift(value: bool) -> void:
	touch_drift = value

func _set_touch_nitro(value: bool) -> void:
	touch_nitro = value

func _on_quality_selected(index: int) -> void:
	_apply_quality(_resolve_auto_quality() if index == 0 else index)

func _cycle_difficulty() -> void:
	_set_difficulty((difficulty_level + 1) % AI_SPEED_PRESETS.size())

func _set_difficulty(index: int) -> void:
	difficulty_level = clampi(index, 0, AI_SPEED_PRESETS.size() - 1)
	opponent_speeds.assign(AI_SPEED_PRESETS[difficulty_level])
	ai_tactical_aggression = [0.45, 0.75, 1.0][difficulty_level]
	if difficulty_button != null:
		var names := ["EASY", "NORMAL", "HARD"]
		difficulty_button.text = "AI: " + names[difficulty_level]

static func resolve_auto_quality_for_platform(is_android: bool) -> int:
	# Android starts on Balanced; Performance remains selectable if profiling needs it.
	return 2

func _resolve_auto_quality() -> int:
	return resolve_auto_quality_for_platform(OS.get_name() == "Android")

func _apply_quality(profile: int) -> void:
	# Tiered visual effects: keep the Android Compatibility path conservative,
	# while the desktop Forward+ target receives the full cinematic treatment.
	var is_android := OS.get_name() == "Android"
	var is_desktop_forward := not is_android
	var selected_profile := clampi(profile, 1, 3)

	# The night circuit is lit by practical shadowless floodlights; directional moon
	# shadows create broad black bands across the racing surface and waste mobile GPU time.
	sun.shadow_enabled = false
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS if selected_profile >= 3 else DirectionalLight3D.SHADOW_ORTHOGONAL
	sun.shadow_bias = 0.035 if selected_profile >= 3 else 0.06
	sun.shadow_normal_bias = 1.2 if selected_profile >= 3 else 1.8
	sun.light_energy = 1.3 if selected_profile == 1 else 1.4 if selected_profile == 2 else 1.5

	world_environment.ambient_light_energy = 1.12 if selected_profile == 1 else 1.05 if selected_profile == 2 else 0.98
	world_environment.tonemap_exposure = 1.08 if selected_profile == 1 else 1.15 if selected_profile == 2 else 1.18
	world_environment.tonemap_white = 1.0 if selected_profile == 1 else 1.15

	# Glow makes emissive headlights, circuit fixtures and nitro plumes read as light.
	# Godot Mobile supports glow; Android uses reduced intensity pending on-device profiling.
	world_environment.glow_enabled = selected_profile >= 2
	world_environment.glow_intensity = (0.28 if is_android else 0.42) if selected_profile == 2 else (0.42 if is_android else 0.62)
	world_environment.glow_strength = 0.75 if selected_profile == 2 else 0.9
	world_environment.glow_bloom = 0.08 if selected_profile == 2 else 0.14

	# SSAO adds contact depth to the desktop Ultra tier; it remains Forward+-only.
	world_environment.ssao_enabled = is_desktop_forward and selected_profile >= 3
	world_environment.ssao_radius = 1.4
	world_environment.ssao_intensity = 1.25
	world_environment.ssao_power = 1.35

func _toggle_pause() -> void:
	if race_finished:
		return
	paused = not paused
	pause_button.text = "Resume" if paused else "Pause"
	if racing_audio != null:
		racing_audio.set_paused(paused)

func _finish_race() -> void:
	race_finished = true
	speed = 0.0
	if racing_audio != null:
		racing_audio.set_vehicle_state(0.0, false, false, 0.0, 0.0)
		racing_audio.set_paused(true)
	touch_accelerate = false
	touch_brake = false
	touch_left = false
	touch_right = false
	touch_drift = false
	touch_nitro = false
	lateral_velocity = 0.0
	physics_state["longitudinal_speed"] = 0.0
	physics_state["lateral_speed"] = 0.0
	physics_state["yaw_rate"] = 0.0
	pause_button.disabled = true
	speed_label.text = "ASTRION RACING  |  0 km/h"
	lap_label.text = "LAP %02d COMPLETE  |  RACE TIME %s" % [RACE_LAPS, _format_race_time(race_elapsed)]
	var best_lap_text := "--:--.--" if best_lap_time < 0.0 else _format_race_time(best_lap_time)
	var sector_one := "--:--.--" if best_sector_times[0] < 0.0 else _format_race_time(best_sector_times[0])
	var sector_two := "--:--.--" if best_sector_times[1] < 0.0 else _format_race_time(best_sector_times[1])
	var sector_three := "--:--.--" if best_sector_times[2] < 0.0 else _format_race_time(best_sector_times[2])
	finish_label.text = "RACE COMPLETE\nPOSITION %d/%d\nTIME %s\nBEST LAP %s\nBEST SECTORS  %s  /  %s  /  %s" % [
		_get_race_position(), opponent_cars.size() + 1, _format_race_time(race_elapsed),
		best_lap_text, sector_one, sector_two, sector_three
	]
	finish_panel.visible = true

func _restart_race() -> void:
	get_tree().reload_current_scene()

func _calculate_player_slipstream_multiplier() -> float:
	var best_multiplier := 1.0
	var angle := track_angle - PI * 0.5
	var local_radius := maxf(Vector3(-TRACK_RADIUS_X * sin(angle), 0.0, TRACK_RADIUS_Z * cos(angle)).length(), 1.0)
	for index in range(opponent_angles.size()):
		var distance_ahead := wrapf(opponent_angles[index] - track_angle, -PI, PI) * local_radius
		var lateral_gap := absf(lateral_offset - opponent_lane_offsets[index])
		best_multiplier = maxf(best_multiplier, calculate_slipstream_multiplier(distance_ahead, lateral_gap, speed))
	return best_multiplier


func _step_player_physics(throttle: float, brake_input: float, steer_input: float, drift: bool, nitro: bool, delta: float) -> void:
	physics_accumulator += minf(delta, 0.1)
	while physics_accumulator + 0.0000001 >= PHYSICS_STEP:
		var angle := track_angle - PI * 0.5
		var derivative := Vector3(-TRACK_RADIUS_X * sin(angle), 0.0, TRACK_RADIUS_Z * cos(angle))
		var local_radius := maxf(derivative.length(), 1.0)
		# The validated bicycle model supplies mass, engine force, braking and aerodynamic drag.
		# Lateral control stays in track coordinates so the player always races the oval.
		physics_state["position"] = Vector2.ZERO
		physics_state["heading"] = 0.0
		physics_state["lateral_speed"] = 0.0
		physics_state["yaw_rate"] = 0.0
		var surface_point := _oval_point(angle) + _oval_side(angle) * lateral_offset
		var wet_grip := calculate_wet_surface_grip(surface_point.x, surface_point.z)
		current_wet_grip = wet_grip
		draft_multiplier = _calculate_player_slipstream_multiplier() if throttle > 0.0 and brake_input <= 0.0 else 1.0
		physics_state = BicycleDynamics.step(physics_state, {
			"throttle": throttle * calculate_traction_control_factor(throttle, speed, lateral_velocity, drift),
			"surface_grip": wet_grip,
			"drag_multiplier": 1.0 / draft_multiplier,
			"brake": brake_input * calculate_abs_brake_factor(brake_input, speed, lateral_velocity),
			"steer": 0.0,
			"drift": false
		}, physics_parameters, PHYSICS_STEP)
		speed = float(physics_state["longitudinal_speed"])
		track_angle += speed * PHYSICS_STEP / local_radius

		# Arcade lateral inertia: drift mode lowers lateral grip and lets the rear slide longer.
		player_drift_blend = move_toward(player_drift_blend, 1.0 if drift else 0.0, (3.2 if drift else 2.2) * PHYSICS_STEP)
		var lateral_grip := calculate_player_lateral_grip_blend(speed, player_drift_blend, brake_input) * wet_grip
		var steering_authority := calculate_speed_sensitive_steering_factor(speed, drift)
		var target_lateral_velocity := calculate_player_lateral_target_velocity(steer_input, speed, drift) * steering_authority
		var recovery_assist := calculate_countersteer_recovery_multiplier(steer_input, lateral_velocity, drift)
		lateral_velocity = move_toward(
			lateral_velocity, target_lateral_velocity, 16.0 * lateral_grip * recovery_assist * PHYSICS_STEP
		)
		lateral_offset += lateral_velocity * PHYSICS_STEP
		var lateral_limit := ROAD_WIDTH * 0.5 - 2.0
		var clamped_offset := clampf(lateral_offset, -lateral_limit, lateral_limit)
		if not is_equal_approx(lateral_offset, clamped_offset):
			lateral_offset = clamped_offset
			lateral_velocity = -lateral_velocity * 0.15
			damage = minf(damage + 18.0 * PHYSICS_STEP, 100.0)
			physics_state["longitudinal_speed"] = move_toward(
				float(physics_state["longitudinal_speed"]), 0.0, 30.0 * PHYSICS_STEP
			)
			speed = float(physics_state["longitudinal_speed"])
		physics_accumulator = maxf(physics_accumulator - PHYSICS_STEP, 0.0)

func _resolve_vehicle_collisions(delta: float) -> void:
	collision_cooldown = maxf(collision_cooldown - delta, 0.0)
	if collision_cooldown > 0.0:
		return
	var player_position := Vector2(car.position.x, car.position.z)
	var side := _oval_side(track_angle - PI * 0.5)
	var side_2d := Vector2(side.x, side.z)
	for opponent in opponent_cars:
		var opponent_position := Vector2(opponent.position.x, opponent.position.z)
		if player_position.distance_to(opponent_position) >= 3.1:
			continue
		var impact_direction := (opponent_position - player_position).normalized()
		var impact_side := signf(impact_direction.dot(side_2d))
		lateral_velocity -= impact_side * 3.0
		lateral_offset = clampf(lateral_offset - impact_side * 0.35, -ROAD_WIDTH * 0.5 + 2.0, ROAD_WIDTH * 0.5 - 2.0)
		speed = move_toward(speed, 0.0, 12.0)
		physics_state["longitudinal_speed"] = speed
		damage = minf(damage + 12.0, 100.0)
		collision_cooldown = 0.65
		return

func _update_car_pose(delta: float) -> void:
	var angle := track_angle - PI * 0.5
	var tangent := _oval_tangent(angle)
	var longitudinal_acceleration := 0.0
	if delta > 0.000001:
		longitudinal_acceleration = (speed - previous_speed) / delta
		previous_speed = speed
	var grade_pitch := atan2(tangent.y, Vector2(tangent.x, tangent.z).length())
	var target_pitch := calculate_chassis_pitch(longitudinal_acceleration) + grade_pitch
	var target_roll := calculate_chassis_roll(steering, lateral_velocity) + calculate_track_bank(angle)
	var response := clampf(delta * 5.5, 0.0, 1.0)
	chassis_pitch = lerpf(chassis_pitch, target_pitch, response)
	chassis_roll = lerpf(chassis_roll, target_roll, response)
	if player_chassis_visual != null:
		player_chassis_visual.rotation.x = chassis_pitch
		player_chassis_visual.rotation.z = chassis_roll
	var center := _oval_point(angle)
	var side := _oval_side(angle)
	car.position = center + side * lateral_offset + Vector3.UP * 0.65
	# Godot's +Y yaw turns the car's -Z nose toward local -X; driver-left is local +X.
	# Invert the visual yaw and wheel angle so steering, lateral motion and wheel direction agree.
	car.rotation.y = atan2(-tangent.x, -tangent.z) + steering * 0.12 + lateral_velocity * 0.01

func _update_player_brake_lights(brake_input: float) -> void:
	if player_brake_light_material == null:
		return
	# Brake lamps respond continuously to pedal pressure instead of snapping on/off.
	player_brake_light_material.emission_energy_multiplier = calculate_brake_light_energy(brake_input)

func _process(delta: float) -> void:
	if paused or race_finished:
		return
	if not race_started:
		countdown_remaining = maxf(countdown_remaining - delta, 0.0)
		if countdown_remaining > 0.0:
			countdown_label.text = str(ceili(countdown_remaining))
		else:
			race_started = true
			start_lights_green = true
			_set_start_lights(true)
			countdown_label.text = "GO!"
			go_flash_remaining = 0.65
		return
	if go_flash_remaining > 0.0:
		go_flash_remaining = maxf(go_flash_remaining - delta, 0.0)
		if go_flash_remaining <= 0.0:
			countdown_label.visible = false

	var throttle := maxf(Input.get_action_strength("accelerate"), 1.0 if touch_accelerate else 0.0)
	var brake_input := maxf(Input.get_action_strength("brake"), 1.0 if touch_brake else 0.0)
	var steer_input := resolve_steering_input(
		Input.get_action_strength("steer_left"),
		Input.get_action_strength("steer_right"),
		touch_left,
		touch_right
	)

	var drift_active := touch_drift or Input.is_key_pressed(KEY_SHIFT)
	var nitro_requested := touch_nitro or Input.is_key_pressed(KEY_SPACE)
	var nitro_active := nitro_requested and throttle > 0.0 and nitro_charge > 0.0
	nitro_charge = calculate_player_nitro_charge(nitro_charge, nitro_active, drift_active, speed, steering, lateral_velocity, delta)
	physics_parameters["max_speed"] = MAX_SPEED * (1.2 if nitro_active else 1.0)
	physics_parameters["max_engine_force"] = 8500.0 * (1.75 if nitro_active else 1.0) * (1.0 - damage * 0.002)

	var previous_track_angle := track_angle
	race_elapsed += delta
	steering = move_toward(steering, steer_input, STEERING_RATE * 2.0 * delta)
	for wheel_pivot in player_front_wheel_pivots:
		wheel_pivot.rotation.y = steering * 0.42
	_step_player_physics(throttle, brake_input, steering, drift_active, nitro_active, delta)
	if racing_audio != null:
		racing_audio.set_vehicle_state(speed, nitro_active, drift_active, brake_input, throttle, lateral_velocity)
	var drift_smoke_intensity := calculate_drift_smoke_intensity(drift_active, speed, lateral_velocity)
	for smoke in tire_smoke_emitters:
		smoke.amount_ratio = drift_smoke_intensity
		smoke.emitting = drift_smoke_intensity > 0.0
	var wet_spray_intensity := calculate_wet_spray_intensity(current_wet_grip, speed)
	for spray in tire_spray_emitters:
		spray.amount_ratio = wet_spray_intensity
		spray.emitting = wet_spray_intensity > 0.08
	_update_player_brake_lights(brake_input)
	_update_car_pose(delta)
	# A restrained speed FOV ramp adds velocity feedback without expensive post effects.
	var target_fov := calculate_camera_fov(speed, nitro_active)
	camera.fov = lerpf(camera.fov, target_fov, minf(delta * 4.0, 1.0))
	var camera_forward := -car.global_transform.basis.z.normalized()
	var camera_target := car.global_position + camera_forward * calculate_camera_lookahead(speed, nitro_active) + Vector3.UP * 0.25
	camera.look_at(camera_target, Vector3.UP)
	var camera_follow_weight := minf(delta * 3.5, 1.0)
	var camera_vibration := calculate_camera_vibration(speed, lateral_velocity, nitro_active, race_elapsed)
	camera.position.x = lerpf(camera.position.x, calculate_camera_lateral_offset(steering, lateral_velocity) + camera_vibration.x, camera_follow_weight)
	camera.position.y = lerpf(camera.position.y, calculate_camera_follow_height(speed) + camera_vibration.y, camera_follow_weight)
	camera.position.z = lerpf(camera.position.z, calculate_camera_follow_distance(speed, nitro_active), camera_follow_weight)
	camera.rotation.z = lerpf(camera.rotation.z, calculate_camera_roll(steering, lateral_velocity, nitro_active), minf(delta * 4.5, 1.0))
	for flame in nitro_flames:
		flame.visible = nitro_active
	# Rotate the wheel meshes from travelled distance; no animation nodes or physics bodies needed.
	var player_wheel_step := speed * delta / 0.39
	if not player_wheel_spin_pivots.is_empty():
		for wheel_pivot in player_wheel_spin_pivots:
			wheel_pivot.rotation.z += player_wheel_step
	else:
		for wheel in player_wheel_meshes:
			wheel.rotation.x += player_wheel_step
	_update_opponent_poses(delta)
	_update_near_miss_rewards(delta)
	_record_sector_crossings(previous_track_angle, track_angle)
	race_minimap.call("set_race_state", track_angle, opponent_angles)
	_resolve_vehicle_collisions(delta)
	var crossed_lap := int(floor(maxf(track_angle, 0.0) / TAU))
	if crossed_lap > completed_laps:
		completed_laps = crossed_lap
		var finished_lap_time := race_elapsed - lap_started_at
		if best_lap_time < 0.0 or finished_lap_time < best_lap_time:
			best_lap_time = finished_lap_time
			RaceRecordStore.save_track_records("night_city_circuit", best_lap_time, best_sector_times)
		lap_started_at = race_elapsed

	var lap_number := completed_laps + 1
	var current_lap_time := race_elapsed - lap_started_at
	speed_label.text = "ASTRION RACING  |  %d km/h" % int(absf(speed) * 3.6)
	var engine_gear := RacingAudio.calculate_engine_gear(speed)
	var engine_rpm_ratio := RacingAudio.calculate_engine_rpm_ratio(speed)
	gear_label.text = "GEAR %d  |  RPM %04d" % [engine_gear, int(round(800.0 + engine_rpm_ratio * 7200.0))]
	rpm_gauge.value = engine_rpm_ratio * 100.0
	var traction_factor := calculate_traction_control_factor(throttle, speed, lateral_velocity, drift_active)
	var abs_factor := calculate_abs_brake_factor(brake_input, speed, lateral_velocity)
	var traction_cut := int(round((1.0 - traction_factor) * 100.0))
	var abs_modulation := int(round((1.0 - abs_factor) * 100.0))
	var draft_status := "  |  DRAFT +%d%%" % int(round((draft_multiplier - 1.0) * 100.0)) if draft_multiplier > 1.005 else ""
	assist_label.text = "TCS %s  |  ABS %s%s" % [("CUT %d%%" % traction_cut) if traction_cut > 0 else "READY", ("MOD %d%%" % abs_modulation) if abs_modulation > 0 else "READY", draft_status]
	assist_label.add_theme_color_override("font_color", Color(1.0, 0.68, 0.24) if traction_cut > 0 or abs_modulation > 0 else Color(0.42, 0.84, 1.0))
	lap_label.text = "LAP %02d  |  TIME %s  |  BEST %s" % [lap_number, _format_race_time(current_lap_time), "--:--.--" if best_lap_time < 0.0 else _format_race_time(best_lap_time)]
	race_position_label.text = "POSITION %d/%d" % [_get_race_position(), opponent_cars.size() + 1]
	nitro_label.text = "NITRO %d%%" % int(round(nitro_charge))
	damage_label.text = "DAMAGE %d%%" % int(round(damage))
	nitro_gauge.value = nitro_charge
	damage_gauge.value = damage
	if completed_laps >= RACE_LAPS:
		_finish_race()

func _format_race_time(seconds: float) -> String:
	var centiseconds := int(floor(seconds * 100.0))
	var minutes := int(centiseconds / 6000)
	var whole_seconds := int(centiseconds / 100) % 60
	var hundredths := centiseconds % 100
	return "%02d:%02d.%02d" % [minutes, whole_seconds, hundredths]

static func calculate_sector_index(progress_angle: float) -> int:
	return clampi(int(floor(fposmod(progress_angle, TAU) / (TAU / 3.0))), 0, 2)

func _record_sector_crossings(previous_angle: float, current_angle: float) -> void:
	var previous_sequence := int(floor(maxf(previous_angle, 0.0) / (TAU / 3.0)))
	var current_sequence := int(floor(maxf(current_angle, 0.0) / (TAU / 3.0)))
	for sequence in range(previous_sequence + 1, current_sequence + 1):
		var completed_sector := posmod(sequence - 1, 3)
		var split_time := maxf(race_elapsed - sector_started_at, 0.0)
		sector_times[completed_sector] = split_time
		if best_sector_times[completed_sector] < 0.0 or split_time < best_sector_times[completed_sector]:
			best_sector_times[completed_sector] = split_time
			RaceRecordStore.save_track_records("night_city_circuit", best_lap_time, best_sector_times)
		sector_started_at = race_elapsed
	if sector_label != null:
		var current_sector := calculate_sector_index(current_angle)
		var last_sector := posmod(current_sector - 1, 3)
		var live_time := _format_race_time(maxf(race_elapsed - sector_started_at, 0.0))
		var last_time := "--:--.--" if sector_times[last_sector] < 0.0 else _format_race_time(sector_times[last_sector])
		var best_time := "--:--.--" if best_sector_times[last_sector] < 0.0 else _format_race_time(best_sector_times[last_sector])
		sector_label.text = "S%d  LIVE %s  LAST %s  BEST %s" % [current_sector + 1, live_time, last_time, best_time]

func _material(color: Color, roughness: float) -> StandardMaterial3D:
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	material.roughness = roughness
	return material