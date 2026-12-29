extends RefCounted
class_name SceneryMultiMeshBuilder

## Materializes a validated scenery batch plan as bounded MultiMeshInstance3D nodes.
## Mesh resources are supplied by the caller; this builder performs no file or network access.
const MAX_BATCH_SIZE := 1024
const MAX_BATCHES := 10000

static func build(batch_result: Dictionary, mesh_catalog: Dictionary, local_offsets: Dictionary = {}) -> Dictionary:
	if not batch_result.get("valid", false):
		return {"valid": false, "errors": ["batch_result must be valid"]}
	if not batch_result.has("batches") or not (batch_result["batches"] is Array):
		return {"valid": false, "errors": ["batch_result must contain a batches array"]}
	var batches: Array = batch_result["batches"]
	if batches.size() > MAX_BATCHES:
		return {"valid": false, "errors": ["batch count exceeds %d" % MAX_BATCHES]}
	var root := Node3D.new()
	root.name = "ASTRIONSceneryMultiMesh"
	var instance_count := 0
	var asset_ids: Dictionary = {}
	for batch_index in range(batches.size()):
		var batch: Dictionary = batches[batch_index]
		var asset_id := str(batch.get("asset_id", "")).strip_edges()
		if asset_id.is_empty():
			root.free()
			return {"valid": false, "errors": ["batch %d has an empty asset id" % batch_index]}
		if not mesh_catalog.has(asset_id) or not (mesh_catalog[asset_id] is Mesh):
			root.free()
			return {"valid": false, "errors": ["mesh catalog has no Mesh resource for asset '%s'" % asset_id]}
		if not batch.has("transforms") or not (batch["transforms"] is Array):
			root.free()
			return {"valid": false, "errors": ["batch %d has no transforms array" % batch_index]}
		var transforms: Array = batch["transforms"]
		if transforms.is_empty() or transforms.size() > MAX_BATCH_SIZE:
			root.free()
			return {"valid": false, "errors": ["batch %d must contain between 1 and %d transforms" % [batch_index, MAX_BATCH_SIZE]]}
		var local_offset: Variant = Vector3.ZERO
		for offset_key in local_offsets.keys():
			if str(offset_key).strip_edges() == asset_id:
				local_offset = local_offsets[offset_key]
				break
		if not (local_offset is Vector3) or not _is_finite_vector(local_offset):
			root.free()
			return {"valid": false, "errors": ["asset '%s' has an invalid local offset" % asset_id]}
		var pending_transforms: Array[Transform3D] = []
		for transform_index in range(transforms.size()):
			if not (transforms[transform_index] is Transform3D):
				root.free()
				return {"valid": false, "errors": ["batch %d transform %d is not a Transform3D" % [batch_index, transform_index]]}
			var source_transform: Transform3D = transforms[transform_index]
			var adjusted_origin: Vector3 = source_transform.origin + source_transform.basis * local_offset
			var instance_transform := Transform3D(source_transform.basis, adjusted_origin)
			if not _is_finite_transform(instance_transform):
				root.free()
				return {"valid": false, "errors": ["batch %d transform %d is non-finite" % [batch_index, transform_index]]}
			pending_transforms.append(instance_transform)
		var multimesh := MultiMesh.new()
		multimesh.transform_format = MultiMesh.TRANSFORM_3D
		multimesh.mesh = mesh_catalog[asset_id]
		multimesh.instance_count = transforms.size()
		var instance := MultiMeshInstance3D.new()
		instance.name = "Scenery_%s_%03d" % [asset_id.validate_node_name(), batch_index]
		# Godot's MultiMesh interpolation buffers are only stable after this static node enters the SceneTree.
		# Keep the node interpolation-off and defer its immutable instance buffer until after parenting.
		instance.physics_interpolation_mode = Node.PHYSICS_INTERPOLATION_MODE_OFF
		instance.multimesh = multimesh
		instance.set_meta("pending_transforms", pending_transforms)
		root.add_child(instance)
		instance_count += transforms.size()
		asset_ids[asset_id] = true
	return {
		"valid": true,
		"root": root,
		"batch_count": batches.size(),
		"instance_count": instance_count,
		"asset_type_count": asset_ids.size(),
		"batch_fingerprint": str(batch_result.get("batch_fingerprint", "")),
		"route_fingerprint": str(batch_result.get("route_fingerprint", "")),
		"placement_fingerprint": str(batch_result.get("placement_fingerprint", ""))
	}

static func apply_pending_transforms(root: Node3D) -> Dictionary:
	if root == null or not root.is_inside_tree():
		return {"valid": false, "errors": ["scenery root must be inside the SceneTree before instance transforms are applied"]}
	var applied_count := 0
	for child in root.get_children():
		if not (child is MultiMeshInstance3D) or not child.has_meta("pending_transforms"):
			continue
		var instance := child as MultiMeshInstance3D
		instance.physics_interpolation_mode = Node.PHYSICS_INTERPOLATION_MODE_OFF
		var pending: Variant = instance.get_meta("pending_transforms")
		if not (pending is Array) or instance.multimesh == null or pending.size() != instance.multimesh.instance_count:
			return {"valid": false, "errors": ["scenery batch '%s' has an invalid pending transform buffer" % instance.name]}
		var transform_buffer := PackedFloat32Array()
		transform_buffer.resize(pending.size() * 12)
		for transform_index in range(pending.size()):
			if not (pending[transform_index] is Transform3D) or not _is_finite_transform(pending[transform_index]):
				return {"valid": false, "errors": ["scenery batch '%s' contains an invalid pending transform" % instance.name]}
			var transform: Transform3D = pending[transform_index]
			var data_index := transform_index * 12
			# RenderingServer MultiMesh buffer layout is row-major: basis columns interleaved by row, then origin.
			transform_buffer[data_index] = transform.basis.x.x
			transform_buffer[data_index + 1] = transform.basis.y.x
			transform_buffer[data_index + 2] = transform.basis.z.x
			transform_buffer[data_index + 3] = transform.origin.x
			transform_buffer[data_index + 4] = transform.basis.x.y
			transform_buffer[data_index + 5] = transform.basis.y.y
			transform_buffer[data_index + 6] = transform.basis.z.y
			transform_buffer[data_index + 7] = transform.origin.y
			transform_buffer[data_index + 8] = transform.basis.x.z
			transform_buffer[data_index + 9] = transform.basis.y.z
			transform_buffer[data_index + 10] = transform.basis.z.z
			transform_buffer[data_index + 11] = transform.origin.z
		# Bulk buffer assignment avoids the Godot 4.4/4.5 per-instance interpolation-buffer edge case.
		RenderingServer.multimesh_set_buffer(instance.multimesh.get_rid(), transform_buffer)
		instance.remove_meta("pending_transforms")
		applied_count += pending.size()
	return {"valid": true, "instance_count": applied_count}

static func _is_finite_transform(value: Transform3D) -> bool:
	return _is_finite_vector(value.origin) and _is_finite_vector(value.basis.x) and _is_finite_vector(value.basis.y) and _is_finite_vector(value.basis.z)

static func _is_finite_vector(value: Vector3) -> bool:
	return is_finite(value.x) and is_finite(value.y) and is_finite(value.z)
