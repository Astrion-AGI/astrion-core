extends Node
## Lightweight procedural racing audio. No external samples or licensed assets are required.

const SAMPLE_RATE := 22050.0
const TAU := PI * 2.0
const OUTPUT_GAIN := 0.22
const ENGINE_GEAR_LOWS := [0.0, 14.0, 27.0, 40.0, 52.0, 64.0]
const ENGINE_GEAR_HIGHS := [14.0, 27.0, 40.0, 52.0, 64.0, 75.0]

var _player: AudioStreamPlayer
var _playback: AudioStreamGeneratorPlayback
var _phase := 0.0
var _smoothed_engine_frequency := 48.0
var _whine_phase := 0.0
var _noise_state: int = 73421
var _vehicle_speed := 0.0
var _lateral_speed := 0.0
var _nitro_active := false
var _drift_active := false
var _brake_input := 0.0
var _throttle := 0.0
var _surface_grip := 1.0
var _smoothed_wet_spray_mix := 0.0
var _muted := false
var _previous_engine_gear := 1
var _shift_envelope := 0.0


static func calculate_engine_gear(vehicle_speed: float) -> int:
	var speed := clampf(absf(vehicle_speed), 0.0, 75.0)
	if speed < 14.0:
		return 1
	if speed < 27.0:
		return 2
	if speed < 40.0:
		return 3
	if speed < 52.0:
		return 4
	if speed < 64.0:
		return 5
	return 6


static func calculate_engine_rpm_ratio(vehicle_speed: float) -> float:
	var speed := clampf(absf(vehicle_speed), 0.0, 75.0)
	var gear := calculate_engine_gear(speed)
	var progress := clampf((speed - ENGINE_GEAR_LOWS[gear - 1]) / (ENGINE_GEAR_HIGHS[gear - 1] - ENGINE_GEAR_LOWS[gear - 1]), 0.0, 1.0)
	# Each upshift drops revs, then the engine climbs naturally within the new gear.
	return 0.28 + progress * 0.72


static func calculate_engine_frequency(vehicle_speed: float, nitro_active: bool) -> float:
	var base_frequency := lerpf(48.0, 176.0, calculate_engine_rpm_ratio(vehicle_speed))
	return base_frequency * (1.12 if nitro_active else 1.0)


static func calculate_shift_crackle_mix(shift_envelope: float, throttle: float) -> float:
	# A restrained exhaust transient accompanies an actual loaded upshift only.
	return clampf(shift_envelope, 0.0, 1.0) * clampf((throttle - 0.2) / 0.8, 0.0, 1.0) * 0.035


static func calculate_shift_torque_factor(shift_envelope: float) -> float:
	# Briefly unload the engine during a shift, then restore full drive tone.
	return lerpf(1.0, 0.42, clampf(shift_envelope, 0.0, 1.0))


static func calculate_wet_spray_mix(surface_grip: float, vehicle_speed: float) -> float:
	# A soft broadband tire-water hiss rises with puddle depth and road speed.
	if absf(vehicle_speed) < 6.0:
		return 0.0
	var wet_ratio := clampf((1.0 - clampf(surface_grip, 0.55, 1.0)) / 0.126, 0.0, 1.0)
	var speed_ratio := clampf((absf(vehicle_speed) - 6.0) / 38.0, 0.0, 1.0)
	return wet_ratio * speed_ratio * 0.45


static func smooth_audio_envelope(current_value: float, target_value: float, delta: float, attack_rate: float = 14.0, release_rate: float = 5.0) -> float:
	# Fast attack makes water/scrub cues react to road changes; slower release avoids zipper-like audio.
	var current := clampf(current_value, 0.0, 1.0)
	var target := clampf(target_value, 0.0, 1.0)
	var elapsed := maxf(delta, 0.0)
	if elapsed <= 0.0:
		return current
	var rate := maxf(attack_rate if target > current else release_rate, 0.0)
	var blend := 1.0 - exp(-rate * elapsed)
	return lerpf(current, target, blend)


