extends SceneTree

const Validator = preload("res://scripts/research/lbd_observation_validator.gd")

func _initialize() -> void:
	var valid_record := {
		"schemaVersion": "1.0",
		"recordId": "vie-car-0001",
		"source": {
			"url": "https://example.org/track-test",
			"title": "Track test",
			"platform": "Example",
			"captureMode": "owner_screen_share"
		},
		"timestamp": {"valueSeconds": 12.5, "kind": "capture_offset", "playbackAdvancementVerified": false},
		"frame": {
			"sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
			"mimeType": "image/jpeg",
			"width": 1280,
			"height": 720
		},
		"observation": {
			"category": "body_dynamics",
			"statement": "Visible body roll toward the outside of the corner.",
			"evidenceType": "directly_observed",
			"confidence": 0.72,
			"measurements": [],
			"unknowns": ["Exact roll angle"]
		},
		"review": {"status": "pending", "notes": "Awaiting evidence review."}
	}
	_assert(Validator.validate_record(valid_record).get("valid", false), "A provenance-complete observation should validate.")

	var supported_camera_views := [
		"onboard", "chase", "trackside", "pit", "studio",
		"gameplay_chase", "front", "front_three_quarter", "side",
		"opposite_side", "rear_three_quarter", "rear", "top", "unknown"
	]
	for camera_label in supported_camera_views:
		var camera_view: Dictionary = valid_record.duplicate(true)
		camera_view["context"] = {"cameraView": camera_label}
		_assert(Validator.validate_record(camera_view).get("valid", false), "Every schema-supported VIE camera view must validate: " + camera_label)

	var invalid_camera_view: Dictionary = valid_record.duplicate(true)
	invalid_camera_view["context"] = {"cameraView": "frontish"}
	_assert(not Validator.validate_record(invalid_camera_view).get("valid", true), "Unknown camera-view labels must be rejected.")

	var malformed_camera_context: Dictionary = valid_record.duplicate(true)
	malformed_camera_context["context"] = "side"
	_assert(not Validator.validate_record(malformed_camera_context).get("valid", true), "Camera provenance context must be an object when present.")

	var missing_provenance: Dictionary = valid_record.duplicate(true)
	missing_provenance["source"]["url"] = "http://example.org/track-test"
	_assert(not Validator.validate_record(missing_provenance).get("valid", true), "Non-HTTPS source URLs must be rejected.")

	var invalid_digest: Dictionary = valid_record.duplicate(true)
	invalid_digest["frame"]["sha256"] = "not-a-hash"
	_assert(not Validator.validate_record(invalid_digest).get("valid", true), "Malformed frame hashes must be rejected.")

	var invented_precision: Dictionary = valid_record.duplicate(true)
	invented_precision["observation"]["measurements"] = [{"metric": "braking_force", "value": 12000.0, "unit": "", "method": ""}]
	_assert(not Validator.validate_record(invented_precision).get("valid", true), "Measurements without units and methods must be rejected.")

	var mislabeled_time: Dictionary = valid_record.duplicate(true)
	mislabeled_time["timestamp"]["kind"] = "guess"
	_assert(not Validator.validate_record(mislabeled_time).get("valid", true), "Ambiguous timestamp semantics must be rejected.")

	if _failed:
		quit(1)
	else:
		print("ASTRION LBD observation validator regression passed.")
		quit(0)


var _failed := false

func _assert(condition: bool, message: String) -> void:
	if not condition:
		_failed = true
		push_error("ASTRION LBD validator regression failed: " + message)
