extends RefCounted
class_name VIEAutomotiveLBDPipeline

## One-call local pipeline: VIE lecture artifact -> validated LBD records -> local JSONL.
## No network calls, cloud writes, physical calibration or automatic vehicle edits occur.

const Importer = preload("res://scripts/research/vie_lbd_importer.gd")
const Store = preload("res://scripts/research/lbd_dataset_store.gd")

static func ingest_lecture(lecture: Dictionary, dataset_path: String = Store.DEFAULT_DATASET_PATH) -> Dictionary:
	var imported := Importer.import_lecture(lecture)
	var records: Array = imported.get("records", [])
	var persisted := Store.append_records(records, dataset_path)
	if not persisted.get("ok", false):
		return {
			"ok": false,
			"error": str(persisted.get("error", "LBD persistence failed.")),
			"importedCount": records.size(),
			"rejected": imported.get("rejected", []),
			"skippedUnverified": int(imported.get("skippedUnverified", 0))
		}
	return {
		"ok": true,
		"importedCount": records.size(),
		"persistedCount": int(persisted.get("appended", 0)),
		"duplicateCount": int(persisted.get("skippedDuplicates", 0)),
		"totalDatasetRecords": int(persisted.get("totalRecords", 0)),
		"rejected": imported.get("rejected", []),
		"skippedUnverified": int(imported.get("skippedUnverified", 0)),
		"datasetPath": dataset_path
	}
