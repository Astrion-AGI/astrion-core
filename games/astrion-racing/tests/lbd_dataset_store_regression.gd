extends SceneTree

const Store = preload("res://scripts/research/lbd_dataset_store.gd")

const DATASET_PATH := "user://lbd-regression/automotive-test.jsonl"

func _initialize() -> void:
	var absolute_path := ProjectSettings.globalize_path(DATASET_PATH)
	if FileAccess.file_exists(DATASET_PATH):
		DirAccess.remove_absolute(absolute_path)
	var valid_record := {
		"schemaVersion": "1.0",
		"recordId": "vie-lbd-store-0001",
		"source": {"url": "https://example.org/car-video", "title": "Car video", "platform": "example.org", "captureMode": "automated_public_playback"},
		"timestamp": {"valueSeconds": 5.0, "kind": "player_time"},
		"frame": {"sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef", "mimeType": "image/jpeg", "width": 1280, "height": 720},
		"observation": {"category": "body_dynamics", "statement": "Visible body roll during cornering.", "evidenceType": "ai_visual_interpretation", "confidence": 0.6, "measurements": [], "unknowns": ["Exact roll angle"]},
		"review": {"status": "pending", "notes": "Awaiting review."}
	}
	var first := Store.append_records([valid_record, valid_record.duplicate(true)], DATASET_PATH)
	_assert(first.get("ok", false), "A valid LBD record should be persisted.")
	_assert(int(first.get("appended", 0)) == 1, "Duplicate IDs in the same append batch must be deduplicated.")
	_assert(int(first.get("skippedDuplicates", 0)) == 1, "Duplicate count must be reported.")
	var loaded := Store.load_records(DATASET_PATH)
	_assert(loaded.get("ok", false), "Persisted JSONL must load and validate.")
	_assert(loaded.get("records", []).size() == 1, "Exactly one unique record should be loaded.")

	var invalid_record: Dictionary = valid_record.duplicate(true)
	invalid_record["recordId"] = "vie-lbd-invalid-0002"
	invalid_record["source"]["url"] = "http://insecure.example/car"
	var invalid_write := Store.append_records([invalid_record], DATASET_PATH)
	_assert(not invalid_write.get("ok", true), "Invalid records must be rejected.")
	var after_rejection := Store.load_records(DATASET_PATH)
	_assert(after_rejection.get("records", []).size() == 1, "Rejected writes must leave the previous dataset unchanged.")

	var outside_path := Store.append_records([valid_record], "/tmp/should-not-write.jsonl")
	_assert(not outside_path.get("ok", true), "Writes outside user:// must be rejected.")

	if _failed:
		quit(1)
	else:
		print("ASTRION LBD local dataset store regression passed.")
		quit(0)
	DirAccess.remove_absolute(absolute_path)
	DirAccess.remove_absolute(ProjectSettings.globalize_path("user://lbd-regression"))


var _failed := false

func _assert(condition: bool, message: String) -> void:
	if not condition:
		_failed = true
		push_error("ASTRION LBD dataset store regression failed: " + message)
