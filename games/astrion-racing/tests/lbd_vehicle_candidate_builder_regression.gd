extends SceneTree

const Builder = preload("res://scripts/research/lbd_vehicle_candidate_builder.gd")

func _initialize() -> void:
	var records := [
		_measurement_record("record-mass-0001", "https://example.org/video-a", 1240.0),
		_measurement_record("record-mass-0002", "https://example.org/video-b", 1260.0),
		_measurement_record("record-mass-0003", "https://example.org/video-c", 1250.0)
	]
	var result := Builder.build_candidates(records, {"mass": 1300.0})
	_assert(result.candidates.size() == 1, "Two or more independent accepted sources should produce one candidate.")
	if result.candidates.size() == 1:
		var candidate: Dictionary = result.candidates[0]
		_assert(candidate.parameter == "mass", "Mass measurements must map to the mass parameter.")
		_assert(is_equal_approx(float(candidate.candidateValue), 1250.0), "Candidate should use the median, not an arbitrary reading.")
		_assert(candidate.unit == "kg", "Candidate units must be preserved.")
		_assert(candidate.evidenceRecordIds.size() == 3, "All contributing record IDs must be retained.")
		_assert(candidate.status == "proposed", "A candidate must never be auto-accepted for the game.")
		_assert(is_equal_approx(float(candidate.baselineValue), 1300.0), "The current baseline must remain visible for comparison.")

	var single_source := [_measurement_record("record-mass-0004", "https://example.org/one-video", 1200.0)]
	var withheld_result := Builder.build_candidates(single_source)
	_assert(withheld_result.candidates.is_empty(), "A single video source must not create a parameter candidate.")
	_assert(withheld_result.withheld.size() == 1, "Insufficient independent evidence must be reported.")

	var unreviewed := _measurement_record("record-mass-0005", "https://example.org/unreviewed", 1200.0)
	unreviewed.review.status = "pending"
	var ai_interpretation := _measurement_record("record-mass-0006", "https://example.org/ai", 1200.0)
	ai_interpretation.observation.evidenceType = "ai_visual_interpretation"
	var wrong_unit := _measurement_record("record-mass-0007", "https://example.org/unit", 1200.0)
	wrong_unit.observation.measurements[0].unit = "lbs"
	var filtered := Builder.build_candidates([unreviewed, ai_interpretation, wrong_unit])
	_assert(filtered.candidates.is_empty(), "Pending, AI-interpreted and unit-mismatched readings must not calibrate the car.")

	if _failed:
		quit(1)
	else:
		print("ASTRION LBD vehicle candidate builder regression passed.")
		quit(0)


func _measurement_record(record_id: String, source_url: String, value: float) -> Dictionary:
	return {
		"schemaVersion": "1.0",
		"recordId": record_id,
		"source": {"url": source_url, "title": "Instrumented vehicle test", "platform": "example.org", "captureMode": "automated_public_playback"},
		"timestamp": {"valueSeconds": 10.0, "kind": "player_time"},
		"observation": {
			"category": "other",
			"statement": "A calibrated mass value is displayed in the instrumented test footage.",
			"evidenceType": "directly_observed",
			"confidence": 0.9,
			"measurements": [{"metric": "mass_kg", "value": value, "unit": "kg", "method": "Read calibrated onboard test display."}],
			"unknowns": []
		},
		"review": {"status": "accepted", "notes": "Test fixture accepted."}
	}


var _failed := false

func _assert(condition: bool, message: String) -> void:
	if not condition:
		_failed = true
		push_error("ASTRION LBD candidate builder regression failed: " + message)
