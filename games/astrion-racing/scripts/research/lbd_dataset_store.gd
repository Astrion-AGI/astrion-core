extends RefCounted
class_name LBDDatasetStore

## Local-first append-only JSONL storage for reviewed VIE LBD observations.
## Writes are restricted to user:// and every record is validated before persistence.

const Validator = preload("res://scripts/research/lbd_observation_validator.gd")
const DEFAULT_DATASET_PATH := "user://lbd/automotive-observations.jsonl"

static func append_records(records: Array, dataset_path: String = DEFAULT_DATASET_PATH) -> Dictionary:
	if not dataset_path.begins_with("user://") or dataset_path.ends_with("/"):
		return {"ok": false, "error": "LBD datasets may only be written beneath user://."}
	var existing_lines: Array[String] = []
	var existing_ids := {}
	if FileAccess.file_exists(dataset_path):
		var read_file := FileAccess.open(dataset_path, FileAccess.READ)
		if read_file == null:
			return {"ok": false, "error": "Could not read the existing LBD dataset."}
		while not read_file.eof_reached():
			var line := read_file.get_line()
			if line.strip_edges().is_empty():
				continue
			var parsed: Variant = JSON.parse_string(line)
			if not parsed is Dictionary:
				read_file.close()
				return {"ok": false, "error": "Existing LBD dataset contains an invalid JSONL record; no changes were written."}
			var validation := Validator.validate_record(parsed)
			if not validation.valid:
				read_file.close()
				return {"ok": false, "error": "Existing LBD dataset contains an invalid record; no changes were written.", "details": validation.errors}
			var existing_id := str(parsed.get("recordId", ""))
			if existing_ids.has(existing_id):
				read_file.close()
				return {"ok": false, "error": "Existing LBD dataset contains duplicate record IDs; no changes were written."}
			existing_ids[existing_id] = true
			existing_lines.append(line)
		read_file.close()

	var new_lines: Array[String] = []
	var skipped_duplicates := 0
	for record_value in records:
		if not record_value is Dictionary:
			return {"ok": false, "error": "Every LBD dataset entry must be an object; no changes were written."}
		var record: Dictionary = record_value
		var validation := Validator.validate_record(record)
		if not validation.valid:
			return {"ok": false, "error": "An LBD record failed validation; no changes were written.", "recordId": str(record.get("recordId", "")), "details": validation.errors}
		var record_id := str(record.get("recordId", ""))
		if existing_ids.has(record_id):
			skipped_duplicates += 1
			continue
		existing_ids[record_id] = true
		new_lines.append(JSON.stringify(record))
	if new_lines.is_empty():
		return {"ok": true, "appended": 0, "skippedDuplicates": skipped_duplicates, "totalRecords": existing_lines.size()}

	var directory_path := dataset_path.get_base_dir()
	var directory_error := DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(directory_path))
	if directory_error != OK and directory_error != ERR_ALREADY_EXISTS:
		return {"ok": false, "error": "Could not create the local LBD dataset directory."}
	var temporary_path := dataset_path + ".tmp"
	var write_file := FileAccess.open(temporary_path, FileAccess.WRITE)
	if write_file == null:
		return {"ok": false, "error": "Could not create the temporary LBD dataset file."}
	for line in existing_lines:
		write_file.store_line(line)
	for line in new_lines:
		write_file.store_line(line)
	write_file.flush()
	write_file.close()
	var rename_error := DirAccess.rename_absolute(ProjectSettings.globalize_path(temporary_path), ProjectSettings.globalize_path(dataset_path))
	if rename_error != OK:
		DirAccess.remove_absolute(ProjectSettings.globalize_path(temporary_path))
		return {"ok": false, "error": "Could not atomically replace the local LBD dataset; the previous dataset was preserved."}
	return {"ok": true, "appended": new_lines.size(), "skippedDuplicates": skipped_duplicates, "totalRecords": existing_lines.size() + new_lines.size()}


static func load_records(dataset_path: String = DEFAULT_DATASET_PATH) -> Dictionary:
	if not dataset_path.begins_with("user://") or dataset_path.ends_with("/"):
		return {"ok": false, "error": "LBD datasets may only be read beneath user://."}
	var records: Array[Dictionary] = []
	if not FileAccess.file_exists(dataset_path):
		return {"ok": true, "records": records}
	var read_file := FileAccess.open(dataset_path, FileAccess.READ)
	if read_file == null:
		return {"ok": false, "error": "Could not read the local LBD dataset."}
	while not read_file.eof_reached():
		var line := read_file.get_line()
		if line.strip_edges().is_empty():
			continue
		var parsed: Variant = JSON.parse_string(line)
		if not parsed is Dictionary:
			read_file.close()
			return {"ok": false, "error": "The local LBD dataset contains malformed JSONL."}
		var validation := Validator.validate_record(parsed)
		if not validation.valid:
			read_file.close()
			return {"ok": false, "error": "The local LBD dataset contains an invalid observation.", "details": validation.errors}
		records.append(parsed)
	read_file.close()
	return {"ok": true, "records": records}
