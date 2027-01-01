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
const SignatureCircuitDefinitionScript = preload("res://scripts/track/signature_circuit_definition.gd")
const SignatureCircuitRuntimeScript = preload("res://scripts/track/signature_circuit_runtime.gd")
const TrackFactoryRuntimeScript = preload("res://scripts/track/track_factory_runtime.gd")
const SceneryAnchorGeneratorScript = preload("res://scripts/track/scenery_anchor_generator.gd")
const SceneryBatchPlannerScript = preload("res://scripts/track/scenery_batch_planner.gd")
const SceneryMultiMeshBuilderScript = preload("res://scripts/track/scenery_multimesh_builder.gd")
const RaceRecordStore = preload("res://scripts/race_record_store.gd")
const RaceSettingsStore = preload("res://scripts/race_settings_store.gd")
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

var active_track_id := "night_city_circuit"
var active_track_definition: Dictionary = {}
var active_route_sampler: RefCounted
var active_route_min_curvature_radius := 1.0
var active_route_max_curvature_radius := 1.0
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
var tire_wear := 0.0
var tire_temperature := 70.0
var player_tire_compound := 1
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
var track_selector: OptionButton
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
var opponent_tire_wear: Array[float] = []
var opponent_tire_temperature: Array[float] = []
var opponent_tire_compounds: Array[int] = []
var opponent_nitro_charges: Array[float] = []
var opponent_nitro_active: Array[bool] = []
var opponent_nitro_flames: Array[Array] = []
var opponent_tire_spray_emitters: Array[Array] = []
var opponent_speed_profiles: Array[Array] = []
var opponent_driver_performance: Array[Dictionary] = []
var race_position_label: Label
var race_gap_label: Label
var nitro_label: Label
var damage_label: Label
var tire_condition_label: Label
var tire_compound_selector: OptionButton
var near_miss_label: Label
var near_miss_flash_remaining := 0.0
var previous_opponent_pass_gaps: Array[float] = []
var opponent_near_miss_lap_rewards: Array[int] = []
var nitro_flames: Array[MeshInstance3D] = []
var player_brake_lights: Array[MeshInstance3D] = []
var player_brake_light_material: StandardMaterial3D
var hero_active_aero_pivot: Node3D
var hero_active_aero_brake_material: StandardMaterial3D
var player_brake_rotor_materials: Array[StandardMaterial3D] = []
var brake_rotor_heat := 0.0
var player_chassis_visual: Node3D
var tire_smoke_emitters: Array[GPUParticles3D] = []
var tire_spray_emitters: Array[GPUParticles3D] = []
var damage_smoke_emitter: GPUParticles3D
var impact_spark_emitter: GPUParticles3D
var current_wet_grip := 1.0
var previous_speed := 0.0
var chassis_pitch := 0.0
var chassis_roll := 0.0
var player_wheel_meshes: Array[MeshInstance3D] = []
var player_wheel_spin_pivots: Array[Node3D] = []
var player_wheel_rest_positions: Array[Vector3] = []
var player_wheel_suspension_velocities: Array[float] = []
var player_front_wheel_pivots: Array[Node3D] = []
var player_steering_wheel_control: Node3D
var player_steering_wheel_rest_rotation := Vector3.ZERO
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
var performance_overlay: PanelContainer
var performance_overlay_label: Label
var performance_frame_samples: Array[float] = []
var performance_sample_elapsed := 0.0


static func resolve_steering_input(left_action: float, right_action: float, left_touch: bool, right_touch: bool) -> float:
	# Positive steering means driver-left; negative means driver-right.
	var input_value := left_action - right_action
	input_value += (1.0 if left_touch else 0.0) - (1.0 if right_touch else 0.0)
	return clampf(input_value, -1.0, 1.0)

static func calculate_driver_left_side(tangent: Vector3) -> Vector3:
	# With Godot's -Z forward convention, local -X is driver-left.
	var flat_tangent := Vector3(tangent.x, 0.0, tangent.z)
	if not flat_tangent.is_finite() or flat_tangent.length_squared() <= 0.000001:
		return Vector3.ZERO
	flat_tangent = flat_tangent.normalized()
	return Vector3(flat_tangent.z, 0.0, -flat_tangent.x)

static func calculate_player_heading_yaw(tangent: Vector3) -> float:
	# Rotate local -Z onto the track tangent; local -X then aligns with driver-left.
	var flat_tangent := Vector3(tangent.x, 0.0, tangent.z)
	if not flat_tangent.is_finite() or flat_tangent.length_squared() <= 0.000001:
		return 0.0
	flat_tangent = flat_tangent.normalized()
	return atan2(-flat_tangent.x, -flat_tangent.z)

static func apply_touch_steering_layout_direction(group: Control) -> void:
	# Keep ◀ physically on the left and ▶ on the right even under RTL device locales.
	if group != null:
		group.layout_direction = Control.LAYOUT_DIRECTION_LTR

static func calculate_frame_time_percentile(samples: Array[float], percentile: float) -> float:
	if samples.is_empty():
		return 0.0
	var sorted_samples := samples.duplicate()
	sorted_samples.sort()
	var sample_position := clampf(percentile, 0.0, 1.0) * float(sorted_samples.size() - 1)
	var lower_index := floori(sample_position)
	var upper_index := ceili(sample_position)
	return lerpf(sorted_samples[lower_index], sorted_samples[upper_index], sample_position - float(lower_index))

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
	# Lower the chase camera to keep the hero body, cockpit and wheel stance readable.
	return 3.55 + clampf(vehicle_speed / MAX_SPEED, 0.0, 1.0) * 0.3

static func calculate_camera_follow_distance(vehicle_speed: float, nitro_active: bool) -> float:
	# A closer chase framing gives the hero car more screen presence without hiding the road.
	return 5.25 + clampf(vehicle_speed / MAX_SPEED, 0.0, 1.0) * 0.75 + (0.3 if nitro_active else 0.0)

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

static func calculate_damage_engine_factor(damage_amount: float) -> float:
	# Progressive engine degradation; even a wrecked car retains enough power to limp home.
	return 1.0 - clampf(damage_amount, 0.0, 100.0) * 0.002

static func calculate_damage_top_speed_factor(damage_amount: float) -> float:
	# Severe body damage compromises aerodynamics and limits maximum speed by up to 12%.
	return 1.0 - clampf(damage_amount, 0.0, 100.0) * 0.0012

static func calculate_damage_steering_factor(damage_amount: float) -> float:
	# Bent suspension/steering response becomes progressively less precise after impacts.
	return 1.0 - clampf(damage_amount, 0.0, 100.0) * 0.0018

static func calculate_damage_drag_multiplier(damage_amount: float) -> float:
	return 1.0 + clampf(damage_amount, 0.0, 100.0) * 0.0018


static func calculate_damage_smoke_intensity(damage_amount: float) -> float:
	# A damaged powertrain starts smoking gradually; keep the plume subtle until serious damage.
	return clampf((clampf(damage_amount, 0.0, 100.0) - 8.0) / 72.0, 0.0, 0.72)

static func calculate_impact_spark_intensity(relative_speed: float) -> float:
	# Only meaningful impacts produce visible sparks; severity remains capped.
	return clampf((absf(relative_speed) - 4.0) / 28.0, 0.0, 1.0)

static func calculate_collision_normal_speed(relative_velocity: Vector2, impact_direction: Vector2) -> float:
	# Only velocity closing along the contact normal should determine impact severity.
	if impact_direction.length_squared() < 0.000001:
		return 0.0
	return absf(relative_velocity.dot(impact_direction.normalized()))

static func calculate_collision_severity(relative_speed: float) -> float:
	return clampf(absf(relative_speed) / 40.0, 0.0, 1.0)

static func calculate_collision_damage(relative_speed: float) -> float:
	return lerpf(5.0, 20.0, calculate_collision_severity(relative_speed))

static func calculate_collision_speed_loss(relative_speed: float) -> float:
	return lerpf(5.0, 17.0, calculate_collision_severity(relative_speed))

static func calculate_collision_lateral_impulse(relative_speed: float) -> float:
	return lerpf(1.2, 3.4, calculate_collision_severity(relative_speed))


static func calculate_steering_wheel_angle(steer_input: float) -> float:
	# The imported Spectral GT RS cockpit controller is authored around its local forward axis.
	# Mirror the steering-wheel response to the game's positive-left steering convention.
	return -clampf(steer_input, -1.0, 1.0) * deg_to_rad(14.0)

static func calculate_active_aero_deployment(vehicle_speed: float, brake_input: float) -> float:
	# Speed progressively loads the rear wing; hard braking raises it as an airbrake.
	if not is_finite(vehicle_speed) or not is_finite(brake_input):
		return 0.0
	var speed_ratio := clampf(vehicle_speed / MAX_SPEED, 0.0, 1.0)
	var speed_deployment := speed_ratio * speed_ratio * 0.62
	var braking_deployment := clampf(brake_input, 0.0, 1.0) * 0.92
	return clampf(maxf(speed_deployment, braking_deployment), 0.0, 1.0)

static func calculate_brake_rotor_heat_step(current_heat: float, brake_input: float, vehicle_speed: float, delta: float) -> float:
	if not is_finite(current_heat) or not is_finite(brake_input) or not is_finite(vehicle_speed) or not is_finite(delta) or delta <= 0.0:
		return 0.0
	var heat := clampf(current_heat, 0.0, 1.0)
	var speed_ratio := clampf(absf(vehicle_speed) / MAX_SPEED, 0.0, 1.0)
	var heat_gain := clampf(brake_input, 0.0, 1.0) * speed_ratio * 0.75
	var cooling_rate := 0.08 + speed_ratio * 0.28
	return clampf(heat + (heat_gain - cooling_rate * heat) * minf(delta, 0.1), 0.0, 1.0)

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

static func calculate_tire_wear_rate(vehicle_speed: float, lateral_speed_input: float, brake_demand: float, drift: bool) -> float:
	var speed_ratio := clampf(vehicle_speed / MAX_SPEED, 0.0, 1.0)
	var slip_ratio := clampf(absf(lateral_speed_input) / 18.0, 0.0, 1.0)
	var brake_ratio := clampf(brake_demand, 0.0, 1.0)
	return speed_ratio * (0.012 + slip_ratio * 0.11 + (0.06 if drift else 0.0) + brake_ratio * 0.025)

static func calculate_tire_temperature_step(current_temperature: float, vehicle_speed: float, lateral_speed_input: float, brake_demand: float, drift: bool, delta: float, ambient_temperature: float = 24.0) -> float:
	if delta <= 0.0:
		return current_temperature
	var speed_ratio := clampf(vehicle_speed / MAX_SPEED, 0.0, 1.0)
	var slip_ratio := clampf(absf(lateral_speed_input) / 18.0, 0.0, 1.0)
	var brake_ratio := clampf(brake_demand, 0.0, 1.0)
	var heat_rate := slip_ratio * 8.0 + brake_ratio * 5.0 + (3.0 if drift else 0.0)
	var cooling_rate := maxf(current_temperature - ambient_temperature, 0.0) * (0.012 + speed_ratio * 0.025)
	return clampf(current_temperature + (heat_rate - cooling_rate) * delta, ambient_temperature, 180.0)

static func calculate_tire_condition_grip(wear_percent: float, temperature: float) -> float:
	var wear_loss := clampf(wear_percent / 100.0, 0.0, 1.0) * 0.20
	var cold_loss := clampf((55.0 - temperature) / 35.0, 0.0, 1.0) * 0.12
	var hot_loss := clampf((temperature - 90.0) / 45.0, 0.0, 1.0) * 0.22
	return clampf(1.0 - wear_loss - cold_loss - hot_loss, 0.55, 1.0)

static func calculate_ai_tire_wear_rate(vehicle_speed: float, corner_load_ratio: float, brake_demand: float) -> float:
	var speed_ratio := clampf(vehicle_speed / MAX_SPEED, 0.0, 1.0)
	var corner_load := clampf(corner_load_ratio, 0.0, 1.0)
	var brake_ratio := clampf(brake_demand, 0.0, 1.0)
	return speed_ratio * (0.006 + corner_load * 0.018 + brake_ratio * 0.012)

static func calculate_tire_compound_wear_multiplier(compound_index: int) -> float:
	# Soft tires trade short-run grip for faster degradation; hard tires favor endurance.
	match clampi(compound_index, 0, 2):
		0:
			return 1.35
		1:
			return 1.0
		_:
			return 0.78

static func calculate_tire_compound_grip(condition_grip: float, compound_index: int) -> float:
	var grip_multiplier := 1.035 if compound_index == 0 else 1.0 if compound_index == 1 else 0.975
	return clampf(condition_grip * grip_multiplier, 0.55, 1.04)

static func calculate_compound_tire_wear_rate(base_rate: float, compound_index: int) -> float:
	return maxf(base_rate, 0.0) * calculate_tire_compound_wear_multiplier(compound_index)

static func calculate_tire_compound_temperature_factor(temperature: float, compound_index: int) -> float:
	# Soft rubber works hottest; hard rubber reaches its useful window earlier.
	var optimum_temperature := 86.0 if compound_index == 0 else 78.0 if compound_index == 1 else 70.0
	var temperature_error := absf(temperature - optimum_temperature)
	return clampf(1.0 - temperature_error * 0.0025, 0.82, 1.0)

static func tire_compound_name(compound_index: int) -> String:
	return ["SOFT", "MEDIUM", "HARD"][clampi(compound_index, 0, 2)]

static func calculate_ai_tire_temperature_step(current_temperature: float, corner_load_ratio: float, brake_demand: float, vehicle_speed: float, delta: float, ambient_temperature: float = 24.0) -> float:
	if delta <= 0.0:
		return current_temperature
	var corner_load := clampf(corner_load_ratio, 0.0, 1.0)
	var brake_ratio := clampf(brake_demand, 0.0, 1.0)
	var speed_ratio := clampf(vehicle_speed / MAX_SPEED, 0.0, 1.0)
	var heat_rate := corner_load * 2.0 + brake_ratio * 2.0
	var cooling_rate := maxf(current_temperature - ambient_temperature, 0.0) * (0.012 + speed_ratio * 0.025)
	return clampf(current_temperature + (heat_rate - cooling_rate) * delta, ambient_temperature, 180.0)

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
static func calculate_ai_lane_transition_penalty(candidate_offset: float, current_offset: float, occupied_offset: float, longitudinal_gap: float, relative_closing_speed: float, transition_duration: float = 0.8, safety_distance: float = 8.0) -> float:
	# Score the full lateral path, not just the destination lane. Predict whether
	# the rival will reach the car while the steering transition is still underway.
	if transition_duration <= 0.0 or safety_distance <= 0.0:
		return 0.0
	var closing_toward := relative_closing_speed * signf(longitudinal_gap)
	# A widening gap is not a reason to abort a lane change; match the
	# convergence convention used by the destination-lane conflict model.
	if closing_toward < -0.5:
		return 0.0
	var maximum_penalty := 0.0
	for sample_index in range(1, 5):
		var progress := float(sample_index) / 4.0
		var predicted_lane := lerpf(current_offset, candidate_offset, progress)
		var predicted_gap := maxf(absf(longitudinal_gap) - closing_toward * transition_duration * progress, 0.0)
		if predicted_gap >= safety_distance:
			continue
		var lateral_clearance := absf(predicted_lane - occupied_offset)
		var lateral_weight := 1.0 - clampf((lateral_clearance - 1.4) / 1.0, 0.0, 1.0)
		var longitudinal_weight := 1.0 - clampf(predicted_gap / safety_distance, 0.0, 1.0)
		maximum_penalty = maxf(maximum_penalty, 34.0 * lateral_weight * longitudinal_weight)
	return maximum_penalty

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
		score += calculate_ai_lane_transition_penalty(candidate, current_offset, nearby_offsets[nearby_index], longitudinal_gap, closing_speed) * caution
	# Treat the player like any other moving rival; ignore traffic that is pulling away.
	score += calculate_ai_lane_conflict_penalty(candidate, player_offset, player_gap, player_closing_speed, 12.0) * caution
	score += calculate_ai_lane_transition_penalty(candidate, current_offset, player_offset, player_gap, player_closing_speed) * caution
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

