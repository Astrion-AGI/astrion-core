extends RefCounted

## Small local-only record store. No network or account data is used.
const DEFAULT_PATH := "user://astrion_racing_records.cfg"

static func load_track_records(track_id: String, file_path: String = DEFAULT_PATH) -> Dictionary:
	var config := ConfigFile.new()
	var load_result := config.load(file_path)
	if load_result != OK and load_result != ERR_FILE_NOT_FOUND:
		return {"best_lap": -1.0, "best_sectors": [-1.0, -1.0, -1.0]}
	var section := "track_" + track_id
	var raw_sectors: Variant = config.get_value(section, "best_sectors", [-1.0, -1.0, -1.0])
	var sectors: Array[float] = []
	for index in range(3):
		var value: Variant = raw_sectors[index] if raw_sectors is Array and index < raw_sectors.size() else -1.0
		sectors.append(float(value))
	return {
		"best_lap": maxf(float(config.get_value(section, "best_lap", -1.0)), -1.0),
		"best_sectors": sectors,
		"best_race_time": maxf(float(config.get_value(section, "best_race_time", -1.0)), -1.0),
		"best_finish_position": maxi(int(config.get_value(section, "best_finish_position", 0)), 0)
	}

static func save_track_records(track_id: String, best_lap: float, best_sectors: Array, file_path: String = DEFAULT_PATH) -> bool:
	var config := ConfigFile.new()
	var load_result := config.load(file_path)
	if load_result != OK and load_result != ERR_FILE_NOT_FOUND:
		return false
	var section := "track_" + track_id
	config.set_value(section, "best_lap", maxf(best_lap, -1.0))
	var normalized_sectors: Array[float] = []
	for index in range(3):
		var value: Variant = best_sectors[index] if index < best_sectors.size() else -1.0
		normalized_sectors.append(maxf(float(value), -1.0))
	config.set_value(section, "best_sectors", normalized_sectors)
	return config.save(file_path) == OK

static func save_race_records(track_id: String, race_time: float, finish_position: int, file_path: String = DEFAULT_PATH) -> bool:
	if race_time <= 0.0 or finish_position <= 0:
		return false
	var config := ConfigFile.new()
	var load_result := config.load(file_path)
	if load_result != OK and load_result != ERR_FILE_NOT_FOUND:
		return false
	var section := "track_" + track_id
	var previous_time := float(config.get_value(section, "best_race_time", -1.0))
	var previous_position := int(config.get_value(section, "best_finish_position", 0))
	if previous_time <= 0.0 or race_time < previous_time:
		config.set_value(section, "best_race_time", race_time)
	if previous_position <= 0 or finish_position < previous_position:
		config.set_value(section, "best_finish_position", finish_position)
	return config.save(file_path) == OK
