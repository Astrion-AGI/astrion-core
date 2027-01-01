extends RefCounted
class_name LBDObservationValidator

## Validates the safety-critical provenance and evidence fields of one VIE LBD record.
## Full structural constraints remain documented in research/lbd-observation.schema.json.

const TIMESTAMP_KINDS := ["player_time", "capture_offset", "transcript_time"]
const REVIEW_STATUSES := ["pending", "accepted", "rejected", "blocked_no_evidence"]
const EVIDENCE_TYPES := ["directly_observed", "inferred_hypothesis", "transcript_claim", "ai_visual_interpretation"]
const FRAME_MIME_TYPES := ["image/jpeg", "image/png", "image/webp"]
const CAMERA_VIEWS := ["onboard", "chase", "trackside", "pit", "studio", "gameplay_chase", "front", "front_three_quarter", "side", "opposite_side", "rear_three_quarter", "rear", "top", "unknown"]

static func validate_record(record: Dictionary) -> Dictionary:
	var errors: Array[String] = []
	if str(record.get("schemaVersion", "")) != "1.0":
		errors.append("schemaVersion must be 1.0.")
	var record_id := str(record.get("recordId", ""))
	if record_id.length() < 8 or record_id.length() > 128:
		errors.append("recordId must contain 8 to 128 characters.")

	var source: Variant = record.get("source")
	if not source is Dictionary:
		errors.append("source must be an object.")
	else:
		var source_url := str(source.get("url", ""))
		if not source_url.begins_with("https://"):
			errors.append("source.url must use HTTPS.")
		if str(source.get("title", "")).strip_edges().is_empty():
			errors.append("source.title is required.")
		if str(source.get("platform", "")).strip_edges().is_empty():
			errors.append("source.platform is required.")
		if str(source.get("captureMode", "")).is_empty():
			errors.append("source.captureMode is required.")

	var timestamp: Variant = record.get("timestamp")
	if not timestamp is Dictionary:
		errors.append("timestamp must be an object.")
	else:
		var timestamp_value: Variant = timestamp.get("valueSeconds")
		if not (timestamp_value is int or timestamp_value is float) or not is_finite(float(timestamp_value)) or float(timestamp_value) < 0.0:
			errors.append("timestamp.valueSeconds must be a finite non-negative number.")
		if not TIMESTAMP_KINDS.has(str(timestamp.get("kind", ""))):
			errors.append("timestamp.kind must explicitly identify player time, capture offset or transcript time.")

	if record.has("frame"):
		var frame: Variant = record["frame"]
		if not frame is Dictionary:
			errors.append("frame must be an object when present.")
		else:
			var digest := str(frame.get("sha256", ""))
			if digest.length() != 64 or not _is_hex(digest):
				errors.append("frame.sha256 must be a 64-character hexadecimal SHA-256 digest.")
			if not FRAME_MIME_TYPES.has(str(frame.get("mimeType", ""))):
				errors.append("frame.mimeType is unsupported.")
			for dimension in ["width", "height"]:
				var size: Variant = frame.get(dimension)
				var numeric_size := size is int or size is float
				var whole_size := numeric_size and is_finite(float(size)) and is_equal_approx(float(size), roundf(float(size)))
				if not whole_size or int(size) < 64 or int(size) > 16384:
					errors.append("frame.%s must be an integer between 64 and 16384." % dimension)

	if record.has("context"):
		var context: Variant = record["context"]
		if not context is Dictionary:
			errors.append("context must be an object when present.")
		elif context.has("cameraView") and not CAMERA_VIEWS.has(str(context.get("cameraView", ""))):
			errors.append("context.cameraView must identify a supported VIE camera view.")

	var observation: Variant = record.get("observation")
	if not observation is Dictionary:
		errors.append("observation must be an object.")
	else:
		if str(observation.get("category", "")).is_empty():
			errors.append("observation.category is required.")
		if str(observation.get("statement", "")).strip_edges().is_empty():
			errors.append("observation.statement is required.")
		if not EVIDENCE_TYPES.has(str(observation.get("evidenceType", ""))):
			errors.append("observation.evidenceType must distinguish observation, inference or transcript claim.")
		var confidence: Variant = observation.get("confidence")
		if not (confidence is int or confidence is float) or not is_finite(float(confidence)) or float(confidence) < 0.0 or float(confidence) > 1.0:
			errors.append("observation.confidence must be between 0 and 1.")
		var measurements: Variant = observation.get("measurements", [])
		if not measurements is Array:
			errors.append("observation.measurements must be an array.")
		else:
			for index in range(measurements.size()):
				var measurement: Variant = measurements[index]
				if not measurement is Dictionary:
					errors.append("measurement %d must be an object." % index)
					continue
				var measured_value: Variant = measurement.get("value")
				if not (measured_value is int or measured_value is float) or not is_finite(float(measured_value)):
					errors.append("measurement %d must have a finite numeric value." % index)
				if str(measurement.get("unit", "")).strip_edges().is_empty():
					errors.append("measurement %d must declare a unit." % index)
				if str(measurement.get("method", "")).strip_edges().is_empty():
					errors.append("measurement %d must declare a method." % index)

	var review: Variant = record.get("review")
	if not review is Dictionary:
		errors.append("review must be an object.")
	else:
		if not REVIEW_STATUSES.has(str(review.get("status", ""))):
			errors.append("review.status is invalid.")
		if not review.has("notes"):
			errors.append("review.notes is required.")

	return {"valid": errors.is_empty(), "errors": errors}


static func _is_hex(value: String) -> bool:
	for character in value.to_lower():
		if not "0123456789abcdef".contains(character):
			return false
	return true