static func calculate_wheel_suspension_offset(longitudinal_acceleration: float, chassis_roll_value: float, is_front: bool, wheel_side: float) -> float:
	if not is_finite(longitudinal_acceleration) or not is_finite(chassis_roll_value) or not is_finite(wheel_side) or is_zero_approx(wheel_side):
		return 0.0
	# Load transfer compresses the front axle under braking and the rear under acceleration.
	var axle_direction := -1.0 if is_front else 1.0
	var longitudinal_load := clampf(longitudinal_acceleration / 45.0, -1.0, 1.0) * axle_direction * 0.095
	# Positive roll loads the positive-Z (left) side; negative roll loads the opposite side.
	var lateral_load := clampf(chassis_roll_value / 0.075, -1.0, 1.0) * signf(wheel_side) * 0.055
	return clampf(longitudinal_load + lateral_load, -0.11, 0.11)

static func calculate_suspension_spring_step(current_offset: float, current_velocity: float, target_offset: float, delta: float, frequency: float = 7.0, damping_ratio: float = 0.9) -> Vector2:
	if not is_finite(current_offset) or not is_finite(current_velocity) or not is_finite(target_offset):
		return Vector2(clampf(target_offset if is_finite(target_offset) else 0.0, -0.11, 0.11), 0.0)
	if not is_finite(delta) or not is_finite(frequency) or not is_finite(damping_ratio):
		return Vector2(clampf(current_offset, -0.11, 0.11), 0.0)
	if delta <= 0.0:
		return Vector2(clampf(current_offset, -0.11, 0.11), current_velocity)
	var step_delta := minf(delta, 0.1)
	var omega := TAU * clampf(frequency, 1.0, 12.0)
	var damping := clampf(damping_ratio, 0.65, 0.98)
	var damped_frequency := omega * sqrt(maxf(1.0 - damping * damping, 0.0001))
	var displacement := current_offset - target_offset
	var coefficient := (current_velocity + damping * omega * displacement) / damped_frequency
	var phase := damped_frequency * step_delta
	var cosine := cos(phase)
	var sine := sin(phase)
	var decay := exp(-damping * omega * step_delta)
	var response := displacement * cosine + coefficient * sine
	var next_displacement := decay * response
	var next_velocity := decay * (-damping * omega * response - displacement * damped_frequency * sine + coefficient * damped_frequency * cosine)
	var next_offset := target_offset + next_displacement
	if next_offset < -0.11 or next_offset > 0.11:
		return Vector2(clampf(next_offset, -0.11, 0.11), 0.0)
	return Vector2(next_offset, next_velocity)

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

static func calculate_ai_overtake_lane_target(current_lane: float, blocker_lane: float, gap_ahead: float, closing_speed: float, pass_patience: float, side_bias: float, phase: float) -> float:
	# Commit toward a clear adjacent lane before reaching a slower rival.
	if gap_ahead <= 0.0 or gap_ahead > 20.0 or closing_speed < 0.75:
		return current_lane
	var direction := signf(current_lane - blocker_lane)
	if absf(current_lane - blocker_lane) < 2.3:
		direction = signf(side_bias)
		if is_zero_approx(direction):
			direction = 1.0 if sin(phase) >= 0.0 else -1.0
	var target_lane := clampf(blocker_lane + direction * 2.7, -5.4, 5.4)
	if absf(target_lane - blocker_lane) < 2.3:
		target_lane = clampf(blocker_lane - direction * 2.7, -5.4, 5.4)
	var approach_factor := 1.0 - clampf((gap_ahead - 4.0) / 16.0, 0.0, 1.0)
	var closing_factor := clampf((closing_speed - 0.75) / 7.25, 0.0, 1.0)
	var patience_factor := 1.0 / clampf(pass_patience, 0.75, 1.25)
	var commitment := clampf(approach_factor * closing_factor * patience_factor, 0.0, 1.0)
	return lerpf(current_lane, target_lane, commitment)

static func calculate_ai_safe_overtake_lane(candidate_lane: float, current_lane: float, traffic_lanes: Array, traffic_gaps: Array, ignored_traffic_index: int = -1) -> float:
	# Reject a pass lane if another nearby vehicle occupies the same lateral corridor.
	if traffic_lanes.size() != traffic_gaps.size():
		return current_lane
	var bounded_candidate := clampf(candidate_lane, -5.4, 5.4)
	for traffic_index in range(traffic_lanes.size()):
		if traffic_index == ignored_traffic_index or absf(traffic_gaps[traffic_index]) > 8.0:
			continue
		if absf(bounded_candidate - traffic_lanes[traffic_index]) < 2.4:
			return current_lane
	return bounded_candidate

static func calculate_ai_overtake_bonus(gap_ahead: float, lane_gap: float, pass_patience: float = 1.0) -> float:
	if gap_ahead <= 0.0 or gap_ahead > 10.0 or lane_gap < 2.3:
		return 0.0
	# Patient drivers wait for a stronger opportunity; assertive drivers commit sooner.
	var commitment := 1.0 / clampf(pass_patience, 0.75, 1.25)
	return clampf((10.0 - gap_ahead) / 10.0 * 1.8 * commitment, 0.0, 2.2)

static func calculate_ai_traffic_braking_distance(closing_speed: float, braking_limit: float, safety_buffer: float = 2.5, reaction_time: float = 0.65) -> float:
	# Include the distance travelled during the driver's perception/reaction window,
	# then add physical stopping distance and a fixed body-clearance buffer.
	if closing_speed <= 0.0 or braking_limit <= 0.0:
		return 0.0
	var reaction_distance := closing_speed * clampf(reaction_time, 0.0, 1.5)
	var stopping_distance := closing_speed * closing_speed / (2.0 * braking_limit)
	return reaction_distance + stopping_distance + maxf(safety_buffer, 0.0)

static func calculate_ai_traffic_brake(gap_ahead: float, lane_gap: float, closing_speed: float, braking_limit: float = 9.0, safety_buffer: float = 2.5) -> float:
	# Scale the look-ahead to relative stopping distance so fast approaches are detected early.
	# Lateral overlap fades smoothly: rivals just outside the body corridor still trigger
	# a measured lift, without the abrupt full-brake/zero-brake threshold at one lane gap.
	if gap_ahead <= 0.0 or lane_gap >= 3.0 or closing_speed <= 0.0 or braking_limit <= 0.0:
		return 0.0
	var required_distance := calculate_ai_traffic_braking_distance(closing_speed, braking_limit, safety_buffer)
	var detection_distance := clampf(required_distance * 1.25, 12.0, 45.0)
	if gap_ahead > detection_distance:
		return 0.0
	var available_distance := maxf(gap_ahead - maxf(safety_buffer, 0.0), 0.5)
	var required_deceleration := closing_speed * closing_speed / (2.0 * available_distance)
	var lateral_overlap := 1.0 - clampf((lane_gap - 1.4) / 1.6, 0.0, 1.0)
	return clampf(required_deceleration / braking_limit * 14.0 * lateral_overlap, 0.0, 14.0)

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
	_configure_active_track()
	print("ASTRION active circuit: %s" % active_track_id)
	for driver_index in range(opponent_speeds.size()):
		var driver_performance := calculate_ai_driver_performance(driver_index)
		opponent_driver_performance.append(driver_performance)
		opponent_speed_profiles.append(_build_active_ai_speed_profile(
			AI_SPEED_PROFILE_SAMPLES,
			driver_performance["lateral_acceleration"],
			driver_performance["acceleration"],
			driver_performance["braking"],
			driver_performance["top_speed"]
		))
	var saved_track_records := RaceRecordStore.load_track_records(active_track_id)
	best_lap_time = float(saved_track_records.get("best_lap", -1.0))
	var saved_sector_times: Array = saved_track_records.get("best_sectors", [])
	for sector_index in range(mini(best_sector_times.size(), saved_sector_times.size())):
		best_sector_times[sector_index] = float(saved_sector_times[sector_index])
	physics_parameters["max_speed"] = MAX_SPEED
	physics_state = BicycleDynamics.default_state()
	var initial_track_point := _oval_point(-PI * 0.5)
	var initial_track_tangent := _oval_tangent(-PI * 0.5)
	physics_state["position"] = Vector2(initial_track_point.x, initial_track_point.z)
	physics_state["heading"] = atan2(initial_track_tangent.z, initial_track_tangent.x)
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
	camera.position = Vector3(0.0, 3.55, 5.25)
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
	# Brighter blue-hour horizon keeps the red hero car readable while preserving
	# the original night-city identity and warm/cyan circuit lighting.
	sky_material.sky_top_color = Color(0.018, 0.032, 0.075)
	sky_material.sky_horizon_color = Color(0.24, 0.19, 0.22)
	sky_material.ground_bottom_color = Color(0.012, 0.016, 0.026)
	sky_material.ground_horizon_color = Color(0.075, 0.065, 0.085)
	sky_material.sun_angle_max = 18.0
	sky_material.sun_curve = 0.24
	world_environment.sky.sky_material = sky_material
	world_environment.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	world_environment.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	world_environment.ambient_light_color = Color(0.72, 0.76, 0.9)
	world_environment.ambient_light_energy = 0.82
	# Keep emissive signs crisp; avoid the broad bloom that washes out body edges.
	world_environment.glow_enabled = true
	world_environment.glow_intensity = 0.34
	world_environment.glow_strength = 0.58
	world_environment.glow_bloom = 0.045
	world_environment.glow_hdr_threshold = 1.65
	world_environment.adjustment_enabled = true
	world_environment.adjustment_contrast = 1.12
	world_environment.adjustment_saturation = 1.12
	world_environment.fog_enabled = true
	world_environment.fog_light_color = Color(0.19, 0.23, 0.34)
	world_environment.fog_density = 0.00055
	world_environment.fog_sky_affect = 0.18
	world.environment = world_environment
	add_child(world)

	sun = DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-34.0, -28.0, 0.0)
	sun.light_energy = 1.18
	sun.light_color = Color(1.0, 0.78, 0.66)
	# Real directional shadows give the car, kerbs and trackside structures shape.
	sun.shadow_enabled = true
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS
	sun.directional_shadow_max_distance = 155.0
	sun.directional_shadow_blend_splits = true
	sun.shadow_bias = 0.035
	sun.shadow_normal_bias = 1.35
	add_child(sun)

func _build_track() -> void:
	if active_route_sampler != null:
		_build_signature_track()
		return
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

func _build_signature_track() -> void:
	var ground := MeshInstance3D.new()
	var ground_mesh := PlaneMesh.new()
	ground_mesh.size = Vector2(1100.0, 1100.0)
	ground.mesh = ground_mesh
	ground.name = "ASTRIONHarbourlineTerrain"
	ground.position.y = -30.0
	var terrain_shader := load("res://materials/terrain.gdshader") as Shader
	var terrain_material := ShaderMaterial.new()
	terrain_material.shader = terrain_shader
	ground.material_override = terrain_material
	add_child(ground)

	var red_kerb := _material(Color(0.92, 0.075, 0.055), 0.78)
	red_kerb.cull_mode = BaseMaterial3D.CULL_DISABLED
	var white_kerb := _material(Color(0.96, 0.96, 0.91), 0.78)
	white_kerb.cull_mode = BaseMaterial3D.CULL_DISABLED
	var runoff_material := _material(Color(0.19, 0.23, 0.27), 0.94)
	runoff_material.cull_mode = BaseMaterial3D.CULL_DISABLED
	var scenery_anchors: Dictionary = SceneryAnchorGeneratorScript.build(active_track_definition, 38.0, 34.0, -28.0)
	if not scenery_anchors.get("valid", false):
		push_error("Harbourline scenery anchor generation failed: %s" % str(scenery_anchors.get("errors", [])))
		return
	var scenery_assets: Array[String] = ["harbour_tower", "foundry_silo", "district_lamp", "container_stack", "dock_pylon"]
	var scenery_batches: Dictionary = SceneryBatchPlannerScript.build(scenery_anchors, scenery_assets, 128)
	if not scenery_batches.get("valid", false):
		push_error("Harbourline scenery batch planning failed: %s" % str(scenery_batches.get("errors", [])))
		return
	var generated: Dictionary = TrackFactoryRuntimeScript.build(active_track_definition, {
		"subdivisions_per_segment": 2,
		"road_material": _build_asphalt_material(),
		"kerb_red_material": red_kerb,
		"kerb_white_material": white_kerb,
		"runoff_material": runoff_material,
		"runoff_width": 6.0,
		"stripe_length": 3.0,
		"gate_height": 7.0,
		"scenery_batch_result": scenery_batches,
		"scenery_mesh_catalog": _build_harbourline_scenery_catalog(),
		"scenery_local_offsets": {
			"harbour_tower": Vector3(0.0, 36.0, 0.0),
			"foundry_silo": Vector3(0.0, 21.0, 0.0),
			"district_lamp": Vector3(0.0, 12.0, 0.0),
			"container_stack": Vector3(0.0, 2.6, 0.0),
			"dock_pylon": Vector3(0.0, 28.0, 0.0)
		}
	})
	if not generated.get("valid", false):
		push_error("Harbourline runtime circuit generation failed: %s" % str(generated.get("errors", [])))
		return
	var circuit_root: Node3D = generated["root"]
	circuit_root.name = "ASTRIONHarbourlinePlayableCircuit"
	add_child(circuit_root)
	var scenery_multimesh_root := circuit_root.get_node_or_null("ASTRIONSceneryMultiMesh") as Node3D
	if scenery_multimesh_root != null:
		scenery_multimesh_root.visible = false
	_build_harbourline_checkpoint_visuals(circuit_root)

	var barriers := MeshInstance3D.new()
	barriers.name = "HarbourlineSafetyBarriers"
	barriers.mesh = _make_barrier_mesh()
	var barrier_material := _material(Color(0.62, 0.68, 0.74), 0.58)
	barrier_material.cull_mode = BaseMaterial3D.CULL_DISABLED
	barriers.material_override = barrier_material
	add_child(barriers)

	var edge_lines := MeshInstance3D.new()
	edge_lines.name = "HarbourlineTrackEdgeLines"
	edge_lines.mesh = _make_track_edge_lines_mesh()
	edge_lines.material_override = _material(Color(0.98, 0.98, 0.93), 0.58)
	add_child(edge_lines)

	var start_grid := MeshInstance3D.new()
	start_grid.name = "HarbourlineStartGrid"
	start_grid.mesh = _make_start_grid_mesh()
	start_grid.material_override = _material(Color(0.98, 0.98, 0.94), 0.52)
	add_child(start_grid)

	var finish_line := MeshInstance3D.new()
	finish_line.name = "HarbourlineFinishLine"
	finish_line.mesh = _make_finish_line_mesh()
	finish_line.material_override = _material(Color(0.98, 0.98, 0.94), 0.5)
	add_child(finish_line)
	await get_tree().process_frame
	if scenery_multimesh_root != null:
		var scenery_apply_result: Dictionary = SceneryMultiMeshBuilderScript.apply_pending_transforms(scenery_multimesh_root)
		if not scenery_apply_result.get("valid", false):
			push_error("Harbourline scenery transform materialization failed: %s" % str(scenery_apply_result.get("errors", [])))
			circuit_root.queue_free()
			return
		scenery_multimesh_root.visible = true
	print("ASTRION Harbourline playable runtime ready: %.1f m, %d road samples, %d checkpoints" % [
		float(active_route_sampler.get("total_length")),
		int(generated["road_sample_count"]),
		int(generated["checkpoint_count"])
	])
	print("ASTRION Harbourline scenery instances: %d" % int(generated.get("scenery_instance_count", 0)))

