extends SceneTree

const Importer = preload("res://scripts/research/vie_lbd_importer.gd")

func _initialize() -> void:
	var lecture := {
		"status": "partial",
		"entries": [
			{
				"videoUrl": "https://www.youtube.com/watch?v=sample123",
				"videoTitle": "ASTRION INFERNO R in-game camera angle: front",
				"cameraView": "rear_three_quarter",
				"timestampSeconds": 14.25,
				"timestampKind": "capture_offset",
				"width": 1280,
				"height": 720,
				"sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
				"observation": "A red race car rotates toward the outside of the corner.",
				"status": "analyzed"
			},
			{
				"videoUrl": "https://www.youtube.com/watch?v=sample123",
				"videoTitle": "Track test",
				"timestampSeconds": 20.0,
				"timestampKind": "player_time",
				"width": 1280,
				"height": 720,
				"sha256": "",
				"observation": "",
				"status": "not_individually_verified"
			}
		],
		"automotiveObservations": [
			{
				"frameTimestampSeconds": 14.25,
				"frameSha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
				"category": "body_dynamics",
				"statement": "The body rolls toward the outside of the corner.",
				"confidence": 0.78,
				"measurements": [{"metric": "max_speed_mps", "value": 42.0, "unit": "m/s", "method": "Read clearly visible calibrated telemetry."}],
				"unknowns": ["Exact suspension stiffness"]
			}
		],
		"timeline": [
			{"type": "transcript", "videoUrl": "https://www.youtube.com/watch?v=sample123", "timestampSeconds": 8.0, "text": "The driver brakes before turn three.", "status": "transcribed"}
		]
	}
	var result := Importer.import_lecture(lecture)
	var records: Array = result.records
	_assert(records.size() == 2, "Only the verified visual sample and transcript segment should be imported.")
	_assert(int(result.skippedUnverified) == 1, "Unverified frame entries must be skipped.")
	_assert(result.rejected.is_empty(), "The valid fixture must not be rejected.")
	if records.size() == 2:
		var visual: Dictionary = records[0]
		var transcript: Dictionary = records[1]
		_assert(visual.timestamp.kind == "capture_offset", "Capture offsets must remain explicitly labelled.")
		_assert(visual.context.cameraView == "rear_three_quarter", "The exact VIE inspection camera angle must be retained in LBD provenance.")
		_assert(visual.source.captureMode == "owner_screen_share", "Screen-share provenance must be preserved.")
		_assert(visual.observation.evidenceType == "ai_visual_interpretation", "AI descriptions must not be mislabeled as human direct observations.")
		_assert(visual.observation.category == "body_dynamics", "Structured VIE automotive categories must be preserved.")
		_assert(visual.observation.measurements.size() == 1, "Structured VIE automotive measurements must be preserved with their method and unit.")
		_assert(visual.observation.measurements[0].unit == "m/s", "Automotive measurement units must be preserved.")
		_assert(visual.review.status == "pending", "Imported records must never auto-approve themselves.")
		_assert(transcript.timestamp.kind == "transcript_time", "Transcript timestamps must remain distinct.")
		_assert(transcript.observation.evidenceType == "transcript_claim", "Transcript claims must remain separate from visual evidence.")
		_assert(visual.recordId != transcript.recordId, "Records must have distinct stable IDs.")

	var supported_camera_views := [
		"onboard", "chase", "trackside", "pit", "studio",
		"gameplay_chase", "front", "front_three_quarter", "side",
		"opposite_side", "rear_three_quarter", "rear", "top", "unknown"
	]
	for camera_view in supported_camera_views:
		var camera_fixture := lecture.duplicate(true)
		camera_fixture.entries[0].cameraView = camera_view
		var camera_result := Importer.import_lecture(camera_fixture)
		_assert(camera_result.records.size() == 2, "Supported camera view must not block otherwise valid evidence: " + camera_view)
		if camera_result.records.size() > 0:
			_assert(camera_result.records[0].context.cameraView == camera_view, "Importer must preserve the exact supported camera label: " + camera_view)
	var missing_camera := lecture.duplicate(true)
	missing_camera.entries[0].erase("cameraView")
	var missing_camera_result := Importer.import_lecture(missing_camera)
	_assert(missing_camera_result.records.size() == 2, "Missing camera metadata must not block otherwise valid evidence.")
	if missing_camera_result.records.size() > 0:
		_assert(missing_camera_result.records[0].context.cameraView == "unknown", "Camera angle must remain unknown when structured provenance is absent, even if the title contains a camera-angle phrase.")

	var invalid_camera := lecture.duplicate(true)
	invalid_camera.entries[0].cameraView = "front-ish"
	var invalid_camera_result := Importer.import_lecture(invalid_camera)
	_assert(invalid_camera_result.records.size() == 2, "Unsupported camera labels must not discard otherwise valid evidence.")
	if invalid_camera_result.records.size() > 0:
		_assert(invalid_camera_result.records[0].context.cameraView == "unknown", "Unsupported camera labels must fail closed to unknown.")

	var invalid := lecture.duplicate(true)
	invalid.entries[0].sha256 = "broken"
	var invalid_result := Importer.import_lecture(invalid)
	_assert(invalid_result.records.size() == 1, "A malformed visual frame must not be imported; the independent transcript may remain.")
	_assert(invalid_result.rejected.size() == 1, "Malformed frame provenance must be reported.")

	var invalid_time := lecture.duplicate(true)
	invalid_time.entries[0].timestampSeconds = "not-a-time"
	var invalid_time_result := Importer.import_lecture(invalid_time)
	_assert(invalid_time_result.records.size() == 1, "Malformed visual timestamps must be rejected without discarding independent transcript evidence.")
	_assert(invalid_time_result.rejected.size() == 1, "Malformed timestamp provenance must be reported.")

	if _failed:
		quit(1)
	else:
		print("ASTRION VIE-to-LBD importer regression passed.")
		quit(0)


var _failed := false

func _assert(condition: bool, message: String) -> void:
	if not condition:
		_failed = true
		push_error("ASTRION VIE-to-LBD importer regression failed: " + message)
