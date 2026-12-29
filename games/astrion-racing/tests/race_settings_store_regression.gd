extends SceneTree

const Settings = preload("res://scripts/race_settings_store.gd")
const TEST_PATH := "user://astrion_racing_settings_regression.cfg"

func _initialize() -> void:
	DirAccess.remove_absolute(ProjectSettings.globalize_path(TEST_PATH))
	var initial := Settings.load_track_id(TEST_PATH)
	_assert(initial == Settings.DEFAULT_TRACK_ID, "A missing or unreadable track setting must fall back to Night City.")
	_assert(Settings.save_track_id(Settings.HARBOURLINE_TRACK_ID, TEST_PATH), "The selected Harbourline circuit must persist.")
	_assert(Settings.load_track_id(TEST_PATH) == Settings.HARBOURLINE_TRACK_ID, "Harbourline selection must survive a settings reload.")
	_assert(not Settings.save_track_id("untrusted-track-id", TEST_PATH), "Unknown circuit IDs must never be persisted.")
	_assert(Settings.load_track_id(TEST_PATH) == Settings.HARBOURLINE_TRACK_ID, "A rejected track ID must not overwrite the valid selection.")
	_assert(Settings.save_track_id(Settings.DEFAULT_TRACK_ID, TEST_PATH), "The original circuit must remain selectable.")
	_assert(Settings.load_track_id(TEST_PATH) == Settings.DEFAULT_TRACK_ID, "Night City selection must persist as well.")
	DirAccess.remove_absolute(ProjectSettings.globalize_path(TEST_PATH))
	if _failed:
		quit(1)
	else:
		print("ASTRION racing track-selection settings regression passed.")
		quit(0)

var _failed := false
func _assert(condition: bool, message: String) -> void:
	if not condition:
		_failed = true
		push_error("Track-selection settings regression failed: " + message)