func _build_harbourline_scenery_catalog() -> Dictionary:
	var tower_material := _material(Color(0.32, 0.38, 0.5), 0.8)
	var silo_material := _material(Color(0.43, 0.47, 0.5), 0.9)
	var lamp_material := _material(Color(0.95, 0.76, 0.46), 0.65)
	var container_material := _material(Color(0.72, 0.24, 0.12), 0.82)
	var pylon_material := _material(Color(0.88, 0.62, 0.24), 0.7)
	var tower := BoxMesh.new()
	tower.size = Vector3(22.0, 72.0, 22.0)
	tower.material = tower_material
	var silo := CylinderMesh.new()
	silo.top_radius = 6.0
	silo.bottom_radius = 8.0
	silo.height = 42.0
	silo.radial_segments = 12
	silo.material = silo_material
	var lamp := BoxMesh.new()
	lamp.size = Vector3(2.4, 24.0, 2.4)
	lamp.material = lamp_material
	lamp_material.emission_enabled = true
	lamp_material.emission = Color(1.0, 0.62, 0.28)
	lamp_material.emission_energy_multiplier = 1.4
	var container := BoxMesh.new()
	container.size = Vector3(18.0, 5.2, 7.2)
	container.material = container_material
	var pylon := BoxMesh.new()
	pylon.size = Vector3(5.0, 56.0, 5.0)
	pylon.material = pylon_material
	return {
		"harbour_tower": tower,
		"foundry_silo": silo,
		"district_lamp": lamp,
		"container_stack": container,
		"dock_pylon": pylon
	}
func _build_harbourline_checkpoint_visuals(circuit_root: Node3D) -> void:
	var markers := circuit_root.get_node_or_null("GeneratedCheckpointGates")
	if markers == null:
		return
	var visuals := Node3D.new()
	visuals.name = "HarbourlineCheckpointVisuals"
	var gate_material := _material(Color(0.12, 0.78, 0.92), 0.38)
	gate_material.emission_enabled = true
	gate_material.emission = Color(0.04, 0.28, 0.38)
	gate_material.emission_energy_multiplier = 0.75
	var accent_material := _material(Color(1.0, 0.66, 0.24), 0.42)
	accent_material.emission_enabled = true
	accent_material.emission = Color(0.5, 0.22, 0.035)
	accent_material.emission_energy_multiplier = 0.55
	for marker in markers.get_children():
		var width := float(marker.get_meta("width", ROAD_WIDTH + 4.0))
		var height := float(marker.get_meta("height", 7.0))
		var frame := Node3D.new()
		frame.name = "Visible_%s" % marker.name
		frame.transform = marker.transform
		for side in [-1.0, 1.0]:
			var post := MeshInstance3D.new()
			post.name = "GatePost"
			var post_mesh := BoxMesh.new()
			post_mesh.size = Vector3(0.62, height, 0.72)
			post.mesh = post_mesh
			post.position = Vector3(side * width * 0.5, 0.0, 0.0)
			post.material_override = gate_material
			frame.add_child(post)
		var beam := MeshInstance3D.new()
		beam.name = "GateHeader"
		var beam_mesh := BoxMesh.new()
		beam_mesh.size = Vector3(width + 0.72, 0.72, 0.82)
		beam.mesh = beam_mesh
		beam.position = Vector3(0.0, height * 0.5, 0.0)
		beam.material_override = accent_material
		frame.add_child(beam)
		visuals.add_child(frame)
	circuit_root.add_child(visuals)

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
		pbr.normal_scale = 0.46
		pbr.roughness_texture = load(roughness_path) as Texture2D
		pbr.roughness_texture_channel = BaseMaterial3D.TEXTURE_CHANNEL_RED
		pbr.roughness = 0.82
		pbr.metallic = 0.0
		pbr.clearcoat_enabled = true
		pbr.clearcoat = 0.16
		pbr.clearcoat_roughness = 0.42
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
	# Legacy oval banking remains available to the original circuit and pure regressions.
	return sin(angle * 2.0) * TRACK_BANK_AMPLITUDE

func _configure_active_track() -> void:
	var requested_track := OS.get_environment("ASTRION_TRACK_ID").strip_edges()
	if requested_track.is_empty():
		requested_track = RaceSettingsStore.load_track_id()
	active_track_id = requested_track if not requested_track.is_empty() else "night_city_circuit"
	if active_track_id != SignatureCircuitDefinitionScript.ROUTE_ID:
		active_track_id = "night_city_circuit"
		return
	active_track_definition = SignatureCircuitDefinitionScript.build_definition()
	active_track_definition["road_width"] = ROAD_WIDTH
	active_route_sampler = SignatureCircuitRuntimeScript.new()
	var configured: Dictionary = active_route_sampler.call("configure", active_track_definition, 2)
	if not configured.get("valid", false):
		push_error("Harbourline runtime route configuration failed: %s" % str(configured.get("errors", [])))
		active_route_sampler = null
		active_track_id = "night_city_circuit"
		return
	active_route_min_curvature_radius = 1.0e6
	active_route_max_curvature_radius = 0.0
	for sample_index in range(128):
		var radius := float(active_route_sampler.call("curvature_radius_at_progress", float(sample_index) / 128.0))
		active_route_min_curvature_radius = minf(active_route_min_curvature_radius, radius)
		active_route_max_curvature_radius = maxf(active_route_max_curvature_radius, radius)

func _track_progress_for_angle(angle: float) -> float:
	return fposmod(angle + PI * 0.5, TAU) / TAU

func _track_local_radius(angle: float) -> float:
	if active_route_sampler != null:
		return float(active_route_sampler.call("average_radius"))
	var derivative := Vector3(-TRACK_RADIUS_X * sin(angle), 0.0, TRACK_RADIUS_Z * cos(angle))
	return maxf(derivative.length(), 1.0)

func _active_track_bank(angle: float) -> float:
	if active_route_sampler != null:
		return float(active_route_sampler.call("bank_radians_at_progress", _track_progress_for_angle(angle)))
	return calculate_track_bank(angle)

func _active_curvature_radius(progress_angle: float) -> float:
	if active_route_sampler != null:
		return float(active_route_sampler.call("curvature_radius_at_progress", fposmod(progress_angle, TAU) / TAU))
	return _track_local_radius(progress_angle - PI * 0.5)

func _active_ai_corner_speed_limit(progress_angle: float, lateral_acceleration_limit: float) -> float:
	if lateral_acceleration_limit <= 0.0:
		return 0.0
	return sqrt(maxf(_active_curvature_radius(progress_angle), 0.0) * lateral_acceleration_limit)

func _active_ai_apex_offset(progress_angle: float, maximum_shift: float = 1.1) -> float:
	if active_route_sampler == null:
		return calculate_ai_apex_offset(progress_angle, maximum_shift)
	var radius := _active_curvature_radius(progress_angle)
	var tight := maxf(active_route_min_curvature_radius, 1.0)
	var broad := maxf(active_route_max_curvature_radius, tight + 1.0)
	var weight := clampf((1.0 / maxf(radius, 1.0) - 1.0 / broad) / (1.0 / tight - 1.0 / broad), 0.0, 1.0)
	return -clampf(maximum_shift, 0.0, 1.5) * weight

func _build_active_ai_speed_profile(sample_count: int, lateral_acceleration_limit: float, acceleration_limit: float, braking_limit: float, top_speed: float) -> Array[float]:
	if active_route_sampler == null:
		return calculate_ai_cyclic_speed_profile(sample_count, lateral_acceleration_limit, acceleration_limit, braking_limit, top_speed)
	var count := clampi(sample_count, 16, 512)
	var profile: Array[float] = []
	var segment_distance := float(active_route_sampler.call("average_radius")) * TAU / float(count)
	for index in range(count):
		var progress := float(index) / float(count)
		var radius := float(active_route_sampler.call("curvature_radius_at_progress", progress))
		profile.append(minf(maxf(top_speed, 0.0), sqrt(maxf(radius, 0.0) * maxf(lateral_acceleration_limit, 0.0))))
	var max_acceleration := maxf(acceleration_limit, 0.0)
	var max_braking := maxf(braking_limit, 0.0)
	for sweep in range(24):
		var changed := false
		for index in range(count):
			var next_index := (index + 1) % count
			var reachable := sqrt(maxf(profile[index] * profile[index] + 2.0 * max_acceleration * segment_distance, 0.0))
			if profile[next_index] > reachable + 0.0001:
				profile[next_index] = reachable
				changed = true
		for index in range(count - 1, -1, -1):
			var next_index := (index + 1) % count
			var braking_speed := sqrt(maxf(profile[next_index] * profile[next_index] + 2.0 * max_braking * segment_distance, 0.0))
			if profile[index] > braking_speed + 0.0001:
				profile[index] = braking_speed
				changed = true
		if not changed:
			break
	return profile

func _oval_point(angle: float) -> Vector3:
	if active_route_sampler != null:
		return active_route_sampler.call("point_at_progress", _track_progress_for_angle(angle))
	return Vector3(TRACK_RADIUS_X * cos(angle), calculate_track_elevation(angle), TRACK_RADIUS_Z * sin(angle))

func _oval_tangent(angle: float) -> Vector3:
	if active_route_sampler != null:
		return active_route_sampler.call("tangent_at_progress", _track_progress_for_angle(angle))
	return Vector3(-TRACK_RADIUS_X * sin(angle), calculate_track_elevation_slope(angle), TRACK_RADIUS_Z * cos(angle)).normalized()

func _oval_side(angle: float) -> Vector3:
	if active_route_sampler != null:
		return active_route_sampler.call("side_at_progress", _track_progress_for_angle(angle))
	var tangent := _oval_tangent(angle)
	# Positive lateral offset and positive steering both mean the driver's left.
	var flat_side := calculate_driver_left_side(tangent)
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
	arch.position = _oval_point(-PI * 0.5)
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

func _sculpt_spectral_body_surfaces(model: Node3D) -> void:
	# Reshape the actual shell geometry: a tapered low nose, tighter tail,
	# narrower upper shoulders and fuller wheel-arch haunches. Source GLB
	# longitudinal axis is +X; these coordinates are shared with the studio.
	for node_name in ["BODY_Shell_Hero", "CABIN_Roof_Shell"]:
		var body_part := model.find_child(node_name, true, false) as MeshInstance3D
		if body_part == null or body_part.mesh == null:
			continue
		var source_mesh := body_part.mesh
		var sculpted_mesh := ArrayMesh.new()
		for surface_index in range(source_mesh.get_surface_count()):
			var arrays := source_mesh.surface_get_arrays(surface_index)
			var vertices: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
			if vertices.is_empty():
				continue
			var sculpted := PackedVector3Array()
			sculpted.resize(vertices.size())
			for vertex_index in range(vertices.size()):
				var point := vertices[vertex_index]
				var longitudinal := clampf((absf(point.x) - 0.48) / 1.98, 0.0, 1.0)
				var taper := longitudinal * longitudinal * (3.0 - 2.0 * longitudinal)
				var end_taper := 0.19 if point.x > 0.0 else 0.115
				var width_factor := 1.0 - end_taper * taper
				var front_haunch := exp(-pow((point.x - 1.34) / 0.38, 2.0))
				var rear_haunch := exp(-pow((point.x + 1.34) / 0.42, 2.0))
				width_factor += 0.075 * front_haunch + 0.085 * rear_haunch
				var upper_ratio := clampf((point.y - 0.62) / 0.78, 0.0, 1.0)
				width_factor *= 1.0 - 0.075 * upper_ratio * upper_ratio
				point.z *= width_factor
				if node_name == "BODY_Shell_Hero":
					var nose_drop := 0.065 * smoothstep(0.78, 2.42, point.x)
					var tail_drop := 0.025 * smoothstep(0.85, 2.42, -point.x)
					point.y -= (nose_drop + tail_drop) * clampf((point.y - 0.64) / 0.30, 0.0, 1.0)
				else:
					point.y -= 0.035 * clampf((point.y - 1.12) / 0.31, 0.0, 1.0)
				sculpted[vertex_index] = point
			arrays[Mesh.ARRAY_VERTEX] = sculpted
			sculpted_mesh.add_surface_from_arrays(source_mesh.surface_get_primitive_type(surface_index), arrays)
			var source_material := source_mesh.surface_get_material(surface_index)
			if source_material != null:
				sculpted_mesh.surface_set_material(sculpted_mesh.get_surface_count() - 1, source_material)
		if sculpted_mesh.get_surface_count() > 0:
			body_part.mesh = sculpted_mesh

