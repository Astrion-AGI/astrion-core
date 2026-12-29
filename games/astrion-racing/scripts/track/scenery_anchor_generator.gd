extends RefCounted
class_name SceneryAnchorGenerator

## Produces deterministic, lightweight placement transforms along a validated route.
## Callers instance shared PackedScenes/MultiMeshes from these anchors; this class never
## creates one scene node per decoration.
const MAX_ANCHORS := 10000

static func build(definition: Dictionary, spacing: float = 24.0, shoulder_offset: float = 18.0, minimum_height: Variant = null) -> Dictionary:
	var validation: Dictionary = TrackDefinition.validate(definition)
	if not validation["valid"]:
		return {"valid": false, "errors": validation["errors"]}
	if not is_finite(spacing) or spacing < 4.0 or spacing > 100.0:
		return {"valid": false, "errors": ["spacing must be between 4 and 100 metres"]}
	if not is_finite(shoulder_offset) or shoulder_offset < 1.0 or shoulder_offset > 100.0:
		return {"valid": false, "errors": ["shoulder_offset must be between 1 and 100 metres"]}
	if minimum_height != null and (not (typeof(minimum_height) in [TYPE_FLOAT, TYPE_INT]) or not is_finite(float(minimum_height))):
		return {"valid": false, "errors": ["minimum_height must be a finite number when supplied"]}
	var points: Array = definition["centerline"]
	var bank_angles: Array = definition.get("bank_angles_degrees", [])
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
			var next_index := (index + 1) % points.size()
			var bank_start := float(bank_angles[index]) if not bank_angles.is_empty() else 0.0
			var bank_end := float(bank_angles[next_index]) if not bank_angles.is_empty() else 0.0
			var bank_degrees := lerpf(bank_start, bank_end, blend)
			var banked_side := side.rotated(tangent, deg_to_rad(bank_degrees)).normalized()
			for side_sign in [-1.0, 1.0]:
				var position: Vector3 = center + banked_side * side_sign * road_offset
				if minimum_height != null:
					position.y = maxf(position.y, float(minimum_height))
				var facing: Vector3 = tangent * -side_sign
				# City/industrial props stand vertically even when the circuit climbs or banks.
				# Only their yaw follows the route; their placement point still follows the banked shoulder.
				var horizontal_facing := Vector3(facing.x, 0.0, facing.z)
				if horizontal_facing.length_squared() < 0.0001:
					return {"valid": false, "errors": ["scenery heading is vertical at segment %d" % index]}
				var basis: Basis = Basis.looking_at(horizontal_facing.normalized(), Vector3.UP)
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
		"placement_fingerprint": ("%s|spacing=%.3f|offset=%.3f|floor=%s" % [TrackDefinition.fingerprint(definition), spacing, shoulder_offset, "none" if minimum_height == null else "%.3f" % float(minimum_height)]).sha256_text()
	}
