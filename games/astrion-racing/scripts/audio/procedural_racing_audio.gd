extends Node
## Lightweight procedural racing audio. No external samples or licensed assets are required.

const SAMPLE_RATE := 22050.0
const TAU := PI * 2.0
const OUTPUT_GAIN := 0.22

var _player: AudioStreamPlayer
var _playback: AudioStreamGeneratorPlayback
var _phase := 0.0
var _whine_phase := 0.0
var _noise_state: int = 73421
var _vehicle_speed := 0.0
var _nitro_active := false
var _drift_active := false
var _brake_input := 0.0
var _throttle := 0.0
var _muted := false


static func calculate_engine_frequency(vehicle_speed: float, nitro_active: bool) -> float:
	var speed_ratio := clampf(absf(vehicle_speed) / 75.0, 0.0, 1.0)
	var base_frequency := lerpf(48.0, 176.0, speed_ratio)
	return base_frequency * (1.12 if nitro_active else 1.0)


static func calculate_tire_scrub_mix(vehicle_speed: float, drift_active: bool) -> float:
	if not drift_active:
		return 0.0
	return clampf((absf(vehicle_speed) - 7.0) / 34.0, 0.0, 0.72)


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


func set_vehicle_state(vehicle_speed: float, nitro_active: bool, drift_active: bool, brake_input: float, throttle: float) -> void:
	_vehicle_speed = maxf(vehicle_speed, 0.0)
	_nitro_active = nitro_active
	_drift_active = drift_active
	_brake_input = clampf(brake_input, 0.0, 1.0)
	_throttle = clampf(throttle, 0.0, 1.0)


func set_paused(value: bool) -> void:
	_muted = value


func _process(_delta: float) -> void:
	if _playback == null:
		return
	var frames_available := _playback.get_frames_available()
	if frames_available <= 0:
		return

	var engine_frequency := calculate_engine_frequency(_vehicle_speed, _nitro_active)
	var scrub_mix := calculate_tire_scrub_mix(_vehicle_speed, _drift_active)
	var engine_level := (0.075 + _throttle * 0.11) * OUTPUT_GAIN
	var nitro_whine_level := 0.035 if _nitro_active else 0.0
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
		var sample_value := (engine_wave * engine_level + intake_whine + tire_scrub + brake_hiss)
		if _muted:
			sample_value = 0.0
		sample_value = clampf(sample_value, -0.92, 0.92)
		_playback.push_frame(Vector2(sample_value, sample_value))
