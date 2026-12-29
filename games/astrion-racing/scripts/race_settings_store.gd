extends RefCounted
class_name RaceSettingsStore

const SETTINGS_PATH := "user://astrion_racing_settings.cfg"
const DEFAULT_TRACK_ID := "night_city_circuit"
const HARBOURLINE_TRACK_ID := "astrion-harbourline-grand-prix-v1"
const ALLOWED_TRACK_IDS := [DEFAULT_TRACK_ID, HARBOURLINE_TRACK_ID]

static func load_track_id(path: String = SETTINGS_PATH) -> String:
	var config := ConfigFile.new()
	if config.load(path) != OK:
		return DEFAULT_TRACK_ID
	var stored := str(config.get_value("racing", "track_id", DEFAULT_TRACK_ID))
	return stored if ALLOWED_TRACK_IDS.has(stored) else DEFAULT_TRACK_ID

static func save_track_id(track_id: String, path: String = SETTINGS_PATH) -> bool:
	if not ALLOWED_TRACK_IDS.has(track_id):
		return false
	var config := ConfigFile.new()
	var load_error := config.load(path)
	if load_error != OK and load_error != ERR_FILE_NOT_FOUND:
		return false
	config.set_value("racing", "track_id", track_id)
	return config.save(path) == OK
