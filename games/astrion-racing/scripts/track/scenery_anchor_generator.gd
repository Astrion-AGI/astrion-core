extends RefCounted
class_name SceneryAnchorGenerator

## Produces deterministic, lightweight placement transforms along a validated route.
## Callers instance shared PackedScenes/MultiMeshes from these anchors; this class never
## creates one scene node per decoration.
const MAX_ANCHORS := 10000

static func build(definition: Dictionary, spacing: float = 24.0, shoulder_offset: float = 18.0) -> Dictionary:
	var validation: Dictionary = TrackDefinition.validate(definition)
	if not validation["valid"]:
		return {"valid": false, "errors": validation["errors"]}
	if not is_finite(spacing) or spacing < 4.0 or spacing > 100.0:
		return {"valid": false, "errors": ["spacing must be between 4 and 100 metres"]}
	if not is_finite(shoulder_offset) or shoulder_offset < 1.0 or shoulder_offset > 100.0:
		return {"valid": false, "errors": ["shoulder_offset must be between 1 and 100 metres"]}
	var points: Array = definition["centerline"]
	var total_length := 0.0
	for index in range(points.size()):
		var current: Vector3 = points[index]
		var following: Vector3 = points[(index + 1) % points.size()]
		total_length += current.distance_to(following)
	var estimated_count := int(ceil(total_length / spacing)) * 2
	if estimated_count > MAX_ANCHORS:
		return {"valid": false, "errors": ["requested placement count exceeds the %d-anchor safety limit" % MAX_ANCHORS]}
	var road_offset := float(definition["road_width"]) * 0.5 + shoulder_offset
	var anchors: Array[Dictionary] = []
	var target_distance := spacing * 0.5
	var segment_start := 0.0
	for index in range(points.size()):
		var current: Vector3 = points[index]
		var following: Vector3 = points[(index + 1) % points.size()]
		var segment := following - current
		var segment_length := segment.length()
		var tangent := segment / segment_length
		var side := Vector3.UP.cross(tangent).normalized()
		if side.length_squared() < 0.0001:
			return {"valid": false, "errors": ["scenery frame is vertical at segment %d" % index]}
		var segment_end := segment_start + segment_length
		while target_distance < segment_end:
			var blend := (target_distance - segment_start) / segment_length
			var center := current.lerp(following, blend)
			for side_sign in [-1.0, 1.0]:
				var position: Vector3 = center + side * side_sign * road_offset
				var facing: Vector3 = tangent * -side_sign
				var basis: Basis = Basis.looking_at(facing, Vector3.UP)
				anchors.append({
					"position": position,
					"transform": Transform3D(basis, position),
					"tangent": tangent,
					"side": int(side_sign),
					"route_distance": target_distance,
					"anchor_index": anchors.size()
				})
			target_distance += spacing
		segment_start = segment_end
	return {
		"valid": true,
		"anchors": anchors,
		"anchor_count": anchors.size(),
		"route_length": total_length,
		"route_fingerprint": TrackDefinition.fingerprint(definition),
		"placement_fingerprint": ("%s|spacing=%.3f|offset=%.3f" % [TrackDefinition.fingerprint(definition), spacing, shoulder_offset]).sha256_text()
	}
