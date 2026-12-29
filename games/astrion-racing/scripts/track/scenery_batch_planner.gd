extends RefCounted
class_name SceneryBatchPlanner

## Converts deterministic scenery anchors into bounded, asset-keyed MultiMesh batches.
## Asset instantiation and resource loading remain the caller's responsibility.
const MAX_BATCH_SIZE := 1024
const MIN_BATCH_SIZE := 16
const MAX_ASSET_TYPES := 64

static func build(anchor_result: Dictionary, asset_ids: Array[String], batch_size: int = 256) -> Dictionary:
	if not anchor_result.get("valid", false):
		return {"valid": false, "errors": ["anchor_result must be valid"]}
	if not anchor_result.has("anchors") or not (anchor_result["anchors"] is Array):
		return {"valid": false, "errors": ["anchor_result must contain an anchors array"]}
	if asset_ids.is_empty() or asset_ids.size() > MAX_ASSET_TYPES:
		return {"valid": false, "errors": ["asset_ids must contain between 1 and %d entries" % MAX_ASSET_TYPES]}
	if batch_size < MIN_BATCH_SIZE or batch_size > MAX_BATCH_SIZE:
		return {"valid": false, "errors": ["batch_size must be between %d and %d" % [MIN_BATCH_SIZE, MAX_BATCH_SIZE]]}
	var seen_assets: Dictionary = {}
	for asset_id in asset_ids:
		if asset_id.strip_edges().is_empty() or seen_assets.has(asset_id):
			return {"valid": false, "errors": ["asset ids must be non-empty and unique"]}
		seen_assets[asset_id] = true
	var anchors: Array = anchor_result["anchors"]
	if anchors.size() > 10000:
		return {"valid": false, "errors": ["anchor count exceeds the 10000-placement safety limit"]}
	var batches: Array[Dictionary] = []
	var active_batch_by_asset: Dictionary = {}
	for anchor_index in range(anchors.size()):
		var anchor: Dictionary = anchors[anchor_index]
		if not anchor.has("transform") or not (anchor["transform"] is Transform3D):
			return {"valid": false, "errors": ["anchor %d has no Transform3D" % anchor_index]}
		var source_transform: Transform3D = anchor["transform"]
		if not _is_finite_transform(source_transform):
			return {"valid": false, "errors": ["anchor %d has a non-finite transform" % anchor_index]}
		if not anchor.has("side") or int(anchor["side"]) not in [-1, 1]:
			return {"valid": false, "errors": ["anchor %d has an invalid side" % anchor_index]}
		var side_offset := 1 if int(anchor["side"]) > 0 else 0
		var asset_index := posmod(anchor_index + side_offset, asset_ids.size())
		var asset_id: String = asset_ids[asset_index]
		var batch_index := int(active_batch_by_asset.get(asset_id, -1))
		if batch_index < 0 or batches[batch_index]["transforms"].size() >= batch_size:
			batch_index = batches.size()
			batches.append({"asset_id": asset_id, "transforms": []})
			active_batch_by_asset[asset_id] = batch_index
		var stable_seed := ("%s|%d|%s" % [str(anchor_result.get("placement_fingerprint", "")), anchor_index, asset_id]).hash()
		var yaw := float(posmod(stable_seed, 6283)) / 1000.0
		var scale_factor := 0.88 + float(posmod(stable_seed >> 8, 25)) / 100.0
		var varied_basis := source_transform.basis.rotated(Vector3.UP, yaw).scaled(Vector3.ONE * scale_factor)
		batches[batch_index]["transforms"].append(Transform3D(varied_basis, source_transform.origin))
	var instance_count := 0
	for batch in batches:
		instance_count += batch["transforms"].size()
	return {
		"valid": true,
		"batches": batches,
		"batch_count": batches.size(),
		"instance_count": instance_count,
		"route_fingerprint": str(anchor_result.get("route_fingerprint", "")),
		"placement_fingerprint": str(anchor_result.get("placement_fingerprint", "")),
		"batch_fingerprint": ("%s|assets=%s|size=%d" % [str(anchor_result.get("placement_fingerprint", "")), ",".join(asset_ids), batch_size]).sha256_text()
	}

static func _is_finite_transform(value: Transform3D) -> bool:
	return _is_finite_vector(value.origin) and _is_finite_vector(value.basis.x) and _is_finite_vector(value.basis.y) and _is_finite_vector(value.basis.z)

static func _is_finite_vector(value: Vector3) -> bool:
	return is_finite(value.x) and is_finite(value.y) and is_finite(value.z)
