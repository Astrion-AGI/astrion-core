extends SceneTree

const Pipeline = preload("res://scripts/research/vie_automotive_lbd_pipeline.gd")
const Store = preload("res://scripts/research/lbd_dataset_store.gd")
const DATASET_PATH := "user://lbd-regression/vie-pipeline.jsonl"

func _initialize() -> void:
	var absolute_path := ProjectSettings.globalize_path(DATASET_PATH)
	if FileAccess.file_exists(DATASET_PATH):
		DirAccess.remove_absolute(absolute_path)
	var lecture := {
		"entries": [
			{
				"videoUrl": "https://example.org/automotive-track-test",
				"videoTitle": "Automotive track test",
				"timestampSeconds": 15.0,
				"timestampKind": "player_time",
				"width": 1280,
				"height": 720,
				"sha256": "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789",
				"observation": "A race car visibly rolls toward the outside of the corner.",
				"status": "analyzed"
			},
			{
				"videoUrl": "https://example.org/automotive-track-test",
				"videoTitle": "Automotive track test",
				"timestampSeconds": 18.0,
				"timestampKind": "player_time",
				"width": 1280,
				"height": 720,
				"sha256": "",
				"observation": "",
				"status": "not_individually_verified"
			}
		],
		"timeline": [
			{"type": "transcript", "videoUrl": "https://example.org/automotive-track-test", "timestampSeconds": 9.0, "text": "The driver brakes before turn four.", "status": "transcribed"}
		]
	}
	var result := Pipeline.ingest_lecture(lecture, DATASET_PATH)
	_assert(result.get("ok", false), "A valid VIE lecture should ingest and persist.")
	_assert(int(result.get("importedCount", 0)) == 2, "Visual and transcript evidence should become two LBD records.")
	_assert(int(result.get("persistedCount", 0)) == 2, "Both records should be persisted locally.")
	_assert(int(result.get("skippedUnverified", 0)) == 1, "Unverified frames must be counted but not imported.")
	var loaded := Store.load_records(DATASET_PATH)
	_assert(loaded.get("ok", false), "The integrated LBD dataset should load.")
	_assert(loaded.get("records", []).size() == 2, "The persisted dataset should contain the visual and transcript records.")
	if loaded.get("records", []).size() == 2:
		_assert(loaded.records[0].review.status == "pending", "VIE evidence must remain pending human review.")
		_assert(loaded.records[1].observation.evidenceType == "transcript_claim", "Transcript evidence must remain distinct.")

	DirAccess.remove_absolute(absolute_path)
	DirAccess.remove_absolute(ProjectSettings.globalize_path("user://lbd-regression"))
	if _failed:
		quit(1)
	else:
		print("ASTRION VIE automotive LBD pipeline regression passed.")
		quit(0)


var _failed := false

func _assert(condition: bool, message: String) -> void:
	if not condition:
		_failed = true
		push_error("ASTRION VIE automotive LBD pipeline regression failed: " + message)
