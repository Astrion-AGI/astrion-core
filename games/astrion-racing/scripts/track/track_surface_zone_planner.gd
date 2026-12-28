extends RefCounted
class_name TrackSurfaceZonePlanner

## Maps authored distance intervals onto exact centerline segment sub-ranges.
## Rendering and physics consumers can share the same deterministic surface profile.
const MIN_GRIP := 0.1
const MAX_GRIP := 2.0
const MAX_ZONES := 128
const DEFAULT_SURFACE := "asphalt"

static func build(definition: Dictionary, zones: Array[Dictionary]) -> Dictionary:
	var validation: Dictionary = TrackDefinition.validate(definition)
	if not validation["valid"]:
		return {"valid": false, "errors": validation["errors"]}
	if zones.size() > MAX_ZONES:
		return {"valid": false, "errors": ["surface zone count exceeds %d" % MAX_ZONES]}
	var points: Array = definition["centerline"]
	var cumulative: Array[float] = [0.0]
	var total_length := 0.0
	for index in range(points.size()):
		var current: Vector3 = points[index]
		var following: Vector3 = points[(index + 1) % points.size()]
		total_length += current.distance_to(following)
		cumulative.append(total_length)
	var normalized_zones: Array[Dictionary] = []
	for zone_index in range(zones.size()):
		var zone: Dictionary = zones[zone_index]
		var start_distance := float(zone.get("start_distance", -1.0))
		var end_distance := float(zone.get("end_distance", -1.0))
		var surface_id := str(zone.get("surface_id", "")).strip_edges()
		var grip := float(zone.get("grip_multiplier", 1.0))
		if not is_finite(start_distance) or not is_finite(end_distance) or not is_finite(grip):
			return {"valid": false, "errors": ["zone %d contains non-finite values" % zone_index]}
		if start_distance < 0.0 or end_distance > total_length or end_distance <= start_distance:
			return {"valid": false, "errors": ["zone %d has an invalid route-distance interval" % zone_index]}
		if surface_id.is_empty() or surface_id.length() > 48:
			return {"valid": false, "errors": ["zone %d has an invalid surface_id" % zone_index]}
		if grip < MIN_GRIP or grip > MAX_GRIP:
			return {"valid": false, "errors": ["zone %d grip must be between %.1f and %.1f" % [zone_index, MIN_GRIP, MAX_GRIP]]}
		normalized_zones.append({"start_distance": start_distance, "end_distance": end_distance, "surface_id": surface_id, "grip_multiplier": grip})
	normalized_zones.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return a["start_distance"] < b["start_distance"])
	for index in range(1, normalized_zones.size()):
		if normalized_zones[index]["start_distance"] < normalized_zones[index - 1]["end_distance"]:
			return {"valid": false, "errors": ["surface zones must not overlap"]}
	var spans: Array[Dictionary] = []
	for segment_index in range(points.size()):
		var segment_start: float = cumulative[segment_index]
		var segment_end: float = cumulative[segment_index + 1]
		var boundaries: Array[float] = [segment_start, segment_end]
		for zone in normalized_zones:
			var zone_start: float = zone["start_distance"]
			var zone_end: float = zone["end_distance"]
			if zone_start > segment_start and zone_start < segment_end:
				boundaries.append(zone_start)
			if zone_end > segment_start and zone_end < segment_end:
				boundaries.append(zone_end)
		boundaries.sort()
		for boundary_index in range(boundaries.size() - 1):
			var span_start: float = boundaries[boundary_index]
			var span_end: float = boundaries[boundary_index + 1]
			var midpoint := (span_start + span_end) * 0.5
			var surface_id := DEFAULT_SURFACE
			var grip_multiplier := 1.0
			for zone in normalized_zones:
				if midpoint >= zone["start_distance"] and midpoint < zone["end_distance"]:
					surface_id = zone["surface_id"]
					grip_multiplier = zone["grip_multiplier"]
					break
			spans.append({
				"segment_index": segment_index,
				"start_distance": span_start,
				"end_distance": span_end,
				"start_t": (span_start - segment_start) / (segment_end - segment_start),
				"end_t": (span_end - segment_start) / (segment_end - segment_start),
				"surface_id": surface_id,
				"grip_multiplier": grip_multiplier
			})
	var zone_payload := JSON.stringify(normalized_zones)
	return {
		"valid": true,
		"spans": spans,
		"span_count": spans.size(),
		"route_length": total_length,
		"route_fingerprint": TrackDefinition.fingerprint(definition),
		"surface_fingerprint": (TrackDefinition.fingerprint(definition) + "|" + zone_payload).sha256_text()
	}
