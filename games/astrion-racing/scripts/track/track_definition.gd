extends RefCounted
class_name TrackDefinition

## Versioned, data-driven route contract. Geometry consumers can migrate independently.
const CURRENT_VERSION := 1
const MIN_SAMPLES := 8
const MIN_SEGMENT_LENGTH := 0.25
const MAX_SEGMENT_LENGTH := 250.0
const MIN_ROAD_WIDTH := 4.0
const MAX_ROAD_WIDTH := 40.0
const MAX_GRADE_RATIO := 0.35
const MAX_BANK_ANGLE_DEGREES := 18.0

static func validate(definition: Dictionary) -> Dictionary:
	var errors: Array[String] = []
	var version := int(definition.get("version", -1))
	if version != CURRENT_VERSION:
		errors.append("version must equal %d" % CURRENT_VERSION)
	var centerline: Array = definition.get("centerline", [])
	if centerline.size() < MIN_SAMPLES:
		errors.append("centerline requires at least %d samples" % MIN_SAMPLES)
	var width := float(definition.get("road_width", 0.0))
	if not is_finite(width) or width < MIN_ROAD_WIDTH or width > MAX_ROAD_WIDTH:
		errors.append("road_width must be finite and between %.1f and %.1f metres" % [MIN_ROAD_WIDTH, MAX_ROAD_WIDTH])
	var bank_angles: Array = definition.get("bank_angles_degrees", [])
	if not bank_angles.is_empty() and bank_angles.size() != centerline.size():
		errors.append("bank_angles_degrees must be empty or contain one value per centerline sample")
	for bank_index in range(bank_angles.size()):
		var bank_value: Variant = bank_angles[bank_index]
		if typeof(bank_value) != TYPE_INT and typeof(bank_value) != TYPE_FLOAT:
			errors.append("bank angle %d must be numeric" % bank_index)
			continue
		var bank_angle := float(bank_value)
		if not is_finite(bank_angle) or absf(bank_angle) > MAX_BANK_ANGLE_DEGREES:
			errors.append("bank angle %d must be finite and within +/- %.1f degrees" % [bank_index, MAX_BANK_ANGLE_DEGREES])
	var total_length: float = 0.0
	if centerline.size() >= MIN_SAMPLES:
		for index in range(centerline.size()):
			var point: Variant = centerline[index]
			if not (point is Vector3):
				errors.append("centerline[%d] must be a Vector3" % index)
				continue
			var point_vector: Vector3 = point
			if not is_finite(point_vector.x) or not is_finite(point_vector.y) or not is_finite(point_vector.z):
				errors.append("centerline[%d] contains a non-finite coordinate" % index)
			var next_point: Variant = centerline[(index + 1) % centerline.size()]
			if next_point is Vector3:
				var next_vector: Vector3 = next_point
				var segment_length: float = point_vector.distance_to(next_vector)
				total_length += segment_length
				if segment_length < MIN_SEGMENT_LENGTH:
					errors.append("centerline segment %d is shorter than %.2f metres" % [index, MIN_SEGMENT_LENGTH])
				elif segment_length > MAX_SEGMENT_LENGTH:
					errors.append("centerline segment %d exceeds %.1f metres" % [index, MAX_SEGMENT_LENGTH])
			if index > 0 and centerline[index - 1] is Vector3:
				var previous_vector: Vector3 = centerline[index - 1]
				var horizontal_distance: float = Vector2(point_vector.x - previous_vector.x, point_vector.z - previous_vector.z).length()
				if horizontal_distance > MIN_SEGMENT_LENGTH:
					var grade: float = absf(point_vector.y - previous_vector.y) / horizontal_distance
					if grade > MAX_GRADE_RATIO:
						errors.append("centerline grade at sample %d exceeds %.2f" % [index, MAX_GRADE_RATIO])
	var checkpoints: Array = definition.get("checkpoints", [])
	var previous_checkpoint := -1
	for checkpoint_index in range(checkpoints.size()):
		var sample_index := int(checkpoints[checkpoint_index])
		if sample_index < 0 or sample_index >= centerline.size():
			errors.append("checkpoint %d references an out-of-range sample" % checkpoint_index)
		elif sample_index <= previous_checkpoint:
			errors.append("checkpoints must be strictly increasing and ordered")
		previous_checkpoint = sample_index
	var sectors: Array = definition.get("sectors", [])
	var previous_sector := -1
	for sector_index in range(sectors.size()):
		var sample_index := int(sectors[sector_index])
		if sample_index < 0 or sample_index >= centerline.size():
			errors.append("sector %d references an out-of-range sample" % sector_index)
		elif sample_index <= previous_sector:
			errors.append("sector samples must be strictly increasing and ordered")
		previous_sector = sample_index
	if centerline.size() >= MIN_SAMPLES and centerline[0] is Vector3 and centerline[centerline.size() - 1] is Vector3:
		var first_point: Vector3 = centerline[0]
		var last_point: Vector3 = centerline[centerline.size() - 1]
		var average_segment_length: float = total_length / float(centerline.size())
		var closing_distance: float = last_point.distance_to(first_point)
		if closing_distance > maxf(MIN_SEGMENT_LENGTH, average_segment_length * 1.75):
			errors.append("route closure gap exceeds 1.75 times the average segment length")
	return {"valid": errors.is_empty(), "errors": errors, "version": version, "sample_count": centerline.size()}

## Stable route hash for repeatable generator output and cache keys.
static func fingerprint(definition: Dictionary) -> String:
	var centerline: Array = definition.get("centerline", [])
	var canonical := "v%d|w%.4f|" % [int(definition.get("version", -1)), float(definition.get("road_width", 0.0))]
	for point in centerline:
		if point is Vector3:
			canonical += "%.4f,%.4f,%.4f;" % [point.x, point.y, point.z]
	canonical += "|bank:"
	for bank_angle in definition.get("bank_angles_degrees", []):
		canonical += "%.4f," % float(bank_angle)
	canonical += "|checkpoints:"
	for sample_index in definition.get("checkpoints", []):
		canonical += "%d," % int(sample_index)
	canonical += "|sectors:"
	for sample_index in definition.get("sectors", []):
		canonical += "%d," % int(sample_index)
	return canonical.sha256_text()