func _subdivide_spectral_body_mesh(source_mesh: ArrayMesh) -> ArrayMesh:
	# One Loop-subdivision pass adds curvature to the low-poly hero shell while
	# keeping the mobile triangle budget modest. Boundary edges stay anchored
	# with the standard crease rule; interior vertices and edges are smoothed.
	var subdivided_mesh := ArrayMesh.new()
	for surface_index in range(source_mesh.get_surface_count()):
		if source_mesh.surface_get_primitive_type(surface_index) != Mesh.PRIMITIVE_TRIANGLES:
			subdivided_mesh.add_surface_from_arrays(
				source_mesh.surface_get_primitive_type(surface_index),
				source_mesh.surface_get_arrays(surface_index)
			)
			continue
		var source_arrays := source_mesh.surface_get_arrays(surface_index)
		var vertices: PackedVector3Array = source_arrays[Mesh.ARRAY_VERTEX]
		var source_indices: PackedInt32Array = source_arrays[Mesh.ARRAY_INDEX]
		if vertices.size() < 4:
			subdivided_mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, source_arrays)
			continue
		var indices := source_indices
		if indices.is_empty():
			indices.resize(vertices.size())
			for index in range(vertices.size()):
				indices[index] = index
		if indices.size() < 3 or indices.size() % 3 != 0:
			subdivided_mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, source_arrays)
			continue

		# The source GLB contains a small number of zero-area shell faces.
		# Exclude them before building edge adjacency so subdivision cannot
		# multiply invalid triangles into the runtime body mesh.
		var valid_indices := PackedInt32Array()
		for face_index in range(0, indices.size(), 3):
			var a := indices[face_index]
			var b := indices[face_index + 1]
			var c := indices[face_index + 2]
			if a < 0 or b < 0 or c < 0 or a >= vertices.size() or b >= vertices.size() or c >= vertices.size():
				continue
			var face_area_squared := (vertices[b] - vertices[a]).cross(vertices[c] - vertices[a]).length_squared()
			if face_area_squared <= 0.00000001:
				continue
			valid_indices.append(a)
			valid_indices.append(b)
			valid_indices.append(c)
		indices = valid_indices
		if indices.is_empty():
			continue

		var neighbors: Array = []
		var boundary_neighbors: Array = []
		for vertex_index in range(vertices.size()):
			neighbors.append({})
			boundary_neighbors.append([])
		var edge_opposites: Dictionary = {}
		var edge_keys: Array[Vector2i] = []
		for face_index in range(0, indices.size(), 3):
			var a := indices[face_index]
			var b := indices[face_index + 1]
			var d := indices[face_index + 2]
			for pair in [[a, b, d], [b, d, a], [d, a, b]]:
				var first: int = pair[0]
				var second: int = pair[1]
				var opposite: int = pair[2]
				neighbors[first][second] = true
				neighbors[second][first] = true
				var edge := Vector2i(mini(first, second), maxi(first, second))
				if not edge_opposites.has(edge):
					edge_opposites[edge] = []
					edge_keys.append(edge)
				edge_opposites[edge].append(opposite)
		for edge in edge_keys:
			var opposites: Array = edge_opposites[edge]
			if opposites.size() == 1:
				boundary_neighbors[edge.x].append(edge.y)
				boundary_neighbors[edge.y].append(edge.x)

		var refined_vertices := PackedVector3Array()
		refined_vertices.resize(vertices.size() + edge_keys.size())
		for vertex_index in range(vertices.size()):
			var point := vertices[vertex_index]
			var boundary: Array = boundary_neighbors[vertex_index]
			if boundary.size() == 2:
				refined_vertices[vertex_index] = point * 0.75 + (
					vertices[boundary[0]] + vertices[boundary[1]]
				) * 0.125
			else:
				var adjacent: Dictionary = neighbors[vertex_index]
				var valence := adjacent.size()
				if valence < 3:
					refined_vertices[vertex_index] = point
					continue
				var beta := 3.0 / 16.0 if valence == 3 else 3.0 / (8.0 * float(valence))
				var neighbor_sum := Vector3.ZERO
				for neighbor_index in adjacent:
					neighbor_sum += vertices[int(neighbor_index)]
				refined_vertices[vertex_index] = point * (1.0 - float(valence) * beta) + neighbor_sum * beta

		var edge_vertex_indices: Dictionary = {}
		for edge_index in range(edge_keys.size()):
			var edge: Vector2i = edge_keys[edge_index]
			var a := vertices[edge.x]
			var b := vertices[edge.y]
			var opposites: Array = edge_opposites[edge]
			var edge_point := (a + b) * 0.5
			if opposites.size() == 2:
				edge_point = (a + b) * 0.375 + (
					vertices[int(opposites[0])] + vertices[int(opposites[1])]
				) * 0.125
			var new_index := vertices.size() + edge_index
			refined_vertices[new_index] = edge_point
			edge_vertex_indices[edge] = new_index

		var refined_indices := PackedInt32Array()
		refined_indices.resize(indices.size() * 4)
		var write_index := 0
		for face_index in range(0, indices.size(), 3):
			var a := indices[face_index]
			var b := indices[face_index + 1]
			var d := indices[face_index + 2]
			var ab: int = edge_vertex_indices[Vector2i(mini(a, b), maxi(a, b))]
			var bd: int = edge_vertex_indices[Vector2i(mini(b, d), maxi(b, d))]
			var da: int = edge_vertex_indices[Vector2i(mini(d, a), maxi(d, a))]
			for triangle in [[a, ab, da], [b, bd, ab], [d, da, bd], [ab, bd, da]]:
				for vertex_index in triangle:
					refined_indices[write_index] = vertex_index
					write_index += 1

		var refined_arrays: Array = []
		refined_arrays.resize(Mesh.ARRAY_MAX)
		refined_arrays[Mesh.ARRAY_VERTEX] = refined_vertices
		refined_arrays[Mesh.ARRAY_INDEX] = refined_indices
		var source_uvs = source_arrays[Mesh.ARRAY_TEX_UV]
		if source_uvs is PackedVector2Array and source_uvs.size() == vertices.size():
			var refined_uvs := PackedVector2Array()
			refined_uvs.resize(refined_vertices.size())
			for vertex_index in range(source_uvs.size()):
				refined_uvs[vertex_index] = source_uvs[vertex_index]
			for edge_index in range(edge_keys.size()):
				var edge: Vector2i = edge_keys[edge_index]
				refined_uvs[vertices.size() + edge_index] = (
					source_uvs[edge.x] + source_uvs[edge.y]
				) * 0.5
			refined_arrays[Mesh.ARRAY_TEX_UV] = refined_uvs
		subdivided_mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, refined_arrays)
		var source_material := source_mesh.surface_get_material(surface_index)
		if source_material != null:
			subdivided_mesh.surface_set_material(surface_index, source_material)
	return subdivided_mesh

func _refine_spectral_body_geometry(model: Node3D) -> void:
	for node_name in ["BODY_Shell_Hero", "CABIN_Roof_Shell"]:
		var body_part := model.find_child(node_name, true, false) as MeshInstance3D
		if body_part != null and body_part.mesh is ArrayMesh:
			body_part.mesh = _subdivide_spectral_body_mesh(body_part.mesh as ArrayMesh)

func _smooth_spectral_body_surfaces(model: Node3D) -> void:
	# The hero shell and canopy carry the silhouette. Rebuild their vertex normals
	# by welding coincident positions so broad paint panels shade continuously,
	# while leaving the deliberately sharp aero, glass and carbon details untouched.
	for node_name in ["BODY_Shell_Hero", "CABIN_Roof_Shell"]:
		var body_part := model.find_child(node_name, true, false) as MeshInstance3D
		if body_part == null or body_part.mesh == null:
			continue
		var source_mesh := body_part.mesh
		var smooth_mesh := ArrayMesh.new()
		for surface_index in range(source_mesh.get_surface_count()):
			var arrays := source_mesh.surface_get_arrays(surface_index)
			var vertices: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
			var indices: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
			if vertices.is_empty() or indices.size() < 3:
				continue
			var accumulated: Dictionary = {}
			for triangle_index in range(0, indices.size(), 3):
				var ia := indices[triangle_index]
				var ib := indices[triangle_index + 1]
				var ic := indices[triangle_index + 2]
				var face_normal := (vertices[ib] - vertices[ia]).cross(vertices[ic] - vertices[ia]).normalized()
				for vertex_index in [ia, ib, ic]:
					var vertex := vertices[vertex_index]
					var key := Vector3i(roundi(vertex.x * 10000.0), roundi(vertex.y * 10000.0), roundi(vertex.z * 10000.0))
					accumulated[key] = accumulated.get(key, Vector3.ZERO) + face_normal
			var normals := PackedVector3Array()
			normals.resize(vertices.size())
			for vertex_index in range(vertices.size()):
				var vertex := vertices[vertex_index]
				var key := Vector3i(roundi(vertex.x * 10000.0), roundi(vertex.y * 10000.0), roundi(vertex.z * 10000.0))
				normals[vertex_index] = (accumulated.get(key, Vector3.UP) as Vector3).normalized()
			arrays[Mesh.ARRAY_NORMAL] = normals
			smooth_mesh.add_surface_from_arrays(source_mesh.surface_get_primitive_type(surface_index), arrays)
			var source_material := source_mesh.surface_get_material(surface_index)
			if source_material != null:
				smooth_mesh.surface_set_material(smooth_mesh.get_surface_count() - 1, source_material)
		if smooth_mesh.get_surface_count() > 0:
			body_part.mesh = smooth_mesh

func _tune_spectral_paint_materials(model: Node3D) -> void:
	# The source car uses near-black blue PBR factors. Refinish both paint families
	# in ASTRION INFERNO RED while preserving glass, carbon, rubber, brake
	# and emissive materials unchanged.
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
					# Keep enough pigment in the diffuse response for red bodywork to
					# read under the night circuit's mixed lighting; the clearcoat
					# supplies the sharp automotive highlight instead of over-metallic paint.
					tuned.albedo_color = Color(0.9, 0.025, 0.052, source_standard.albedo_color.a)
					tuned.metallic = 0.48
					tuned.roughness = 0.25
					tuned.clearcoat_enabled = true
					tuned.clearcoat = 0.92
					tuned.clearcoat_roughness = 0.14
				"Midnight Blue — Shadow Panels":
					tuned.albedo_color = Color(0.15, 0.01, 0.022, source_standard.albedo_color.a)
					tuned.metallic = 0.42
					tuned.roughness = 0.3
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

func _tune_spectral_wheel_materials(model: Node3D) -> void:
	# The source GLB's wheel spokes inherit a dark generic metal. Separate the
	# tire, forged alloy, rotor and hub finishes so wheel detail remains legible
	# at chase-camera distance without adding geometry or draw-call-heavy effects.
	var tire_material := StandardMaterial3D.new()
	tire_material.albedo_color = Color(0.018, 0.021, 0.026)
	tire_material.metallic = 0.0
	tire_material.roughness = 0.94
	var sidewall_material := StandardMaterial3D.new()
	sidewall_material.albedo_color = Color(0.035, 0.039, 0.045)
	sidewall_material.metallic = 0.0
	sidewall_material.roughness = 0.88
	var forged_alloy := StandardMaterial3D.new()
	forged_alloy.albedo_color = Color(0.48, 0.54, 0.62)
	forged_alloy.metallic = 0.9
	forged_alloy.roughness = 0.24
	forged_alloy.clearcoat_enabled = true
	forged_alloy.clearcoat = 0.32
	forged_alloy.clearcoat_roughness = 0.18
	var rotor_material := StandardMaterial3D.new()
	rotor_material.albedo_color = Color(0.19, 0.22, 0.26)
	rotor_material.metallic = 0.92
	rotor_material.roughness = 0.36
	for node in model.find_children("*", "MeshInstance3D", true, false):
		var wheel_part := node as MeshInstance3D
		if wheel_part.mesh == null:
			continue
		var part_name := wheel_part.name
		if part_name.ends_with("Tire"):
			wheel_part.material_override = tire_material
		elif part_name.ends_with("Sidewall_Bead") or part_name.contains("Tire_Block_"):
			wheel_part.material_override = sidewall_material
		elif part_name.ends_with("Brake_Disc"):
			wheel_part.material_override = rotor_material
		elif (part_name.ends_with("Brake_Hat") or part_name.ends_with("Rim_Base") or
			part_name.contains("Spoke_") or part_name.ends_with("Hub") or part_name.ends_with("Hub_Cap")):
			wheel_part.material_override = forged_alloy

func _configure_spectral_vehicle_wheels(model: Node3D) -> void:
	_group_spectral_wheel(model, "FrontLeftWheelPivot", "Front_Left_", true)
	_group_spectral_wheel(model, "FrontRightWheelPivot", "Front_Right_", true)
	_group_spectral_wheel(model, "RearLeftWheelPivot", "Rear_Left_", false)
	_group_spectral_wheel(model, "RearRightWheelPivot", "Rear_Right_", false)

func _configure_spectral_brake_rotors(model: Node3D) -> void:
	player_brake_rotor_materials.clear()
	for prefix in ["Front_Left_", "Front_Right_", "Rear_Left_", "Rear_Right_"]:
		var rotor := model.find_child(prefix + "Brake_Disc", true, false) as MeshInstance3D
		if rotor == null:
			continue
		var source := rotor.get_active_material(0) as StandardMaterial3D
		var tuned: StandardMaterial3D
		if source != null:
			tuned = source.duplicate() as StandardMaterial3D
		else:
			tuned = _material(Color(0.16, 0.17, 0.19), 0.38)
		tuned.emission_enabled = true
		tuned.emission = Color(1.0, 0.12, 0.018)
		tuned.emission_energy_multiplier = 0.0
		rotor.material_override = tuned
		player_brake_rotor_materials.append(tuned)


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
	player_wheel_rest_positions.append(pivot.position)
	player_wheel_suspension_velocities.append(0.0)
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

func _build_damage_smoke() -> void:
	# One restrained rear-engine plume communicates accumulated mechanical damage.
	var smoke_material := StandardMaterial3D.new()
	smoke_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	smoke_material.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	smoke_material.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	smoke_material.albedo_color = Color(0.24, 0.27, 0.3, 0.34)
	var smoke_quad := QuadMesh.new()
	smoke_quad.size = Vector2(0.62, 0.62)
	smoke_quad.material = smoke_material
	damage_smoke_emitter = GPUParticles3D.new()
	damage_smoke_emitter.name = "ASTRIONDamagedEngineSmoke"
	damage_smoke_emitter.position = Vector3(0.0, 0.42, 2.05)
	damage_smoke_emitter.amount = 18
	damage_smoke_emitter.lifetime = 1.05
	damage_smoke_emitter.explosiveness = 0.0
	damage_smoke_emitter.randomness = 0.72
	damage_smoke_emitter.emitting = false
	var process_material := ParticleProcessMaterial.new()
	process_material.direction = Vector3(0.0, 0.82, 0.22)
	process_material.spread = 18.0
	process_material.gravity = Vector3(0.0, 0.18, 0.0)
	process_material.initial_velocity_min = 0.35
	process_material.initial_velocity_max = 0.9
	process_material.scale_min = 0.24
	process_material.scale_max = 0.58
	process_material.color = Color(0.24, 0.27, 0.3, 0.34)
	damage_smoke_emitter.process_material = process_material
	damage_smoke_emitter.draw_pass_1 = smoke_quad
	car.add_child(damage_smoke_emitter)

