extends RefCounted
class_name SignatureCircuitRuntime

## Arc-length sampler for the Harbourline runtime route.
## track_angle remains a normalized lap phase in radians, independent of source point spacing.
var centerline: Array[Vector3] = []
var bank_angles_degrees: Array[float] = []
var cumulative_distances := PackedFloat32Array()
var total_length := 0.0
var route_fingerprint := ""

func configure(definition: Dictionary, subdivisions_per_segment: int = 2) -> Dictionary:
	var validation: Dictionary = TrackDefinition.validate(definition)
	if not validation.get("valid", false):
		return {"valid": false, "errors": validation.get("errors", [])}
	var sampled: Dictionary = TrackSplineSampler.build(definition, subdivisions_per_segment)
	if not sampled.get("valid", false):
		return {"valid": false, "errors": sampled.get("errors", [])}
	centerline.clear()
	bank_angles_degrees.clear()
	for point in sampled["centerline"]:
		centerline.append(point as Vector3)
	for bank in sampled["bank_angles_degrees"]:
		bank_angles_degrees.append(float(bank))
	if centerline.size() < 8 or bank_angles_degrees.size() != centerline.size():
		return {"valid": false, "errors": ["Harbourline runtime sampler requires matching centerline and banking samples."]}
	cumulative_distances.clear()
	cumulative_distances.append(0.0)
	total_length = 0.0
	for index in range(centerline.size()):
		total_length += centerline[index].distance_to(centerline[(index + 1) % centerline.size()])
		cumulative_distances.append(total_length)
	if not is_finite(total_length) or total_length <= 0.0:
		return {"valid": false, "errors": ["Harbourline runtime route length is invalid."]}
	route_fingerprint = TrackDefinition.fingerprint(definition)
	return {
		"valid": true,
		"sample_count": centerline.size(),
		"total_length": total_length,
		"route_fingerprint": route_fingerprint
	}

func point_at_progress(progress: float) -> Vector3:
	var sample := _sample(progress)
	return sample["point"]

func tangent_at_progress(progress: float) -> Vector3:
	var step := 0.5 / float(maxi(centerline.size(), 1))
	var before := point_at_progress(progress - step)
	var after := point_at_progress(progress + step)
	return (after - before).normalized()

func bank_radians_at_progress(progress: float) -> float:
	var sample := _sample(progress)
	return deg_to_rad(float(sample["bank_degrees"]))

func side_at_progress(progress: float) -> Vector3:
	var tangent := tangent_at_progress(progress)
	var flat_side := Vector3(tangent.z, 0.0, -tangent.x).normalized()
	return flat_side.rotated(tangent, bank_radians_at_progress(progress)).normalized()

func average_radius() -> float:
	return maxf(total_length / TAU, 1.0)

func curvature_radius_at_progress(progress: float) -> float:
	if centerline.size() < 3:
		return 1.0e6
	var step := 1.0 / float(centerline.size())
	var a := point_at_progress(progress - step)
	var b := point_at_progress(progress)
	var c := point_at_progress(progress + step)
	var ab := Vector2(b.x - a.x, b.z - a.z)
	var bc := Vector2(c.x - b.x, c.z - b.z)
	var ca := Vector2(a.x - c.x, a.z - c.z)
	var twice_area := absf(ab.x * (c.z - a.z) - ab.y * (c.x - a.x))
	if twice_area < 0.0001:
		return 1.0e6
	return maxf(ab.length() * bc.length() * ca.length() / (2.0 * twice_area), 1.0)

func _sample(progress: float) -> Dictionary:
	if centerline.is_empty():
		return {"point": Vector3.ZERO, "bank_degrees": 0.0}
	var normalized_progress := fposmod(progress, 1.0)
	var target_distance := normalized_progress * total_length
	var low := 0
	var high := centerline.size()
	while low + 1 < high:
		var middle: int = int((low + high) / 2.0)
		if cumulative_distances[middle] <= target_distance:
			low = middle
		else:
			high = middle
	var next_index := (low + 1) % centerline.size()
	var segment_distance := cumulative_distances[low + 1] - cumulative_distances[low]
	var weight := 0.0 if segment_distance <= 0.000001 else clampf((target_distance - cumulative_distances[low]) / segment_distance, 0.0, 1.0)
	var next_bank := bank_angles_degrees[next_index]
	return {
		"point": centerline[low].lerp(centerline[next_index], weight),
		"bank_degrees": lerpf(bank_angles_degrees[low], next_bank, weight)
	}
