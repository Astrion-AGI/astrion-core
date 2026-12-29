extends RefCounted
class_name TrackSplineSampler

## Deterministic closed-loop Catmull-Rom resampling for higher-quality track geometry.
const MIN_SUBDIVISIONS := 1
const MAX_SUBDIVISIONS := 16
const MAX_OUTPUT_SAMPLES := 20000

static func build(definition: Dictionary, subdivisions_per_segment: int = 4) -> Dictionary:
	var validation: Dictionary = TrackDefinition.validate(definition)
	if not validation["valid"]:
		return {"valid": false, "errors": validation["errors"]}
	if subdivisions_per_segment < MIN_SUBDIVISIONS or subdivisions_per_segment > MAX_SUBDIVISIONS:
		return {"valid": false, "errors": ["subdivisions_per_segment must be between %d and %d" % [MIN_SUBDIVISIONS, MAX_SUBDIVISIONS]]}
	var points: Array = definition["centerline"]
	var output_count := points.size() * subdivisions_per_segment
	if output_count > MAX_OUTPUT_SAMPLES:
		return {"valid": false, "errors": ["spline output exceeds %d samples" % MAX_OUTPUT_SAMPLES]}
	var sampled: Array[Vector3] = []
	var sampled_bank_angles: Array[float] = []
	var bank_angles: Array = definition.get("bank_angles_degrees", [])
	for segment_index in range(points.size()):
		var p0: Vector3 = points[(segment_index - 1 + points.size()) % points.size()]
		var p1: Vector3 = points[segment_index]
		var p2: Vector3 = points[(segment_index + 1) % points.size()]
		var p3: Vector3 = points[(segment_index + 2) % points.size()]
		for step in range(subdivisions_per_segment):
			var t := float(step) / float(subdivisions_per_segment)
			sampled.append(_catmull_rom(p0, p1, p2, p3, t))
			if not bank_angles.is_empty():
				var next_bank_index := (segment_index + 1) % bank_angles.size()
				sampled_bank_angles.append(lerpf(float(bank_angles[segment_index]), float(bank_angles[next_bank_index]), t))
	var sampled_checkpoints: Array[int] = []
	for marker in definition.get("checkpoints", []):
		sampled_checkpoints.append(int(marker) * subdivisions_per_segment)
	var sampled_sectors: Array[int] = []
	for marker in definition.get("sectors", []):
		sampled_sectors.append(int(marker) * subdivisions_per_segment)
	var route_fingerprint := TrackDefinition.fingerprint(definition)
	var settings_fingerprint := "%s|catmull-rom|%d" % [route_fingerprint, subdivisions_per_segment]
	return {
		"valid": true,
		"centerline": sampled,
		"bank_angles_degrees": sampled_bank_angles,
		"source_sample_count": points.size(),
		"sample_count": sampled.size(),
		"subdivisions_per_segment": subdivisions_per_segment,
		"checkpoints": sampled_checkpoints,
		"sectors": sampled_sectors,
		"route_fingerprint": route_fingerprint,
		"sampling_fingerprint": settings_fingerprint.sha256_text()
	}

static func _catmull_rom(p0: Vector3, p1: Vector3, p2: Vector3, p3: Vector3, t: float) -> Vector3:
	var t2 := t * t
	var t3 := t2 * t
	return 0.5 * (
		2.0 * p1
		+ (-p0 + p2) * t
		+ (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
		+ (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
	)