func _build_impact_sparks() -> void:
	# A single low-count burst emitter gives collisions a sharp, localized metal-on-metal cue.
	var spark_material := StandardMaterial3D.new()
	spark_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	spark_material.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	spark_material.albedo_color = Color(1.0, 0.48, 0.12, 0.95)
	var spark_mesh := QuadMesh.new()
	spark_mesh.size = Vector2(0.075, 0.075)
	spark_mesh.material = spark_material
	impact_spark_emitter = GPUParticles3D.new()
	impact_spark_emitter.name = "ASTRIONCollisionImpactSparks"
	impact_spark_emitter.amount = 14
	impact_spark_emitter.lifetime = 0.32
	impact_spark_emitter.one_shot = true
	impact_spark_emitter.explosiveness = 0.92
	impact_spark_emitter.randomness = 0.8
	impact_spark_emitter.emitting = false
	var process_material := ParticleProcessMaterial.new()
	process_material.direction = Vector3(0.0, 0.28, -0.35)
	process_material.spread = 58.0
	process_material.gravity = Vector3(0.0, -5.2, 0.0)
	process_material.initial_velocity_min = 2.2
	process_material.initial_velocity_max = 6.8
	process_material.scale_min = 0.45
	process_material.scale_max = 1.0
	process_material.color = Color(1.0, 0.48, 0.12, 0.95)
	impact_spark_emitter.process_material = process_material
	impact_spark_emitter.draw_pass_1 = spark_mesh
	car.add_child(impact_spark_emitter)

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
	_build_damage_smoke()
	_build_impact_sparks()
	# Production hero vehicle: original, unbranded CC0 sports-car asset with
	# separate paint, glass, aero, cockpit, brake and wheel materials.
	var spectral_model := _load_spectral_vehicle()
	if spectral_model != null:
		spectral_model.name = "ASTRION_SPECTRAL_GT_RS"
		_tune_spectral_paint_materials(spectral_model)
		_tune_spectral_wheel_materials(spectral_model)
		_sculpt_spectral_body_surfaces(spectral_model)
		_refine_spectral_body_geometry(spectral_model)
		_smooth_spectral_body_surfaces(spectral_model)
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
		_configure_spectral_brake_rotors(spectral_model)
		player_steering_wheel_control = spectral_model.find_child("STEERING_INPUT_CTRL", true, false) as Node3D
		if player_steering_wheel_control == null:
			push_error("ASTRION Spectral GT RS is missing its animated cockpit steering controller.")
		else:
			player_steering_wheel_rest_rotation = player_steering_wheel_control.rotation
		_build_vehicle_headlights()
		_build_spectral_active_aero()
		_build_inferno_red_signature_package()
		_build_inferno_r_evolution_details()
		_build_inferno_r_exhaust_signature()
		# A dedicated clear-coated metallic hood blade keeps the hero livery consistent
		# across GLTF importer/material variants while adding a readable specular accent.
		var hood_livery := _add_ellipsoid_part(car, "ASTRIONMetallicHoodLivery", Vector3(0.72, 0.045, 1.05), Vector3(0.0, 0.49, -1.12), Color(0.82, 0.018, 0.038), 0.2, 0.78)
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
	var body_finish := _material(Color(0.82, 0.018, 0.038), 0.22)
	body_finish.metallic = 0.72
	body_finish.clearcoat_enabled = true
	body_finish.clearcoat = 0.72
	body_finish.clearcoat_roughness = 0.16
	body_shell.material_override = body_finish
	car.add_child(body_shell)
	for x in [-0.94, 0.94]:
		for z in [-1.38, 1.38]:
			_add_ellipsoid_part(car, "WheelArch", Vector3(0.34, 0.34, 0.76), Vector3(x, 0.08, z), Color(0.82, 0.018, 0.038), 0.24, 0.58)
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
	_add_ellipsoid_part(car, "SculptedFrontHood", Vector3(1.94, 0.18, 1.42), Vector3(0.0, 0.43, -1.45), Color(0.82, 0.018, 0.038), 0.22, 0.58)
	_add_ellipsoid_part(car, "SculptedRearDeck", Vector3(1.88, 0.16, 0.94), Vector3(0.0, 0.42, 1.63), Color(0.82, 0.018, 0.038), 0.22, 0.58)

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
			_add_ellipsoid_part(car, "FenderShoulder", Vector3(0.34, 0.22, 1.08), Vector3(side_sign * 0.91, 0.43, wheel_z), Color(0.82, 0.018, 0.038), 0.22, 0.58)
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


func _inferno_body_material() -> StandardMaterial3D:
	var material := _material(Color(0.82, 0.018, 0.038), 0.24)
	material.metallic = 0.38
	material.clearcoat_enabled = true
	material.clearcoat = 0.78
	material.clearcoat_roughness = 0.16
	return material

func _make_inferno_fender_arch_mesh(wheel_center: Vector3, side: float) -> ArrayMesh:
	# A continuous, curved fender lip follows the tire's upper half instead of
	# the square bolt-on look. The four surfaces form one lightweight mesh.
	var surface := SurfaceTool.new()
	surface.begin(Mesh.PRIMITIVE_TRIANGLES)
	var segments := 24
	var inner_x := wheel_center.x - side * 0.10
	var outer_x := wheel_center.x + side * 0.12
	var inner_radius := 0.42
	var outer_radius := 0.54
	var center_y := wheel_center.y
	var center_z := wheel_center.z
	for segment_index in range(segments):
		var a0 := PI * float(segment_index) / float(segments)
		var a1 := PI * float(segment_index + 1) / float(segments)
		var p00 := Vector3(inner_x, center_y + inner_radius * sin(a0), center_z + inner_radius * cos(a0))
		var p01 := Vector3(inner_x, center_y + inner_radius * sin(a1), center_z + inner_radius * cos(a1))
		var p10 := Vector3(outer_x, center_y + inner_radius * sin(a0), center_z + inner_radius * cos(a0))
		var p11 := Vector3(outer_x, center_y + inner_radius * sin(a1), center_z + inner_radius * cos(a1))
		var q00 := Vector3(inner_x, center_y + outer_radius * sin(a0), center_z + outer_radius * cos(a0))
		var q01 := Vector3(inner_x, center_y + outer_radius * sin(a1), center_z + outer_radius * cos(a1))
		var q10 := Vector3(outer_x, center_y + outer_radius * sin(a0), center_z + outer_radius * cos(a0))
		var q11 := Vector3(outer_x, center_y + outer_radius * sin(a1), center_z + outer_radius * cos(a1))
		# Outer curved face, inner curved face, and both side returns.
		for quad in [[q00, q10, q11, q01], [p00, p01, p11, p10], [p00, q00, q01, p01], [p10, p11, q11, q10]]:
			var v0: Vector3 = quad[0]
			var v1: Vector3 = quad[1]
			var v2: Vector3 = quad[2]
			var v3: Vector3 = quad[3]
			surface.add_vertex(v0)
			surface.add_vertex(v1)
			surface.add_vertex(v2)
			surface.add_vertex(v0)
			surface.add_vertex(v2)
			surface.add_vertex(v3)
			surface.add_vertex(v2)
			surface.add_vertex(v1)
			surface.add_vertex(v0)
			surface.add_vertex(v3)
			surface.add_vertex(v2)
			surface.add_vertex(v0)
	surface.generate_normals()
	return surface.commit()

func _build_inferno_r_exhaust_signature() -> void:
	# Twin titanium exhausts sit above the diffuser, with dark ceramic throats
	# and thin red-hot inner rings. Lightweight primitives keep this mobile-safe.
	var titanium := _material(Color(0.34, 0.39, 0.46), 0.2)
	titanium.metallic = 0.94
	titanium.clearcoat_enabled = true
	titanium.clearcoat = 0.7
	var ceramic := _material(Color(0.008, 0.01, 0.014), 0.32)
	ceramic.metallic = 0.35
	var hot_edge := _material(Color(0.72, 0.018, 0.035), 0.22)
	hot_edge.metallic = 0.68
	for side in [-1.0, 1.0]:
		var outlet := MeshInstance3D.new()
		outlet.name = "ASTRIONInfernoRTitaniumExhaust"
		var outlet_mesh := CylinderMesh.new()
		outlet_mesh.top_radius = 0.145
		outlet_mesh.bottom_radius = 0.17
		outlet_mesh.height = 0.28
		outlet_mesh.radial_segments = 16
		outlet.mesh = outlet_mesh
		outlet.rotation.x = PI * 0.5
		outlet.position = Vector3(side * 0.55, 0.055, 2.08)
		outlet.material_override = titanium
		car.add_child(outlet)
		var throat := MeshInstance3D.new()
		throat.name = "ASTRIONInfernoRExhaustCeramicThroat"
		var throat_mesh := CylinderMesh.new()
		throat_mesh.top_radius = 0.112
		throat_mesh.bottom_radius = 0.112
		throat_mesh.height = 0.286
		throat_mesh.radial_segments = 16
		throat.mesh = throat_mesh
		throat.rotation.x = PI * 0.5
		throat.position = Vector3(side * 0.55, 0.055, 2.105)
		throat.material_override = ceramic
		car.add_child(throat)
		var inner_ring := MeshInstance3D.new()
		inner_ring.name = "ASTRIONInfernoRExhaustRedInnerRing"
		var ring_mesh := CylinderMesh.new()
		ring_mesh.top_radius = 0.116
		ring_mesh.bottom_radius = 0.116
		ring_mesh.height = 0.018
		ring_mesh.radial_segments = 16
		inner_ring.mesh = ring_mesh
		inner_ring.rotation.x = PI * 0.5
		inner_ring.position = Vector3(side * 0.55, 0.055, 2.225)
		inner_ring.material_override = hot_edge
		car.add_child(inner_ring)
		# Twin blue-emissive jets engage with the existing nitro control.
		var afterburner_material := _material(Color(0.12, 0.58, 1.0), 0.2)
		afterburner_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		afterburner_material.emission_enabled = true
		afterburner_material.emission = Color(0.08, 0.42, 1.0)
		afterburner_material.emission_energy_multiplier = 3.2
		var afterburner := MeshInstance3D.new()
		afterburner.name = "ASTRIONInfernoR_NitroAfterburner_Left" if side < 0.0 else "ASTRIONInfernoR_NitroAfterburner_Right"
		var afterburner_mesh := CylinderMesh.new()
		afterburner_mesh.top_radius = 0.012
		afterburner_mesh.bottom_radius = 0.105
		afterburner_mesh.height = 0.46
		afterburner_mesh.radial_segments = 12
		afterburner.mesh = afterburner_mesh
		afterburner.rotation.x = PI * 0.5
		afterburner.position = Vector3(side * 0.55, 0.055, 2.48)
		afterburner.material_override = afterburner_material
		afterburner.visible = false
		car.add_child(afterburner)
		nitro_flames.append(afterburner)

func _build_spectral_active_aero() -> void:
	# INFERNO R active aero: a two-element carbon wing with a red illuminated
	# trailing edge. The same pivot deploys under braking and settles at speed.
	var aero_parent: Node3D = player_chassis_visual if player_chassis_visual != null else car
	var support_material := _material(Color(0.012, 0.016, 0.024), 0.3)
	support_material.metallic = 0.82
	support_material.clearcoat_enabled = true
	support_material.clearcoat = 0.62
	var wing_material := _material(Color(0.018, 0.022, 0.03), 0.24)
	wing_material.metallic = 0.72
	wing_material.clearcoat_enabled = true
	wing_material.clearcoat = 0.92
	wing_material.clearcoat_roughness = 0.12
	var red_material := _material(Color(0.82, 0.012, 0.032), 0.2)
	red_material.metallic = 0.58
	red_material.clearcoat_enabled = true
	red_material.clearcoat = 0.8
	var glow_material := _material(Color(1.0, 0.018, 0.032), 0.18)
	glow_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	glow_material.emission_enabled = true
	glow_material.emission = Color(1.0, 0.008, 0.025)
	glow_material.emission_energy_multiplier = 0.8
	hero_active_aero_brake_material = glow_material
	for x in [-0.62, 0.62]:
		var support := MeshInstance3D.new()
		support.name = "ASTRIONActiveAeroCarbonSwanNeck"
		var support_mesh := BoxMesh.new()
		support_mesh.size = Vector3(0.075, 0.34, 0.11)
		support.mesh = support_mesh
		support.position = Vector3(x, 0.72, 1.76)
		support.material_override = support_material
		aero_parent.add_child(support)
	hero_active_aero_pivot = Node3D.new()
	hero_active_aero_pivot.name = "ASTRIONActiveAeroFlap"
	hero_active_aero_pivot.position = Vector3(0.0, 0.91, 1.76)
	aero_parent.add_child(hero_active_aero_pivot)
	var main_blade := MeshInstance3D.new()
	main_blade.name = "ASTRIONInfernoRMainWingElement"
	var main_mesh := BoxMesh.new()
	main_mesh.size = Vector3(1.9, 0.075, 0.31)
	main_blade.mesh = main_mesh
	main_blade.position = Vector3(0.0, 0.015, 0.0)
	main_blade.material_override = wing_material
	hero_active_aero_pivot.add_child(main_blade)
	var secondary_flap := MeshInstance3D.new()
	secondary_flap.name = "ASTRIONInfernoRActiveGurneyFlap"
	var secondary_mesh := BoxMesh.new()
	secondary_mesh.size = Vector3(1.62, 0.045, 0.16)
	secondary_flap.mesh = secondary_mesh
	secondary_flap.position = Vector3(0.0, 0.075, 0.185)
	secondary_flap.rotation_degrees.x = -9.0
	secondary_flap.material_override = support_material
	hero_active_aero_pivot.add_child(secondary_flap)
	var trailing_edge := MeshInstance3D.new()
	trailing_edge.name = "ASTRIONInfernoRRedWingTrailingEdge"
	var edge_mesh := BoxMesh.new()
	edge_mesh.size = Vector3(1.74, 0.018, 0.032)
	trailing_edge.mesh = edge_mesh
	trailing_edge.position = Vector3(0.0, 0.058, 0.132)
	trailing_edge.material_override = red_material
	hero_active_aero_pivot.add_child(trailing_edge)
	var brake_light := MeshInstance3D.new()
	brake_light.name = "ASTRIONInfernoRActiveWingBrakeLight"
	var brake_mesh := BoxMesh.new()
	brake_mesh.size = Vector3(1.34, 0.012, 0.018)
	brake_light.mesh = brake_mesh
	brake_light.position = Vector3(0.0, 0.044, 0.154)
	brake_light.material_override = glow_material
	hero_active_aero_pivot.add_child(brake_light)
	for x in [-0.91, 0.91]:
		var endplate := MeshInstance3D.new()
		endplate.name = "ASTRIONInfernoRCarbonWingEndplate"
		var endplate_mesh := BoxMesh.new()
		endplate_mesh.size = Vector3(0.045, 0.22, 0.34)
		endplate.mesh = endplate_mesh
		endplate.position = Vector3(x, 0.075, 0.0)
		endplate.material_override = support_material
		hero_active_aero_pivot.add_child(endplate)
		var endplate_accent := MeshInstance3D.new()
		endplate_accent.name = "ASTRIONInfernoREndplateRedSlash"
		var accent_mesh := BoxMesh.new()
		accent_mesh.size = Vector3(0.012, 0.11, 0.018)
		endplate_accent.mesh = accent_mesh
		endplate_accent.position = Vector3(x * 1.027, 0.08, -0.075)
		endplate_accent.rotation_degrees.x = -18.0
		endplate_accent.material_override = red_material
		hero_active_aero_pivot.add_child(endplate_accent)
	var center_mark := MeshInstance3D.new()
	center_mark.name = "ASTRIONInfernoRWingCenterMark"
	var mark_mesh := BoxMesh.new()
	mark_mesh.size = Vector3(0.24, 0.012, 0.06)
	center_mark.mesh = mark_mesh
	center_mark.position = Vector3(0.0, 0.055, -0.015)
	center_mark.material_override = red_material
	hero_active_aero_pivot.add_child(center_mark)
	for signature_part in [
		"ASTRIONInfernoRMainWingElement",
		"ASTRIONInfernoRActiveGurneyFlap",
		"ASTRIONInfernoRRedWingTrailingEdge",
		"ASTRIONInfernoRActiveWingBrakeLight"
	]:
		if hero_active_aero_pivot.find_child(signature_part, true, false) == null:
			push_error("ASTRION INFERNO R active aero component missing: " + signature_part)