static func calculate_tire_scrub_mix(vehicle_speed: float, lateral_speed: float, drift_active: bool) -> float:
	if not drift_active or absf(vehicle_speed) < 7.0:
		return 0.0
	# Tire noise follows actual lateral slip instead of the drift button alone.
	var reference_slip := maxf(absf(vehicle_speed) * 0.045, 0.8)
	var slip_ratio := absf(lateral_speed) / reference_slip
	var slip_intensity := clampf((slip_ratio - 0.22) / 1.35, 0.0, 1.0)
	var speed_intensity := clampf((absf(vehicle_speed) - 7.0) / 34.0, 0.0, 1.0)
	return speed_intensity * slip_intensity * 0.72


func _ready() -> void:
	var stream := AudioStreamGenerator.new()
	stream.mix_rate = SAMPLE_RATE
	stream.buffer_length = 0.18
	_player = AudioStreamPlayer.new()
	_player.name = "ProceduralEngineAudio"
	_player.stream = stream
	_player.volume_db = -8.0
	add_child(_player)
	_player.play()
	_playback = _player.get_stream_playback() as AudioStreamGeneratorPlayback


func set_vehicle_state(vehicle_speed: float, nitro_active: bool, drift_active: bool, brake_input: float, throttle: float, lateral_speed: float = 0.0, surface_grip: float = 1.0) -> void:
	_vehicle_speed = maxf(vehicle_speed, 0.0)
	_lateral_speed = lateral_speed
	_nitro_active = nitro_active
	_drift_active = drift_active
	_brake_input = clampf(brake_input, 0.0, 1.0)
	_throttle = clampf(throttle, 0.0, 1.0)
	_surface_grip = clampf(surface_grip, 0.55, 1.0)


func set_paused(value: bool) -> void:
	_muted = value


func _process(delta: float) -> void:
	if _playback == null:
		return
	var frames_available := _playback.get_frames_available()
	if frames_available <= 0:
		return

	var current_gear := calculate_engine_gear(_vehicle_speed)
	if current_gear != _previous_engine_gear:
		_previous_engine_gear = current_gear
		_shift_envelope = 1.0
	_shift_envelope = move_toward(_shift_envelope, 0.0, maxf(delta, 0.0) / 0.085)
	var shift_torque := calculate_shift_torque_factor(_shift_envelope)
	var target_engine_frequency := calculate_engine_frequency(_vehicle_speed, _nitro_active)
	_smoothed_engine_frequency = lerpf(_smoothed_engine_frequency, target_engine_frequency, clampf(delta * 8.0, 0.0, 1.0))
	var engine_frequency := _smoothed_engine_frequency
	var scrub_mix := calculate_tire_scrub_mix(_vehicle_speed, _lateral_speed, _drift_active)
	var target_wet_spray_mix := calculate_wet_spray_mix(_surface_grip, _vehicle_speed)
	_smoothed_wet_spray_mix = smooth_audio_envelope(_smoothed_wet_spray_mix, target_wet_spray_mix, delta)
	var engine_level := (0.075 + _throttle * 0.11) * OUTPUT_GAIN * shift_torque
	var nitro_whine_level := 0.035 if _nitro_active else 0.0
	var shift_crackle_level := calculate_shift_crackle_mix(_shift_envelope, _throttle)
	var brake_hiss_level := _brake_input * 0.018
	for frame_index in range(frames_available):
		_phase = fposmod(_phase + TAU * engine_frequency / SAMPLE_RATE, TAU)
		_whine_phase = fposmod(_whine_phase + TAU * (engine_frequency * 3.8) / SAMPLE_RATE, TAU)
		var engine_wave := sin(_phase) * 0.68 + sin(_phase * 2.0) * 0.2 + sin(_phase * 3.0) * 0.12
		var intake_whine := sin(_whine_phase) * nitro_whine_level
		_noise_state = int((_noise_state * 1103515245 + 12345) & 0x7fffffff)
		var noise_sample := (float(_noise_state) / 1073741823.5) - 1.0
		var tire_scrub := noise_sample * scrub_mix * 0.075
		var brake_hiss := noise_sample * brake_hiss_level
		var shift_crackle := noise_sample * shift_crackle_level
		var wet_tire_hiss := noise_sample * _smoothed_wet_spray_mix * 0.045
		var sample_value := (engine_wave * engine_level + intake_whine + tire_scrub + brake_hiss + shift_crackle + wet_tire_hiss)
		if _muted:
			sample_value = 0.0
		sample_value = clampf(sample_value, -0.92, 0.92)
		_playback.push_frame(Vector2(sample_value, sample_value))
