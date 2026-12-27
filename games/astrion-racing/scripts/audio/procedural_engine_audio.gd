extends RefCounted

## Small, deterministic, runtime-generated engine loop.
## The waveform is synthesized once; runtime work is limited to pitch and gain updates.

const SAMPLE_RATE := 24000
const LOOP_SECONDS := 1
const BASE_FREQUENCY := 60.0

static func create_engine_stream() -> AudioStreamWAV:
	var sample_count := SAMPLE_RATE * LOOP_SECONDS
	var pcm := PackedByteArray()
	pcm.resize(sample_count * 2)
	for sample_index in range(sample_count):
		var phase := TAU * BASE_FREQUENCY * float(sample_index) / float(SAMPLE_RATE)
		# A layered exhaust pulse: fundamental, uneven firing harmonics and a restrained
		# low-frequency body. Integer-cycle loop length keeps the seam click-free.
		var value := sin(phase) * 0.48
		value += sin(phase * 2.0 + 0.16) * 0.22
		value += sin(phase * 3.0 + 0.37) * 0.13
		value += sin(phase * 4.0 + 0.61) * 0.075
		value += sin(phase * 5.0 + 0.83) * 0.045
		value += sin(phase * 6.0 + 1.07) * 0.035
		value += sin(phase * 7.0 + 1.31) * 0.025
		value += sin(phase * 8.0 + 1.55) * 0.018
		value += sin(phase * 0.5 + 0.2) * 0.08
		value = clampf(value, -0.92, 0.92)
		pcm.encode_s16(sample_index * 2, int(round(value * 32767.0)))
	var stream := AudioStreamWAV.new()
	stream.format = AudioStreamWAV.FORMAT_16_BITS
	stream.mix_rate = SAMPLE_RATE
	stream.stereo = false
	stream.data = pcm
	stream.loop_mode = AudioStreamWAV.LOOP_FORWARD
	stream.loop_begin = 0
	stream.loop_end = sample_count
	return stream

static func calculate_pitch(speed_mps: float, throttle: float, nitro_active: bool) -> float:
	var speed_ratio := clampf(absf(speed_mps) / 75.0, 0.0, 1.0)
	var engine_load := clampf(throttle, 0.0, 1.0)
	var pitch := 0.78 + pow(speed_ratio, 0.72) * 1.58 + engine_load * 0.28
	if nitro_active:
		pitch += 0.12
	return clampf(pitch, 0.78, 2.65)

static func calculate_volume_db(throttle: float, speed_mps: float, nitro_active: bool) -> float:
	var load := clampf(throttle, 0.0, 1.0)
	var speed_presence := clampf(absf(speed_mps) / 8.0, 0.0, 1.0)
	var gain := 0.18 + load * 0.52 + speed_presence * 0.18
	if nitro_active:
		gain += 0.12
	return linear_to_db(clampf(gain, 0.0, 1.0))