func _build_inferno_red_signature_package() -> void:
	# ASTRION's original flagship aero identity: deep carbon, Inferno-red
	# body accents and thin ice-white/red light blades. Shared materials keep
	# the added geometry inexpensive on mobile.
	var carbon := Color(0.012, 0.018, 0.027)
	var dark_red := Color(0.16, 0.008, 0.018)
	var splitter := _add_box_part(car, Vector3(2.08, 0.075, 0.48), Vector3(0.0, -0.105, -1.98), carbon, 0.38, 0.62)
	splitter.name = "ASTRIONInfernoFrontCarbonSplitter"
	var splitter_edge := _add_box_part(car, Vector3(1.86, 0.018, 0.035), Vector3(0.0, -0.062, -2.205), Color(0.88, 0.018, 0.035), 0.22, 0.68)
	splitter_edge.name = "ASTRIONInfernoSplitterRedEdge"
	for side in [-1.0, 1.0]:
		var canard := _add_box_part(car, Vector3(0.42, 0.045, 0.19), Vector3(side * 0.91, -0.015, -1.78), carbon, 0.34, 0.7, Vector3(0.0, side * -13.0, side * 3.0))
		canard.name = "ASTRIONInfernoFrontCanard"
		var skirt := _add_box_part(car, Vector3(0.13, 0.16, 2.62), Vector3(side * 0.94, -0.075, 0.02), carbon, 0.42, 0.58)
		skirt.name = "ASTRIONInfernoCarbonSideSkirt"
		var skirt_pinstripe := _add_box_part(car, Vector3(0.025, 0.022, 2.18), Vector3(side * 1.005, -0.035, 0.04), Color(0.76, 0.012, 0.03), 0.24, 0.56)
		skirt_pinstripe.name = "ASTRIONInfernoSideSkirtRedPinstripe"
		var intake := _add_box_part(car, Vector3(0.045, 0.19, 0.54), Vector3(side * 0.895, 0.31, -0.54), dark_red, 0.3, 0.48)
		intake.name = "ASTRIONInfernoSideIntake"
		var hood_vent := _add_box_part(car, Vector3(0.12, 0.018, 0.43), Vector3(side * 0.34, 0.548, -1.12), carbon, 0.48, 0.42, Vector3(-8.0, 0.0, side * -5.0))
		hood_vent.name = "ASTRIONInfernoHoodHeatExtractor"
		if side > 0.0:
			for vent_index in range(3):
				var vent := _add_box_part(car, Vector3(0.018, 0.018, 0.22), Vector3(side * 1.035, 0.57, 1.02 + float(vent_index) * 0.13), carbon, 0.38, 0.72, Vector3(-12.0, 0.0, 0.0))
				vent.name = "ASTRIONInfernoRearHaunchVent_%d" % vent_index
	for wheel_name in ["FrontLeftWheelPivot", "FrontRightWheelPivot", "RearLeftWheelPivot", "RearRightWheelPivot"]:
		var wheel_pivot := car.find_child(wheel_name, true, false) as Node3D
		if wheel_pivot == null:
			continue
		var wheel_center := car.to_local(wheel_pivot.global_position)
		var wheel_side := signf(wheel_center.x)
		var flare := MeshInstance3D.new()
		flare.name = "ASTRIONInfernoSculptedWheelArch_" + wheel_name
		flare.mesh = _make_inferno_fender_arch_mesh(wheel_center, wheel_side)
		flare.material_override = _inferno_body_material()
		car.add_child(flare)
	var wheel_arches: Array[Node] = car.find_children("ASTRIONInfernoSculptedWheelArch_*", "MeshInstance3D", true, false)
	if wheel_arches.size() != 4:
		push_error("ASTRION INFERNO R must have four wheel-aligned sculpted fender arches.")
	var diffuser := _add_box_part(car, Vector3(1.78, 0.12, 0.46), Vector3(0.0, -0.125, 1.94), carbon, 0.48, 0.62)
	diffuser.name = "ASTRIONInfernoRearDiffuser"
	for fin_index in range(5):
		var fin_x := -0.62 + float(fin_index) * 0.31
		var fin := _add_box_part(car, Vector3(0.035, 0.16, 0.48), Vector3(fin_x, -0.19, 1.94), carbon, 0.4, 0.58)
		fin.name = "ASTRIONInfernoDiffuserFin"
	var light_material := _material(Color(0.82, 0.92, 1.0), 0.18)
	light_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	light_material.emission_enabled = true
	light_material.emission = Color(0.48, 0.78, 1.0)
	light_material.emission_energy_multiplier = 2.2
	for side in [-1.0, 1.0]:
		var headlight_blade := _add_box_part(car, Vector3(0.42, 0.028, 0.026), Vector3(side * 0.57, 0.365, -1.99), Color.WHITE, 0.2)
		headlight_blade.name = "ASTRIONInfernoIceBladeHeadlight"
		headlight_blade.material_override = light_material
	var tail_material := _material(Color(1.0, 0.025, 0.045), 0.18)
	tail_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	tail_material.emission_enabled = true
	tail_material.emission = Color(1.0, 0.012, 0.025)
	tail_material.emission_energy_multiplier = 2.6
	var tail_blade := _add_box_part(car, Vector3(1.48, 0.032, 0.026), Vector3(0.0, 0.43, 2.025), Color.WHITE, 0.2)
	tail_blade.name = "ASTRIONInfernoFullWidthTailLight"
	tail_blade.material_override = tail_material
	var badge := Label3D.new()
	badge.name = "ASTRIONInfernoRearIdentity"
	badge.text = "ASTRION  /  INFERNO R"
	badge.font_size = 22
	badge.pixel_size = 0.0045
	badge.modulate = Color(1.0, 0.72, 0.72)
	badge.outline_size = 5
	badge.outline_modulate = Color(0.025, 0.008, 0.012)
	badge.position = Vector3(0.0, 0.52, 2.035)
	badge.rotation.y = PI
	car.add_child(badge)
	# Fail visibly if any defining INFERNO R feature is lost during a later refactor.
	var signature_parts: Array[String] = [
		"ASTRIONInfernoFrontCarbonSplitter",
		"ASTRIONInfernoSplitterRedEdge",
		"ASTRIONInfernoRearDiffuser",
		"ASTRIONInfernoFullWidthTailLight",
		"ASTRIONInfernoRearIdentity"
	]
	for part_name in signature_parts:
		if car.find_child(part_name, true, false) == null:
			push_error("ASTRION INFERNO R signature component missing: " + part_name)

func _build_inferno_r_evolution_details() -> void:
	# INFERNO R EVO: original endurance-hypercar surfacing inspired by the
	# visual language of top arcade racers, without copying any game's car.
	# Geometry is deliberately shallow and shares cached materials for mobile.
	var carbon := Color(0.009, 0.013, 0.021)
	var forged_carbon := Color(0.025, 0.031, 0.043)
	var inferno_red := Color(0.92, 0.012, 0.035)
	var dark_red := Color(0.22, 0.006, 0.018)
	# Longitudinal dorsal blade visually ties the canopy to the active rear wing.
	var dorsal := _add_box_part(car, Vector3(0.075, 0.028, 2.48), Vector3(0.0, 0.82, 0.12), carbon, 0.28, 0.72, Vector3(-2.0, 0.0, 0.0))
	dorsal.name = "ASTRIONInfernoEvoDorsalCarbonSpine"
	var dorsal_edge := _add_box_part(car, Vector3(0.018, 0.012, 1.92), Vector3(0.0, 0.842, 0.02), inferno_red, 0.22, 0.55)
	dorsal_edge.name = "ASTRIONInfernoEvoDorsalRedInlay"
	# Deep front-corner air curtains and layered dive planes create a purposeful nose.
	for side in [-1.0, 1.0]:
		var air_curtain := _add_box_part(car, Vector3(0.055, 0.29, 0.46), Vector3(side * 0.91, 0.12, -1.72), carbon, 0.34, 0.68, Vector3(-12.0, side * -8.0, 0.0))
		air_curtain.name = "ASTRIONInfernoEvoFrontAirCurtain"
		var dive_plane := _add_box_part(car, Vector3(0.48, 0.035, 0.24), Vector3(side * 0.83, -0.08, -1.91), forged_carbon, 0.32, 0.76, Vector3(0.0, side * -16.0, side * 5.0))
		dive_plane.name = "ASTRIONInfernoEvoLayeredDivePlane"
		var dive_edge := _add_box_part(car, Vector3(0.31, 0.012, 0.025), Vector3(side * 0.84, -0.057, -2.015), inferno_red, 0.2, 0.62, Vector3(0.0, side * -16.0, side * 5.0))
		dive_edge.name = "ASTRIONInfernoEvoDivePlaneRedEdge"
		# Floating side blade and rear-quarter extractor louvers.
		var side_blade := _add_box_part(car, Vector3(0.035, 0.075, 1.48), Vector3(side * 1.025, 0.25, 0.02), forged_carbon, 0.3, 0.7, Vector3(0.0, 0.0, side * -2.0))
		side_blade.name = "ASTRIONInfernoEvoFloatingSideBlade"
		for louver_index in range(3):
			var louver := _add_box_part(car, Vector3(0.035, 0.025, 0.34), Vector3(side * 0.985, 0.49, 1.12 + float(louver_index) * 0.11), carbon, 0.34, 0.7, Vector3(-10.0, 0.0, side * -5.0))
			louver.name = "ASTRIONInfernoEvoRearCoolingLouver_%d_%d" % [int(side), louver_index]
	# Rear underbody gets a visible stepped diffuser throat and red centre keel.
	var diffuser_keel := _add_box_part(car, Vector3(0.12, 0.045, 0.62), Vector3(0.0, -0.205, 1.96), inferno_red, 0.24, 0.58)
	diffuser_keel.name = "ASTRIONInfernoEvoDiffuserCentreKeel"
	for side in [-1.0, 1.0]:
		var diffuser_fence := _add_box_part(car, Vector3(0.045, 0.22, 0.58), Vector3(side * 0.82, -0.205, 1.93), carbon, 0.32, 0.72, Vector3(-7.0, 0.0, side * 2.0))
		diffuser_fence.name = "ASTRIONInfernoEvoDiffuserOuterFence"
	# The narrow unbroken light blade is the car's signature at night.
	var side_light_material := _material(Color(1.0, 0.018, 0.04), 0.18)
	side_light_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	side_light_material.emission_enabled = true
	side_light_material.emission = Color(1.0, 0.006, 0.022)
	side_light_material.emission_energy_multiplier = 1.35
	for side in [-1.0, 1.0]:
		var light_blade := _add_box_part(car, Vector3(0.018, 0.024, 1.04), Vector3(side * 1.044, 0.31, 0.04), Color.WHITE, 0.18)
		light_blade.name = "ASTRIONInfernoEvoSideLightBlade"
		light_blade.material_override = side_light_material
	# Raised centre-lock caps give the forged wheels a recognisable race-spec finish.
	var lock_material := _material(Color(0.82, 0.86, 0.92), 0.22)
	lock_material.metallic = 0.94
	for wheel_name in ["FrontLeftWheelPivot", "FrontRightWheelPivot", "RearLeftWheelPivot", "RearRightWheelPivot"]:
		var wheel_pivot := car.find_child(wheel_name, true, false) as Node3D
		if wheel_pivot == null:
			continue
		var lock := MeshInstance3D.new()
		lock.name = "ASTRIONInfernoEvoForgedCentreLock"
		var lock_mesh := CylinderMesh.new()
		lock_mesh.top_radius = 0.075
		lock_mesh.bottom_radius = 0.075
		lock_mesh.height = 0.055
		lock_mesh.radial_segments = 12
		lock.mesh = lock_mesh
		lock.rotation_degrees.z = 90.0
		lock.position = Vector3(0.0, 0.0, 0.0)
		lock.material_override = lock_material
		wheel_pivot.add_child(lock)
	# Keep a compact, high-contrast identity mark visible in close-up views.
	var identity := Label3D.new()
	identity.name = "ASTRIONInfernoEvoNoseIdentity"
	identity.text = "A  /  INFERNO R"
	identity.font_size = 20
	identity.pixel_size = 0.0035
	identity.modulate = Color(1.0, 0.82, 0.84)
	identity.outline_size = 4
	identity.outline_modulate = Color(0.025, 0.006, 0.01)
	identity.position = Vector3(0.0, 0.575, -1.48)
	identity.rotation.x = deg_to_rad(-90.0)
	car.add_child(identity)
	for required_part in [
		"ASTRIONInfernoEvoDorsalCarbonSpine",
		"ASTRIONInfernoEvoLayeredDivePlane",
		"ASTRIONInfernoEvoFloatingSideBlade",
		"ASTRIONInfernoEvoDiffuserCentreKeel",
		"ASTRIONInfernoEvoNoseIdentity"
	]:
		if car.find_child(required_part, true, false) == null:
			push_error("ASTRION INFERNO R EVO detail missing: " + required_part)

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
		var initial_gap := wrapf(start_angles[index] - track_angle, -PI, PI) * _track_local_radius(-PI * 0.5)
		previous_opponent_pass_gaps.append(initial_gap)
		opponent_near_miss_lap_rewards.append(-1)
		opponent_lane_offsets.append(opponent_offsets[index])
		opponent_actual_speeds.append(opponent_speeds[index])
		opponent_tire_wear.append(0.0)
		opponent_tire_temperature.append(70.0)
		# Patient driver uses hard, balanced driver medium, assertive driver soft.
		opponent_tire_compounds.append(2 if index == 0 else 1 if index == 1 else 0)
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
	base_lane += _active_ai_apex_offset(traffic_angle, calculate_ai_driver_apex_shift(index))
	var local_radius := _track_local_radius(traffic_angle - PI * 0.5)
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
	var overtake_lane := base_lane
	for traffic_index in range(nearby_offsets.size()):
		if nearby_gaps[traffic_index] <= 0.0 or nearby_gaps[traffic_index] > 20.0 or nearby_closing_speeds[traffic_index] < 0.75:
			continue
		var candidate_lane := calculate_ai_overtake_lane_target(
			current_lane, nearby_offsets[traffic_index], nearby_gaps[traffic_index],
			nearby_closing_speeds[traffic_index],
			driver_personality["pass_patience"], driver_personality["side_bias"], float(index) * 2.1
		)
		candidate_lane = calculate_ai_safe_overtake_lane(candidate_lane, current_lane, nearby_offsets, nearby_gaps, traffic_index)
		if absf(candidate_lane - current_lane) > 0.05 and absf(candidate_lane - base_lane) > absf(overtake_lane - base_lane):
			overtake_lane = candidate_lane
	if player_gap > 0.0 and player_gap <= 20.0 and player_closing_speed >= 0.75:
		var player_overtake_lane := calculate_ai_overtake_lane_target(
			current_lane, lateral_offset, player_gap, player_closing_speed,
			driver_personality["pass_patience"], driver_personality["side_bias"], float(index) * 2.1
		)
		player_overtake_lane = calculate_ai_safe_overtake_lane(player_overtake_lane, current_lane, nearby_offsets, nearby_gaps)
		if absf(player_overtake_lane - current_lane) > 0.05 and absf(player_overtake_lane - base_lane) > absf(overtake_lane - base_lane):
			overtake_lane = player_overtake_lane
	base_lane = overtake_lane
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
	var target_roll := calculate_ai_chassis_roll(lane_velocity) + _active_track_bank(angle)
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
		var local_radius := _track_local_radius(angle)
		var draft_bonus := 0.0
		var overtake_bonus := 0.0
		var traffic_brake := 0.0
		var traffic_surface_point := _oval_point(angle) + _oval_side(angle) * lane_snapshot[index]
		var traffic_surface_grip := calculate_wet_surface_grip(traffic_surface_point.x, traffic_surface_point.z)
		var traffic_braking_limit := calculate_ai_wet_braking_limit(9.0, traffic_surface_grip)
		for other_index in range(opponent_cars.size()):
			if other_index == index:
				continue
			var gap_ahead := wrapf(angle_snapshot[other_index] - angle_snapshot[index], -PI, PI) * local_radius
			var lane_gap := absf(lane_snapshot[other_index] - lane_snapshot[index])
			draft_bonus = maxf(draft_bonus, calculate_ai_draft_bonus(gap_ahead, lane_gap))
			overtake_bonus = maxf(overtake_bonus, calculate_ai_overtake_bonus(gap_ahead, lane_gap, driver_personality["pass_patience"]))
			var closing_speed := speed_snapshot[index] - speed_snapshot[other_index]
			var proximity := calculate_opponent_proximity_awareness(Vector2(gap_ahead, lane_gap).length(), closing_speed)
			var base_traffic_brake := calculate_ai_traffic_brake(gap_ahead, lane_gap, closing_speed, traffic_braking_limit, 2.5 * driver_personality["defensive_awareness"])
			traffic_brake = maxf(traffic_brake, base_traffic_brake * (1.0 + proximity * 0.25))
		# Treat the player as a real rival: draft behind them, then use an open
		# adjacent lane and a short acceleration burst to attempt a clean pass.
		var player_gap_ahead := wrapf(track_angle - angle_snapshot[index], -PI, PI) * local_radius
		var player_lane_gap := absf(lateral_offset - lane_snapshot[index])
		draft_bonus = maxf(draft_bonus, calculate_ai_draft_bonus(player_gap_ahead, player_lane_gap))
		overtake_bonus = maxf(overtake_bonus, calculate_ai_overtake_bonus(player_gap_ahead, player_lane_gap, driver_personality["pass_patience"]))
		var player_closing_speed := speed_snapshot[index] - speed
		var player_proximity := calculate_opponent_proximity_awareness(Vector2(player_gap_ahead, player_lane_gap).length(), player_closing_speed)
		var player_traffic_brake := calculate_ai_traffic_brake(player_gap_ahead, player_lane_gap, player_closing_speed, traffic_braking_limit, 2.5 * driver_personality["defensive_awareness"])
		traffic_brake = maxf(traffic_brake, player_traffic_brake * (1.0 + player_proximity * 0.25))
		var driver_aggression := calculate_ai_driver_aggression(ai_tactical_aggression, index)
		var driver_performance: Dictionary = opponent_driver_performance[index]
		var skill_factor := calculate_ai_skill_factor(race_elapsed, index)
		# Slow for the circuit's tighter elliptical bends; apply the driver's live pace rhythm to grip.
		var corner_speed_limit := _active_ai_corner_speed_limit(angle_snapshot[index], float(driver_performance["lateral_acceleration"]))
		if index < opponent_speed_profiles.size():
			corner_speed_limit = sample_ai_speed_profile(opponent_speed_profiles[index], angle_snapshot[index])
		corner_speed_limit *= sqrt(skill_factor)
		var opponent_wet_grip := traffic_surface_grip
		var ai_corner_load := clampf((speed_snapshot[index] * speed_snapshot[index] / _active_curvature_radius(angle_snapshot[index])) / 24.0, 0.0, 1.0)
		var ai_brake_demand := clampf(traffic_brake, 0.0, 1.0)
		opponent_tire_wear[index] = clampf(opponent_tire_wear[index] + calculate_ai_tire_wear_rate(speed_snapshot[index], ai_corner_load, ai_brake_demand) * calculate_tire_compound_wear_multiplier(opponent_tire_compounds[index]) * delta, 0.0, 100.0)
		opponent_tire_temperature[index] = calculate_ai_tire_temperature_step(opponent_tire_temperature[index], ai_corner_load, ai_brake_demand, speed_snapshot[index], delta)
		var opponent_tire_grip := calculate_tire_compound_grip(calculate_tire_condition_grip(opponent_tire_wear[index], opponent_tire_temperature[index]), opponent_tire_compounds[index]) * calculate_tire_compound_temperature_factor(opponent_tire_temperature[index], opponent_tire_compounds[index])
		var opponent_combined_grip := opponent_wet_grip * opponent_tire_grip
		corner_speed_limit = calculate_wet_corner_speed_limit(corner_speed_limit, opponent_combined_grip)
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
			opponent_combined_grip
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
		var local_radius := _track_local_radius(opponent_angles[index] - PI * 0.5)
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

