extends RefCounted
class_name VIELBDImporter

## Converts the public, bounded lecture artifact returned by VIE buildFrameLecture()
## into pending ASTRION Little Big Data records. It never promotes evidence to accepted.

const Validator = preload("res://scripts/research/lbd_observation_validator.gd")

static func import_lecture(lecture: Dictionary) -> Dictionary:
	var records: Array[Dictionary] = []
	var rejected: Array[Dictionary] = []
	var skipped_unverified := 0
	var seen := {}

	var entries: Variant = lecture.get("entries", [])
	if not entries is Array:
		return {"records": records, "rejected": [{"reason": "lecture.entries must be an array"}], "skippedUnverified": 0}
	for entry_value in entries:
		if not entry_value is Dictionary:
			rejected.append({"reason": "VIE frame entry is not an object"})
			continue
		var entry: Dictionary = entry_value
		if str(entry.get("status", "")) != "analyzed" or str(entry.get("observation", "")).strip_edges().is_empty():
			skipped_unverified += 1
			continue
		var timestamp_kind := str(entry.get("timestampKind", ""))
		var raw_timestamp: Variant = entry.get("timestampSeconds", null)
		if not _valid_timestamp(raw_timestamp):
			rejected.append({"reason": "VIE frame timestamp must be a finite non-negative number", "source": str(entry.get("videoUrl", ""))})
			continue
		if not ["player_time", "capture_offset"].has(timestamp_kind):
			rejected.append({"reason": "unsupported VIE frame timestamp kind", "source": str(entry.get("videoUrl", ""))})
			continue
		var frame_hash := str(entry.get("sha256", "")).to_lower()
		var source_url := str(entry.get("videoUrl", ""))
		var frame := {
			"sha256": frame_hash,
			"mimeType": "image/jpeg",
			"width": int(entry.get("width", 0)),
			"height": int(entry.get("height", 0))
		}
		var record := _base_record(source_url, str(entry.get("videoTitle", "")), timestamp_kind, float(raw_timestamp), "visual")
		record["recordId"] = _stable_id(source_url, timestamp_kind, float(entry.get("timestampSeconds", -1.0)), frame_hash)
		record["frame"] = frame
		record["observation"] = {
			"category": "other",
			"statement": str(entry.get("observation", "")).strip_edges(),
			"evidenceType": "ai_visual_interpretation",
			"confidence": 0.5,
			"measurements": [],
			"unknowns": ["AI visual description is not a calibrated physical measurement."]
		}
		var validation := Validator.validate_record(record)
		if not validation.valid:
			rejected.append({"recordId": record.recordId, "errors": validation.errors})
			continue
		if seen.has(record.recordId):
			continue
		seen[record.recordId] = true
		records.append(record)

	var timeline: Variant = lecture.get("timeline", [])
	if timeline is Array:
		for event_value in timeline:
			if not event_value is Dictionary:
				continue
			var event: Dictionary = event_value
			if str(event.get("type", "")) != "transcript":
				continue
			var transcript_text := str(event.get("text", "")).strip_edges()
			if transcript_text.is_empty() or str(event.get("status", "")) != "transcribed":
				continue
			var transcript_url := str(event.get("videoUrl", ""))
			var transcript_timestamp: Variant = event.get("timestampSeconds", null)
			if not _valid_timestamp(transcript_timestamp):
				rejected.append({"reason": "VIE transcript timestamp must be a finite non-negative number", "source": transcript_url})
				continue
			var transcript_record := _base_record(transcript_url, "", "transcript_time", float(transcript_timestamp), "transcript")
			transcript_record["recordId"] = _stable_id(transcript_url, "transcript_time", float(transcript_timestamp), transcript_text)
			transcript_record["observation"] = {
				"category": "other",
				"statement": transcript_text,
				"evidenceType": "transcript_claim",
				"confidence": 0.35,
				"measurements": [],
				"unknowns": ["Transcript statements are claims, not independently verified vehicle measurements."]
			}
			transcript_record["transcript"] = {"text": transcript_text, "source": "platform_caption"}
			var transcript_validation := Validator.validate_record(transcript_record)
			if not transcript_validation.valid:
				rejected.append({"recordId": transcript_record.recordId, "errors": transcript_validation.errors})
				continue
			if seen.has(transcript_record.recordId):
				continue
			seen[transcript_record.recordId] = true
			records.append(transcript_record)

	return {"records": records, "rejected": rejected, "skippedUnverified": skipped_unverified}


static func _base_record(source_url: String, source_title: String, timestamp_kind: String, timestamp_seconds: float, evidence_kind: String) -> Dictionary:
	var host := _host_from_url(source_url)
	var capture_mode := "transcript_only"
	if evidence_kind == "visual":
		capture_mode = "owner_screen_share" if timestamp_kind == "capture_offset" else "automated_public_playback"
	return {
		"schemaVersion": "1.0",
		"recordId": "pending-record-id",
		"source": {
			"url": source_url,
			"title": source_title if not source_title.strip_edges().is_empty() else host,
			"platform": host,
			"captureMode": capture_mode
		},
		"timestamp": {"valueSeconds": timestamp_seconds, "kind": timestamp_kind},
		"observation": {},
		"review": {"status": "pending", "notes": "Imported from VIE lecture; awaiting human/evidence review."}
	}


static func _stable_id(source_url: String, timestamp_kind: String, timestamp_seconds: float, evidence: String) -> String:
	var context := HashingContext.new()
	context.start(HashingContext.HASH_SHA256)
	context.update((source_url + "|" + timestamp_kind + "|" + str(timestamp_seconds) + "|" + evidence).to_utf8_buffer())
	return "vie-lbd-" + context.finish().hex_encode().substr(0, 32)


static func _host_from_url(source_url: String) -> String:
	var url := source_url.strip_edges()
	if not url.begins_with("https://"):
		return ""
	var without_scheme := url.trim_prefix("https://")
	return without_scheme.get_slice("/", 0).get_slice("?", 0).get_slice("#", 0).to_lower()


static func _valid_timestamp(value: Variant) -> bool:
	return (value is int or value is float) and is_finite(float(value)) and float(value) >= 0.0
