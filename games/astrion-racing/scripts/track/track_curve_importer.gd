extends RefCounted
class_name TrackCurveImporter

## Converts a closed editor-authored Curve3D into the versioned TrackDefinition contract.
const MIN_CONTROL_POINTS := 4
const MIN_SAMPLE_SPACING := 0.5
const MAX_SAMPLE_SPACING := 20.0
const MIN_OUTPUT_SAMPLES := 16
const MAX_OUTPUT_SAMPLES := 10000

static func build(
	curve: Curve3D,
	road_width: float,
	sample_spacing: float = 4.0,
	checkpoint_distances: Array[float] = [],
	sector_distances: Array[float] = []
) -> Dictionary:
	if curve == null:
		return {"valid": false, "errors": ["curve must not be null"]}
	if not curve.closed:
		return {"valid": false, "errors": ["curve must be closed"]}
	if curve.get_point_count() < MIN_CONTROL_POINTS:
		return {"valid": false, "errors": ["curve requires at least %d control points" % MIN_CONTROL_POINTS]}
	if not is_finite(sample_spacing) or sample_spacing < MIN_SAMPLE_SPACING or sample_spacing > MAX_SAMPLE_SPACING:
		return {"valid": false, "errors": ["sample_spacing must be between %.1f and %.1f metres" % [MIN_SAMPLE_SPACING, MAX_SAMPLE_SPACING]]}
	if not is_finite(road_width) or road_width < TrackDefinition.MIN_ROAD_WIDTH or road_width > TrackDefinition.MAX_ROAD_WIDTH:
		return {"valid": false, "errors": ["road_width is outside the TrackDefinition range"]}
	var route_length := curve.get_baked_length()
	if not is_finite(route_length) or route_length <= 0.0:
		return {"valid": false, "errors": ["curve must have a finite positive baked length"]}
	var sample_count := clampi(ceili(route_length / sample_spacing), MIN_OUTPUT_SAMPLES, MAX_OUTPUT_SAMPLES)
	var actual_spacing := route_length / float(sample_count)
	var centerline: Array[Vector3] = []
	for sample_index in range(sample_count):
		var point := curve.sample_baked(float(sample_index) * actual_spacing, true)
		if not is_finite(point.x) or not is_finite(point.y) or not is_finite(point.z):
			return {"valid": false, "errors": ["curve produced a non-finite baked sample"]}
		centerline.append(point)
	var checkpoints_result := _map_marker_distances(checkpoint_distances, route_length, sample_count, "checkpoint")
	if not checkpoints_result["valid"]:
		return checkpoints_result
	var sectors_result := _map_marker_distances(sector_distances, route_length, sample_count, "sector")
	if not sectors_result["valid"]:
		return sectors_result
	var definition := {
		"version": TrackDefinition.CURRENT_VERSION,
		"road_width": road_width,
		"centerline": centerline,
		"checkpoints": checkpoints_result["indices"],
		"sectors": sectors_result["indices"]
	}
	var validation: Dictionary = TrackDefinition.validate(definition)
	if not validation["valid"]:
		return {"valid": false, "errors": validation["errors"]}
	return {
		"valid": true,
		"definition": definition,
		"sample_count": sample_count,
		"route_length": route_length,
		"sample_spacing": actual_spacing,
		"route_fingerprint": TrackDefinition.fingerprint(definition)
	}

static func _map_marker_distances(distances: Array[float], route_length: float, sample_count: int, marker_name: String) -> Dictionary:
	var indices: Array[int] = []
	var previous_index := -1
	var previous_distance := -1.0
	for marker_index in range(distances.size()):
		var distance: float = distances[marker_index]
		if not is_finite(distance) or distance < 0.0 or distance >= route_length:
			return {"valid": false, "errors": ["%s distance %d must be finite and within the closed route" % [marker_name, marker_index]]}
		if distance <= previous_distance:
			return {"valid": false, "errors": ["%s distances must be strictly increasing" % marker_name]}
		var sample_index := clampi(int(floor(distance / route_length * float(sample_count))), 0, sample_count - 1)
		if sample_index <= previous_index:
			return {"valid": false, "errors": ["%s distances collapse to duplicate or unordered samples" % marker_name]}
		indices.append(sample_index)
		previous_distance = distance
		previous_index = sample_index
	return {"valid": true, "indices": indices}