func _get_race_gap_text() -> String:
	if not race_started or race_finished or speed < 2.0:
		return "GAP --"
	var local_radius := _track_local_radius(track_angle - PI * 0.5)
	return format_nearest_race_gap(track_angle, opponent_angles, speed, local_radius, opponent_actual_speeds)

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
	track_selector = OptionButton.new()
	track_selector.name = "CircuitSelector"
	track_selector.custom_minimum_size = Vector2(188.0, 34.0)
	track_selector.add_item("TRACK: NIGHT CITY", 0)
	track_selector.add_item("TRACK: HARBOURLINE", 1)
	track_selector.select(1 if active_track_id == SignatureCircuitDefinitionScript.ROUTE_ID else 0)
	track_selector.item_selected.connect(_on_track_selected)
	_style_hud_button(track_selector, Color(0.08, 0.72, 1.0))
	info_column.add_child(track_selector)
	var car_studio_button := Button.new()
	car_studio_button.name = "InspectSpectralGTRS"
	car_studio_button.text = "INSPECT INFERNO R  •  360°"
	car_studio_button.custom_minimum_size = Vector2(224.0, 36.0)
	car_studio_button.pressed.connect(_open_spectral_car_studio)
	_style_hud_button(car_studio_button, Color(0.24, 0.72, 1.0))
	info_column.add_child(car_studio_button)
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
	race_gap_label = Label.new()
	race_gap_label.name = "RaceGapTelemetry"
	race_gap_label.text = "GAP --"
	race_gap_label.add_theme_font_size_override("font_size", 14)
	race_gap_label.add_theme_color_override("font_color", Color(0.42, 0.84, 1.0))
	info_column.add_child(race_gap_label)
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
	tire_condition_label = Label.new()
	tire_condition_label.name = "TireConditionTelemetry"
	tire_condition_label.text = "TYRES 100%  |  70°C"
	tire_condition_label.add_theme_font_size_override("font_size", 14)
	tire_condition_label.add_theme_color_override("font_color", Color(0.66, 0.81, 0.92))
	info_column.add_child(tire_condition_label)
	tire_compound_selector = OptionButton.new()
	tire_compound_selector.name = "PlayerTireCompoundSelector"
	tire_compound_selector.custom_minimum_size = Vector2(150.0, 32.0)
	tire_compound_selector.add_item("SOFT • peak grip", 0)
	tire_compound_selector.add_item("MEDIUM • balanced", 1)
	tire_compound_selector.add_item("HARD • endurance", 2)
	tire_compound_selector.select(player_tire_compound)
	tire_compound_selector.item_selected.connect(_on_player_tire_compound_selected)
	_style_hud_button(tire_compound_selector, Color(0.08, 0.72, 1.0))
	info_column.add_child(tire_compound_selector)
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
	top_bar.position = Vector2(-504.0, 24.0)
	top_bar.size = Vector2(480.0, 48.0)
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

	var stats_button := Button.new()
	stats_button.text = "Stats"
	stats_button.custom_minimum_size = Vector2(70.0, 44.0)
	stats_button.pressed.connect(_toggle_performance_overlay)
	_style_hud_button(stats_button, Color(0.08, 0.72, 1.0))
	top_bar.add_child(stats_button)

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

	performance_overlay = PanelContainer.new()
	performance_overlay.name = "RuntimePerformanceOverlay"
	performance_overlay.anchor_left = 0.5
	performance_overlay.anchor_right = 0.5
	performance_overlay.offset_left = -200.0
	performance_overlay.offset_right = 200.0
	performance_overlay.offset_top = 82.0
	performance_overlay.offset_bottom = 246.0
	performance_overlay.visible = false
	performance_overlay.mouse_filter = Control.MOUSE_FILTER_IGNORE
	performance_overlay.add_theme_stylebox_override("panel", _make_hud_panel_style(Color(0.08, 0.92, 0.72)))
	hud.add_child(performance_overlay)
	performance_overlay_label = Label.new()
	performance_overlay_label.name = "RuntimePerformanceReadout"
	performance_overlay_label.add_theme_font_size_override("font_size", 13)
	performance_overlay_label.add_theme_color_override("font_color", Color(0.82, 0.94, 1.0))
	performance_overlay_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	performance_overlay.add_child(performance_overlay_label)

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
	if active_route_sampler != null:
		race_minimap.call("set_route_definition", active_track_definition)

	var steering_group := HBoxContainer.new()
	apply_touch_steering_layout_direction(steering_group)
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

func _open_spectral_car_studio() -> void:
	const STUDIO_SCENE_PATH := "res://scenes/spectral_gt_rs_studio.tscn"
	if not ResourceLoader.exists(STUDIO_SCENE_PATH):
		push_error("ASTRION hero car studio scene is missing.")
		return
	get_tree().change_scene_to_file(STUDIO_SCENE_PATH)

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

func _on_player_tire_compound_selected(index: int) -> void:
	if race_started:
		return
	player_tire_compound = clampi(index, 0, 2)
	if tire_compound_selector != null:
		tire_compound_selector.select(player_tire_compound)

func _on_quality_selected(index: int) -> void:
	_apply_quality(_resolve_auto_quality() if index == 0 else index)

func _on_track_selected(selected_index: int) -> void:
	if (race_started and not paused) or race_finished:
		return
	var next_track_id := SignatureCircuitDefinitionScript.ROUTE_ID if selected_index == 1 else RaceSettingsStore.DEFAULT_TRACK_ID
	if next_track_id == active_track_id:
		return
	if not RaceSettingsStore.save_track_id(next_track_id):
		push_error("ASTRION could not persist the selected circuit; keeping the current track.")
		track_selector.select(1 if active_track_id == SignatureCircuitDefinitionScript.ROUTE_ID else 0)
		return
	get_tree().reload_current_scene()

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

static func should_enable_directional_shadows(is_android: bool, is_desktop_forward: bool, selected_profile: int) -> bool:
	# Directional shadows are reserved for desktop Forward+; Android and compatibility rendering stay shadowless.
	return not is_android and is_desktop_forward and selected_profile >= 2

func _resolve_auto_quality() -> int:
	return resolve_auto_quality_for_platform(OS.get_name() == "Android")

func _apply_quality(profile: int) -> void:
	# Tiered visual effects: keep Android and Compatibility rendering conservative,
	# while desktop Forward+ receives the cinematic treatment.
	var is_android := OS.get_name() == "Android"
	var is_desktop_forward := not is_android and RenderingServer.get_current_rendering_method() == "forward_plus"
	var selected_profile := clampi(profile, 1, 3)

	# Balanced/Ultra desktop Forward+ receives real directional shadows; Android and Compatibility stay shadowless.
	sun.shadow_enabled = should_enable_directional_shadows(is_android, is_desktop_forward, selected_profile)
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
	if track_selector != null:
		track_selector.disabled = race_started and not paused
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
	if track_selector != null:
		track_selector.disabled = true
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
	var local_radius := _track_local_radius(angle)
	for index in range(opponent_angles.size()):
		var distance_ahead := wrapf(opponent_angles[index] - track_angle, -PI, PI) * local_radius
		var lateral_gap := absf(lateral_offset - opponent_lane_offsets[index])
		best_multiplier = maxf(best_multiplier, calculate_slipstream_multiplier(distance_ahead, lateral_gap, speed))
	return best_multiplier


func _step_player_physics(throttle: float, brake_input: float, steer_input: float, drift: bool, nitro: bool, delta: float) -> void:
	physics_accumulator += minf(delta, 0.1)
	while physics_accumulator + 0.0000001 >= PHYSICS_STEP:
		var angle := track_angle - PI * 0.5
		var local_radius := _track_local_radius(angle)
		# The validated bicycle model supplies mass, engine force, braking and aerodynamic drag.
		# Lateral control stays in track coordinates so the player always races the oval.
		physics_state["position"] = Vector2.ZERO
		physics_state["heading"] = 0.0
		physics_state["lateral_speed"] = 0.0
		physics_state["yaw_rate"] = 0.0
		var surface_point := _oval_point(angle) + _oval_side(angle) * lateral_offset
		var wet_grip := calculate_wet_surface_grip(surface_point.x, surface_point.z)
		current_wet_grip = wet_grip
		tire_wear = clampf(tire_wear + calculate_compound_tire_wear_rate(calculate_tire_wear_rate(speed, lateral_velocity, brake_input, drift), player_tire_compound) * PHYSICS_STEP, 0.0, 100.0)
		tire_temperature = calculate_tire_temperature_step(tire_temperature, speed, lateral_velocity, brake_input, drift, PHYSICS_STEP)
		var tire_grip := calculate_tire_compound_grip(calculate_tire_condition_grip(tire_wear, tire_temperature), player_tire_compound) * calculate_tire_compound_temperature_factor(tire_temperature, player_tire_compound)
		var combined_surface_grip := wet_grip * tire_grip
		draft_multiplier = _calculate_player_slipstream_multiplier() if throttle > 0.0 and brake_input <= 0.0 else 1.0
		physics_state = BicycleDynamics.step(physics_state, {
			"throttle": throttle * calculate_traction_control_factor(throttle, speed, lateral_velocity, drift),
			"surface_grip": combined_surface_grip,
			"drag_multiplier": 1.0 / draft_multiplier / calculate_damage_drag_multiplier(damage),
			"brake": brake_input * calculate_abs_brake_factor(brake_input, speed, lateral_velocity),
			"steer": 0.0,
			"drift": false
		}, physics_parameters, PHYSICS_STEP)
		speed = float(physics_state["longitudinal_speed"])
		track_angle += speed * PHYSICS_STEP / local_radius

		# Arcade lateral inertia: drift mode lowers lateral grip and lets the rear slide longer.
		player_drift_blend = move_toward(player_drift_blend, 1.0 if drift else 0.0, (3.2 if drift else 2.2) * PHYSICS_STEP)
		var lateral_grip := calculate_player_lateral_grip_blend(speed, player_drift_blend, brake_input) * combined_surface_grip
		var steering_authority := calculate_speed_sensitive_steering_factor(speed, drift) * calculate_damage_steering_factor(damage)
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
	for opponent_index in range(opponent_cars.size()):
		var opponent := opponent_cars[opponent_index]
		var opponent_position := Vector2(opponent.position.x, opponent.position.z)
		if player_position.distance_to(opponent_position) >= 3.1:
			continue
		var impact_direction := (opponent_position - player_position).normalized()
		var impact_side := signf(impact_direction.dot(side_2d))
		var rival_speed := opponent_actual_speeds[opponent_index] if opponent_index < opponent_actual_speeds.size() else speed
		var player_tangent := _oval_tangent(track_angle - PI * 0.5)
		var rival_angle := opponent_angles[opponent_index] if opponent_index < opponent_angles.size() else track_angle
		var rival_tangent := _oval_tangent(rival_angle - PI * 0.5)
		var player_velocity := Vector2(player_tangent.x, player_tangent.z) * speed + side_2d * lateral_velocity
		var rival_velocity := Vector2(rival_tangent.x, rival_tangent.z) * rival_speed
		var relative_speed := calculate_collision_normal_speed(rival_velocity - player_velocity, impact_direction)
		var impact_intensity := calculate_impact_spark_intensity(relative_speed)
		if impact_intensity > 0.0 and impact_spark_emitter != null:
			impact_spark_emitter.position = Vector3(impact_side * 0.88, 0.48, -0.42)
			impact_spark_emitter.amount_ratio = lerpf(0.28, 1.0, impact_intensity)
			impact_spark_emitter.restart()
		lateral_velocity -= impact_side * calculate_collision_lateral_impulse(relative_speed)
		lateral_offset = clampf(lateral_offset - impact_side * 0.35, -ROAD_WIDTH * 0.5 + 2.0, ROAD_WIDTH * 0.5 - 2.0)
		speed = move_toward(speed, 0.0, calculate_collision_speed_loss(relative_speed))
		physics_state["longitudinal_speed"] = speed
		damage = minf(damage + calculate_collision_damage(relative_speed), 100.0)
		collision_cooldown = 0.65
		return

