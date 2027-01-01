extends RefCounted
class_name LBDVehicleCandidateBuilder

## Produces auditable parameter candidates only from accepted, directly observed,
## method-described measurements. It never changes a vehicle configuration.

const METRIC_MAP := {
	"mass_kg": {"parameter": "mass", "unit": "kg"},
	"yaw_inertia_kg_m2": {"parameter": "yaw_inertia", "unit": "kg*m^2"},
	"wheelbase_m": {"parameter": "wheelbase", "unit": "m"},
	"front_cornering_stiffness_n_per_rad": {"parameter": "front_cornering_stiffness", "unit": "N/rad"},
	"rear_cornering_stiffness_n_per_rad": {"parameter": "rear_cornering_stiffness", "unit": "N/rad"},
	"friction_coefficient": {"parameter": "friction_coefficient", "unit": "1"},
	"max_engine_force_n": {"parameter": "max_engine_force", "unit": "N"},
	"max_brake_force_n": {"parameter": "max_brake_force", "unit": "N"},
	"drag_coefficient": {"parameter": "drag_coefficient", "unit": "1"},
	"max_speed_mps": {"parameter": "max_speed", "unit": "m/s"},
	"max_steering_angle_rad": {"parameter": "max_steering_angle", "unit": "rad"}
}

static func build_candidates(records: Array, baseline_values: Dictionary = {}) -> Dictionary:
	var samples_by_metric := {}
	for record_value in records:
		if not record_value is Dictionary:
			continue
		var record: Dictionary = record_value
		if str(record.get("review", {}).get("status", "")) != "accepted":
			continue
		var observation: Dictionary = record.get("observation", {})
		if str(observation.get("evidenceType", "")) != "directly_observed":
			continue
		var source_url := str(record.get("source", {}).get("url", ""))
		if not source_url.begins_with("https://"):
			continue
		var measurements: Variant = observation.get("measurements", [])
		if not measurements is Array:
			continue
		for measurement_value in measurements:
			if not measurement_value is Dictionary:
				continue
			var measurement: Dictionary = measurement_value
			var metric := str(measurement.get("metric", ""))
			if not METRIC_MAP.has(metric):
				continue
			var definition: Dictionary = METRIC_MAP[metric]
			if str(measurement.get("unit", "")) != str(definition.unit):
				continue
			if str(measurement.get("method", "")).strip_edges().is_empty():
				continue
			var raw_value: Variant = measurement.get("value", null)
			if not (raw_value is int or raw_value is float) or not is_finite(float(raw_value)):
				continue
			if not samples_by_metric.has(metric):
				samples_by_metric[metric] = []
			samples_by_metric[metric].append({
				"value": float(raw_value),
				"sourceUrl": source_url,
				"recordId": str(record.get("recordId", "")),
				"confidence": clampf(float(observation.get("confidence", 0.0)), 0.0, 1.0),
				"method": str(measurement.get("method", "")).strip_edges()
			})

	var candidates: Array[Dictionary] = []
	var withheld: Array[Dictionary] = []
	for metric in samples_by_metric:
		var samples: Array = samples_by_metric[metric]
		var independent_sources := {}
		var values: Array[float] = []
		var record_ids: Array[String] = []
		var confidence_total := 0.0
		var methods := {}
		for sample in samples:
			independent_sources[sample.sourceUrl] = true
			values.append(float(sample.value))
			if not record_ids.has(str(sample.recordId)):
				record_ids.append(str(sample.recordId))
			confidence_total += float(sample.confidence)
			methods[str(sample.method)] = true
		if independent_sources.size() < 2:
			withheld.append({
				"metric": metric,
				"readingCount": samples.size(),
				"independentSourceCount": independent_sources.size(),
				"reason": "At least two independent accepted video sources are required."
			})
			continue
		values.sort()
		var lower := values[0]
		var upper := values[values.size() - 1]
		var median := _median(values)
		var definition: Dictionary = METRIC_MAP[metric]
		var parameter := str(definition.parameter)
		var candidate := {
			"schemaVersion": "1.0",
			"candidateId": _candidate_id(metric, record_ids),
			"parameter": parameter,
			"candidateValue": median,
			"unit": str(definition.unit),
			"evidenceRecordIds": record_ids,
			"evidenceBasis": "Median of %d accepted directly observed readings from %d independent sources; observed range %.6g to %.6g %s." % [values.size(), independent_sources.size(), lower, upper, str(definition.unit)],
			"estimationMethod": "Median aggregation; uncertainty is half the observed range. Measurement methods: " + ", ".join(methods.keys()),
			"uncertainty": {
				"kind": "bounded_range",
				"value": (upper - lower) / 2.0,
				"lowerBound": lower,
				"upperBound": upper
			},
			"confidence": confidence_total / samples.size(),
			"simulatorMapping": "Requires engineering review before mapping to the production vehicle controller.",
			"status": "proposed"
		}
		if baseline_values.has(parameter) and (baseline_values[parameter] is int or baseline_values[parameter] is float):
			candidate["baselineValue"] = float(baseline_values[parameter])
		candidates.append(candidate)
	return {"candidates": candidates, "withheld": withheld}


static func _median(values: Array[float]) -> float:
	var count := values.size()
	if count == 0:
		return 0.0
	var middle := count / 2
	if count % 2 == 1:
		return values[middle]
	return (values[middle - 1] + values[middle]) / 2.0


static func _candidate_id(metric: String, record_ids: Array[String]) -> String:
	var sorted_ids := record_ids.duplicate()
	sorted_ids.sort()
	var context := HashingContext.new()
	context.start(HashingContext.HASH_SHA256)
	context.update((metric + "|" + "|".join(sorted_ids)).to_utf8_buffer())
	return "lbd-candidate-" + context.finish().hex_encode().substr(0, 32)
