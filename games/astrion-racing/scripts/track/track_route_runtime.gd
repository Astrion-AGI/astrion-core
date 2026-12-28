extends RefCounted
class_name TrackRouteRuntime

## Distance-domain route representation shared by gameplay, AI, camera and minimap consumers.
const SplineSampler = preload("res://scripts/track/track_spline_sampler.gd")
const MAX_ROUTE_SAMPLES := 20000

static func build(definition: Dictionary, subdivisions_per_segment: int = 1) -> Dictionary:
	var validation: Dictionary = TrackDefinition.validate(definition)
	if not validation["valid"]:
		return {"valid": false, "errors": validation["errors"]}
	if subdivisions_per_segment < 1 or subdivisions_per_segment > SplineSampler.MAX_SUBDIVISIONS:
		return {"valid": false, "errors": ["subdivisions_per_segment is outside the supported range"]}
	var geometry_definition: Dictionary = definition
	if subdivisions_per_segment > 1:
		var spline: Dictionary = SplineSampler.build(definition, subdivisions_per_segment)
		if not spline["valid"]:
			return spline
		geometry_definition = definition.duplicate(true)
		geometry_definition["centerline"] = spline["centerline"]
		geometry_definition["checkpoints"] = spline["checkpoints"]
		geometry_definition["sectors"] = spline["sectors"]
	var points: Array = geometry_definition["centerline"]
	if points.size() > MAX_ROUTE_SAMPLES:
		return {"valid": false, "errors": ["route sample count exceeds %d" % MAX_ROUTE_SAMPLES]}
	var cumulative: Array[float] = [0.0]
	var tangents: Array[Vector3] = []
	var sides: Array[Vector3] = []
	var normals: Array[Vector3] = []
	var curvatures: Array[float] = []
	var total_length := 0.0
	for index in range(points.size()):
		var previous: Vector3 = points[(index - 1 + points.size()) % points.size()]
		var current: Vector3 = points[index]
		var following: Vector3 = points[(index + 1) % points.size()]
		var tangent := (following - previous).normalized()
		if tangent.length_squared() < 0.0001:
			return {"valid": false, "errors": ["route tangent is degenerate at sample %d" % index]}
		var side := Vector3.UP.cross(tangent).normalized()
		if side.length_squared() < 0.0001:
			return {"valid": false, "errors": ["route frame is vertical at sample %d" % index]}
		var normal := tangent.cross(side).normalized()
		var incoming := (current - previous).normalized()
		var outgoing := (following - current).normalized()
		var turn_angle := acos(clampf(incoming.dot(outgoing), -1.0, 1.0))
		var local_length := (current.distance_to(previous) + current.distance_to(following)) * 0.5
		tangents.append(tangent)
		sides.append(side)
		normals.append(normal)
		curvatures.append(turn_angle / maxf(local_length, 0.001))
		if index > 0:
			total_length += current.distance_to(points[index - 1])
			cumulative.append(total_length)
	cumulative.append(total_length + points[points.size() - 1].distance_to(points[0]))
	var route_fingerprint := TrackDefinition.fingerprint(definition)
	var runtime_fingerprint := ("%s|distance-route|%d" % [route_fingerprint, subdivisions_per_segment]).sha256_text()
	return {
		"valid": true,
		"points": points.duplicate(),
		"cumulative_distances": cumulative,
		"tangents": tangents,
		"sides": sides,
		"normals": normals,
		"curvatures": curvatures,
		"sample_count": points.size(),
		"total_length": cumulative[cumulative.size() - 1],
		"subdivisions_per_segment": subdivisions_per_segment,
		"checkpoints": geometry_definition.get("checkpoints", []).duplicate(),
		"sectors": geometry_definition.get("sectors", []).duplicate(),
		"route_fingerprint": route_fingerprint,
		"runtime_fingerprint": runtime_fingerprint
	}

static func sample_at_distance(route: Dictionary, distance: float) -> Dictionary:
	if not route.get("valid", false):
		return {"valid": false, "errors": ["route must be valid"]}
	var total_length := float(route.get("total_length", 0.0))
	if not is_finite(distance) or not is_finite(total_length) or total_length <= 0.0:
		return {"valid": false, "errors": ["distance and route length must be finite, with positive route length"]}
	var wrapped_distance := fposmod(distance, total_length)
	var points: Array = route["points"]
	var cumulative: Array = route["cumulative_distances"]
	var low := 0
	var high := points.size()
	while low < high:
		var middle := int((low + high) / 2.0)
		if float(cumulative[middle + 1]) <= wrapped_distance:
			low = middle + 1
		else:
			high = middle
	var sample_index := mini(low, points.size() - 1)
	var next_index := (sample_index + 1) % points.size()
	var segment_start: float = cumulative[sample_index]
	var segment_length: float = float(cumulative[sample_index + 1]) - segment_start
	var segment_t := clampf((wrapped_distance - segment_start) / maxf(segment_length, 0.001), 0.0, 1.0)
	var start_point: Vector3 = points[sample_index]
	var end_point: Vector3 = points[next_index]
	var tangent: Vector3 = route["tangents"][sample_index].lerp(route["tangents"][next_index], segment_t).normalized()
	var side: Vector3 = route["sides"][sample_index].lerp(route["sides"][next_index], segment_t).normalized()
	var normal: Vector3 = route["normals"][sample_index].lerp(route["normals"][next_index], segment_t).normalized()
	return {
		"valid": true,
		"distance": wrapped_distance,
		"sample_index": sample_index,
		"next_sample_index": next_index,
		"segment_t": segment_t,
		"position": start_point.lerp(end_point, segment_t),
		"tangent": tangent,
		"side": side,
		"normal": normal,
		"curvature": lerpf(float(route["curvatures"][sample_index]), float(route["curvatures"][next_index]), segment_t)
	}

static func nearest_distance(route: Dictionary, position: Vector3) -> Dictionary:
	if not route.get("valid", false):
		return {"valid": false, "errors": ["route must be valid"]}
	if not _is_finite_vector(position):
		return {"valid": false, "errors": ["query position must be finite"]}
	var points: Array = route["points"]
	var cumulative: Array = route["cumulative_distances"]
	var best_distance_squared := INF
	var best_route_distance := 0.0
	var best_segment_index := 0
	var best_segment_t := 0.0
	var best_position := Vector3.ZERO
	for index in range(points.size()):
		var start: Vector3 = points[index]
		var finish: Vector3 = points[(index + 1) % points.size()]
		var segment := finish - start
		var segment_length_squared := segment.length_squared()
		var t := clampf((position - start).dot(segment) / maxf(segment_length_squared, 0.000001), 0.0, 1.0)
		var closest := start.lerp(finish, t)
		var distance_squared := position.distance_squared_to(closest)
		if distance_squared < best_distance_squared:
			best_distance_squared = distance_squared
			best_route_distance = float(cumulative[index]) + sqrt(segment_length_squared) * t
			best_segment_index = index
			best_segment_t = t
			best_position = closest
	return {
		"valid": true,
		"distance": fposmod(best_route_distance, float(route["total_length"])),
		"segment_index": best_segment_index,
		"segment_t": best_segment_t,
		"position": best_position,
		"distance_squared": best_distance_squared
	}

static func _is_finite_vector(value: Vector3) -> bool:
	return is_finite(value.x) and is_finite(value.y) and is_finite(value.z)