func _update_car_pose(delta: float, brake_input: float = 0.0) -> void:
	var angle := track_angle - PI * 0.5
	var tangent := _oval_tangent(angle)
	var longitudinal_acceleration := 0.0
	if delta > 0.000001:
		longitudinal_acceleration = (speed - previous_speed) / delta
		previous_speed = speed
	var grade_pitch := atan2(tangent.y, Vector2(tangent.x, tangent.z).length())
	var target_pitch := calculate_chassis_pitch(longitudinal_acceleration) + grade_pitch
	var target_roll := calculate_chassis_roll(steering, lateral_velocity) + _active_track_bank(angle)
	var response := clampf(delta * 5.5, 0.0, 1.0)
	chassis_pitch = lerpf(chassis_pitch, target_pitch, response)
	chassis_roll = lerpf(chassis_roll, target_roll, response)
	for wheel_index in range(mini(player_wheel_spin_pivots.size(), mini(player_wheel_rest_positions.size(), player_wheel_suspension_velocities.size()))):
		var wheel_pivot := player_wheel_spin_pivots[wheel_index]
		var rest_position := player_wheel_rest_positions[wheel_index]
		var wheel_side := signf(rest_position.z)
		var suspension_target := calculate_wheel_suspension_offset(longitudinal_acceleration, chassis_roll, wheel_pivot.name.begins_with("Front"), wheel_side)
		var spring_state := calculate_suspension_spring_step(wheel_pivot.position.y - rest_position.y, player_wheel_suspension_velocities[wheel_index], suspension_target, delta)
		wheel_pivot.position.y = rest_position.y + spring_state.x
		player_wheel_suspension_velocities[wheel_index] = spring_state.y
	if player_chassis_visual != null:
		player_chassis_visual.rotation.x = chassis_pitch
		player_chassis_visual.rotation.z = chassis_roll
	if hero_active_aero_pivot != null:
		var aero_deployment := calculate_active_aero_deployment(speed, brake_input)
		var aero_angle := lerpf(deg_to_rad(2.0), deg_to_rad(29.0), aero_deployment)
		hero_active_aero_pivot.rotation.x = lerpf(hero_active_aero_pivot.rotation.x, aero_angle, clampf(delta * 8.0, 0.0, 1.0))
	var center := _oval_point(angle)
	var side := _oval_side(angle)
	car.position = center + side * lateral_offset + Vector3.UP * 0.65
	# Godot's local -X is driver-left; keep the chassis aligned with the same side vector as lateral motion.
	car.rotation.y = calculate_player_heading_yaw(tangent) + steering * 0.12 + lateral_velocity * 0.01

func _update_player_brake_lights(brake_input: float, delta: float) -> void:
	if player_brake_light_material != null:
		# Brake lamps respond continuously to pedal pressure instead of snapping on/off.
		player_brake_light_material.emission_energy_multiplier = calculate_brake_light_energy(brake_input)
	if hero_active_aero_brake_material != null:
		# The active wing's red light strip doubles as a high-mounted brake signal.
		hero_active_aero_brake_material.emission_energy_multiplier = calculate_brake_light_energy(brake_input)
	brake_rotor_heat = calculate_brake_rotor_heat_step(brake_rotor_heat, brake_input, speed, delta)
	for rotor_material in player_brake_rotor_materials:
		rotor_material.emission_energy_multiplier = lerpf(0.0, 1.7, brake_rotor_heat)

func _toggle_performance_overlay() -> void:
	if performance_overlay == null:
		return
	performance_overlay.visible = not performance_overlay.visible
	performance_frame_samples.clear()
	performance_sample_elapsed = 0.0
	if performance_overlay.visible:
		_update_performance_telemetry(0.0)

func _update_performance_telemetry(delta: float) -> void:
	if performance_overlay == null or not performance_overlay.visible:
		return
	if delta > 0.0:
		performance_frame_samples.append(delta * 1000.0)
		if performance_frame_samples.size() > 180:
			performance_frame_samples.pop_front()
	performance_sample_elapsed += delta
	if performance_sample_elapsed < 0.5 or performance_frame_samples.is_empty():
		return
	performance_sample_elapsed = fmod(performance_sample_elapsed, 0.5)
	var fps := int(Performance.get_monitor(Performance.TIME_FPS))
	var process_ms := Performance.get_monitor(Performance.TIME_PROCESS) * 1000.0
	var physics_ms := Performance.get_monitor(Performance.TIME_PHYSICS_PROCESS) * 1000.0
	var draw_calls := int(Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME))
	var memory_bytes := Performance.get_monitor(Performance.MEMORY_STATIC)
	var memory_text := "%.0f MB" % (memory_bytes / 1048576.0) if memory_bytes > 0.0 else "n/a (release)"
	var renderer := "%s / %s" % [RenderingServer.get_current_rendering_method(), RenderingServer.get_current_rendering_driver_name()]
	var gpu_name := RenderingServer.get_video_adapter_name()
	if gpu_name.is_empty():
		gpu_name = "unavailable"
	performance_overlay_label.text = "LIVE PERFORMANCE  |  %s\nFPS %d   FRAME p50 %.1f / p95 %.1f ms\nCPU %.1f ms   PHYS %.1f ms   DRAW %d\nDEVICE %s\nGPU %s\nRAM %s   |   F3 hides" % [
		renderer, fps,
		calculate_frame_time_percentile(performance_frame_samples, 0.50),
		calculate_frame_time_percentile(performance_frame_samples, 0.95),
		process_ms, physics_ms, draw_calls, OS.get_name(), gpu_name, memory_text
	]

func _unhandled_key_input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and not event.echo and event.keycode == KEY_F3:
		_toggle_performance_overlay()
		get_viewport().set_input_as_handled()

func _process(delta: float) -> void:
	_update_performance_telemetry(delta)
	if paused or race_finished:
		return
	if not race_started:
		countdown_remaining = maxf(countdown_remaining - delta, 0.0)
		if countdown_remaining > 0.0:
			countdown_label.text = str(ceili(countdown_remaining))
		else:
			race_started = true
			if tire_compound_selector != null:
				tire_compound_selector.disabled = true
			if track_selector != null:
				track_selector.disabled = true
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
	physics_parameters["max_speed"] = MAX_SPEED * calculate_damage_top_speed_factor(damage) * (1.2 if nitro_active else 1.0)
	physics_parameters["max_engine_force"] = 8500.0 * (1.75 if nitro_active else 1.0) * calculate_damage_engine_factor(damage)

	var previous_track_angle := track_angle
	race_elapsed += delta
	steering = move_toward(steering, steer_input, STEERING_RATE * 2.0 * delta)
	for wheel_pivot in player_front_wheel_pivots:
		wheel_pivot.rotation.y = steering * 0.42
	if player_steering_wheel_control != null:
		player_steering_wheel_control.rotation = player_steering_wheel_rest_rotation
		player_steering_wheel_control.rotation.z += calculate_steering_wheel_angle(steering)
	_step_player_physics(throttle, brake_input, steering, drift_active, nitro_active, delta)
	if racing_audio != null:
		racing_audio.set_vehicle_state(speed, nitro_active, drift_active, brake_input, throttle, lateral_velocity, current_wet_grip)
	var damage_smoke_intensity := calculate_damage_smoke_intensity(damage)
	damage_smoke_emitter.amount_ratio = damage_smoke_intensity
	damage_smoke_emitter.emitting = damage_smoke_intensity > 0.0
	var drift_smoke_intensity := calculate_drift_smoke_intensity(drift_active, speed, lateral_velocity)
	for smoke in tire_smoke_emitters:
		smoke.amount_ratio = drift_smoke_intensity
		smoke.emitting = drift_smoke_intensity > 0.0
	var wet_spray_intensity := calculate_wet_spray_intensity(current_wet_grip, speed)
	for spray in tire_spray_emitters:
		spray.amount_ratio = wet_spray_intensity
		spray.emitting = wet_spray_intensity > 0.08
	_update_player_brake_lights(brake_input, delta)
	_update_car_pose(delta, brake_input)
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
			RaceRecordStore.save_track_records(active_track_id, best_lap_time, best_sector_times)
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
	race_gap_label.text = _get_race_gap_text()
	nitro_label.text = "NITRO %d%%" % int(round(nitro_charge))
	damage_label.text = "DAMAGE %d%%" % int(round(damage))
	var tire_grip_percent := int(round(calculate_tire_compound_grip(calculate_tire_condition_grip(tire_wear, tire_temperature), player_tire_compound) * calculate_tire_compound_temperature_factor(tire_temperature, player_tire_compound) * 100.0))
	tire_condition_label.text = "TYRES %s %d%%  |  %d°C  |  GRIP %d%%" % [tire_compound_name(player_tire_compound), 100 - int(round(tire_wear)), int(round(tire_temperature)), tire_grip_percent]
	tire_condition_label.add_theme_color_override("font_color", Color(1.0, 0.56, 0.28) if tire_grip_percent < 88 else Color(0.66, 0.81, 0.92))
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

static func calculate_sector_delta(live_time: float, best_time: float) -> float:
	if live_time < 0.0 or best_time < 0.0:
		return -1.0
	return live_time - best_time

static func format_sector_delta(live_time: float, best_time: float) -> String:
	if live_time < 0.0 or best_time < 0.0:
		return "--"
	var delta := calculate_sector_delta(live_time, best_time)
	var sign := "+" if delta >= 0.0 else "-"
	return sign + ("%.2f" % absf(delta))

static func format_nearest_race_gap(player_angle: float, rival_angles: Array[float], reference_speed: float, local_radius: float, rival_speeds: Array[float] = []) -> String:
	var nearest_ahead_gap := INF
	var nearest_ahead_speed := reference_speed
	var nearest_behind_gap := INF
	var safe_radius := maxf(local_radius, 1.0)
	for rival_index in range(rival_angles.size()):
		var signed_gap := (rival_angles[rival_index] - player_angle) * safe_radius
		if signed_gap > 0.0 and signed_gap < nearest_ahead_gap:
			nearest_ahead_gap = signed_gap
			if rival_index < rival_speeds.size():
				nearest_ahead_speed = rival_speeds[rival_index]
		elif signed_gap < 0.0:
			nearest_behind_gap = minf(nearest_behind_gap, absf(signed_gap))
	if nearest_ahead_gap < INF:
		# A time gap to the car ahead uses that car's speed; a leader's gap to a
		# trailing rival uses the player's own speed as the reference.
		return "GAP " + format_race_gap(nearest_ahead_gap, nearest_ahead_speed)
	if nearest_behind_gap < INF:
		return "LEAD " + format_race_gap(nearest_behind_gap, reference_speed)
	return "GAP LEAD"

static func calculate_race_gap_seconds(distance_to_ahead: float, reference_speed: float) -> float:
	if distance_to_ahead < 0.0 or reference_speed <= 0.0:
		return -1.0
	return distance_to_ahead / maxf(reference_speed, 1.0)

static func format_race_gap(distance_to_ahead: float, reference_speed: float) -> String:
	var gap_seconds := calculate_race_gap_seconds(distance_to_ahead, reference_speed)
	return "--" if gap_seconds < 0.0 else "+%.2fs" % gap_seconds

func _record_sector_crossings(previous_angle: float, current_angle: float) -> void:
	var previous_sequence := int(floor(maxf(previous_angle, 0.0) / (TAU / 3.0)))
	var current_sequence := int(floor(maxf(current_angle, 0.0) / (TAU / 3.0)))
	for sequence in range(previous_sequence + 1, current_sequence + 1):
		var completed_sector := posmod(sequence - 1, 3)
		var split_time := maxf(race_elapsed - sector_started_at, 0.0)
		sector_times[completed_sector] = split_time
		if best_sector_times[completed_sector] < 0.0 or split_time < best_sector_times[completed_sector]:
			best_sector_times[completed_sector] = split_time
			RaceRecordStore.save_track_records(active_track_id, best_lap_time, best_sector_times)
		sector_started_at = race_elapsed
	if sector_label != null:
		var current_sector := calculate_sector_index(current_angle)
		var last_sector := posmod(current_sector - 1, 3)
		var live_sector_seconds := maxf(race_elapsed - sector_started_at, 0.0)
		var live_time := _format_race_time(live_sector_seconds)
		var last_time := "--:--.--" if sector_times[last_sector] < 0.0 else _format_race_time(sector_times[last_sector])
		var best_time := "--:--.--" if best_sector_times[last_sector] < 0.0 else _format_race_time(best_sector_times[last_sector])
		var current_best := best_sector_times[current_sector]
		var delta_text := format_sector_delta(live_sector_seconds, current_best)
		var delta := calculate_sector_delta(live_sector_seconds, current_best)
		if current_best < 0.0:
			sector_label.add_theme_color_override("font_color", Color(0.42, 0.84, 1.0))
		elif delta <= 0.0:
			sector_label.add_theme_color_override("font_color", Color(0.30, 0.96, 0.58))
		else:
			sector_label.add_theme_color_override("font_color", Color(1.0, 0.40, 0.34))
		sector_label.text = "S%d  LIVE %s  DELTA %s  LAST %s  BEST %s" % [current_sector + 1, live_time, delta_text, last_time, best_time]

func _material(color: Color, roughness: float) -> StandardMaterial3D:
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	material.roughness = roughness
	return material