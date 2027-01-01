extends SceneTree

const Pipeline = preload("res://scripts/research/vie_automotive_lbd_pipeline.gd")
const Store = preload("res://scripts/research/lbd_dataset_store.gd")

func _initialize() -> void:
	var args := OS.get_cmdline_user_args()
	if args.size() < 2:
		push_error("Usage: godot --headless --path games/astrion-racing --script res://tools/vie_lbd_ingest_cli.gd -- <vie-lecture.json> <pending-review.jsonl>")
		quit(2)
		return

	var lecture_file := FileAccess.open(args[0], FileAccess.READ)
	if lecture_file == null:
		push_error("Could not open the VIE lecture artifact.")
		quit(2)
		return
	var parsed: Variant = JSON.parse_string(lecture_file.get_as_text())
	lecture_file.close()
	if not parsed is Dictionary:
		push_error("VIE lecture artifact must contain a JSON object.")
		quit(2)
		return

	var before: Dictionary = Store.load_records()
	if not before.get("ok", false):
		push_error("Could not inspect the existing LBD dataset before ingestion.")
		quit(1)
		return
	var previous_ids := {}
	for existing_value in before.get("records", []):
		if existing_value is Dictionary:
			previous_ids[str(existing_value.get("recordId", ""))] = true

	var ingestion: Dictionary = Pipeline.ingest_lecture(parsed)
	if not ingestion.get("ok", false):
		push_error("ASTRION LBD ingestion failed: " + str(ingestion.get("error", "unknown error")))
		print("ASTRION_LBD_INGEST_RESULT=" + JSON.stringify(ingestion))
		quit(1)
		return
	if int(ingestion.get("importedCount", 0)) < 1:
		push_error("VIE lecture produced no individually analyzed frame records; refusing an empty LBD handoff.")
		print("ASTRION_LBD_INGEST_RESULT=" + JSON.stringify(ingestion))
		quit(1)
		return

	var loaded: Dictionary = Store.load_records()
	if not loaded.get("ok", false):
		push_error("Could not verify the persisted LBD dataset.")
		quit(1)
		return
	var records: Array = loaded.get("records", [])
	var new_record_count := 0
	var pending_count := 0
	var accepted_count := 0
	for record_value in records:
		if not record_value is Dictionary:
			continue
		var record_id := str(record_value.get("recordId", ""))
		if previous_ids.has(record_id):
			continue
		new_record_count += 1
		var review: Dictionary = record_value.get("review", {})
		if str(review.get("status", "")) == "pending":
			pending_count += 1
		elif str(review.get("status", "")) == "accepted":
			accepted_count += 1
	if new_record_count != int(ingestion.get("persistedCount", 0)) or pending_count != new_record_count or accepted_count != 0:
		push_error("Every newly persisted AI-derived VIE record must remain pending review; pre-existing human-reviewed records are preserved.")
		quit(1)
		return

	var dataset_file := FileAccess.open(Store.DEFAULT_DATASET_PATH, FileAccess.READ)
	if dataset_file == null:
		push_error("Persisted LBD dataset could not be reopened for artifact export.")
		quit(1)
		return
	var export_file := FileAccess.open(args[1], FileAccess.WRITE)
	if export_file == null:
		dataset_file.close()
		push_error("Could not write the pending-review JSONL artifact.")
		quit(1)
		return
	export_file.store_string(dataset_file.get_as_text())
	export_file.flush()
	export_file.close()
	dataset_file.close()

	var summary := {
		"ok": true,
		"importedCount": int(ingestion.get("importedCount", 0)),
		"persistedCount": int(ingestion.get("persistedCount", 0)),
		"skippedUnverified": int(ingestion.get("skippedUnverified", 0)),
		"pendingReviewCount": pending_count,
		"acceptedCount": accepted_count,
		"datasetExport": args[1]
	}
	print("ASTRION_LBD_INGEST_RESULT=" + JSON.stringify(summary))
	quit(0)
