extends SceneTree

func _initialize() -> void:
	call_deferred("_run_preview_regression")

func _run_preview_regression() -> void:
	var packed: PackedScene = load("res://scenes/harbourline_preview.tscn")
	_assert(packed != null, "Harbourline preview scene must load.")
	if packed == null:
		quit(1)
		return
	var preview: Node3D = packed.instantiate()
	root.add_child(preview)
	await process_frame
	await process_frame
	_assert(preview.get_meta("preview_valid", false), "Harbourline preview must generate a valid circuit: %s" % str(preview.get_meta("preview_error", "")))
	_assert(preview.get_node_or_null("HarbourlineDuskEnvironment") is WorldEnvironment, "Preview must include its dusk environment.")
	_assert(preview.get_node_or_null("HarbourlineOverviewCamera") is Camera3D, "Preview must include an overview camera.")
	_assert(preview.get_node_or_null("HarbourlineGround") is MeshInstance3D, "Preview must include a ground plane.")
	var circuit := preview.get_node_or_null("HarbourlineCircuit") as Node3D
	_assert(circuit != null, "Preview must attach the generated Harbourline circuit.")
	if circuit != null:
		_assert(circuit.get_node_or_null("GeneratedRoad") is MeshInstance3D, "Preview must include the generated road.")
		_assert(circuit.get_node_or_null("GeneratedKerbs") is MeshInstance3D, "Preview must include generated kerbs.")
		_assert(circuit.get_node_or_null("GeneratedRunoff") is MeshInstance3D, "Preview must include generated runoff.")
		var barriers := circuit.get_node_or_null("HarbourlineBarriers") as MultiMeshInstance3D
		_assert(barriers != null and barriers.multimesh.instance_count == 1024, "Preview barriers must be batched into one bounded MultiMesh.")
		var scenery := circuit.get_node_or_null("ASTRIONSceneryMultiMesh") as Node3D
		_assert(scenery != null and scenery.get_child_count() == 5, "Preview must include all five bounded scenery batches.")
		if scenery != null:
			for batch in scenery.get_children():
				_assert(batch is MultiMeshInstance3D and batch.multimesh.instance_count > 0, "Every preview scenery batch must contain instanced geometry.")
				if batch is MultiMeshInstance3D:
					var bounds: AABB = batch.multimesh.mesh.get_aabb()
					var buffer: PackedFloat32Array = RenderingServer.multimesh_get_buffer(batch.multimesh.get_rid())
					_assert(buffer.size() == batch.multimesh.instance_count * 12, "Preview scenery must retain complete 3D instance buffers.")
					var bottom := buffer[7] + bounds.position.y * buffer[5]
					_assert(bottom > -23.0, "Preview scenery must clear the -24m terrain plane.")
		var gates := circuit.get_node_or_null("GeneratedCheckpointGates") as Node3D
		_assert(gates != null and gates.get_child_count() == 4, "Preview must include all four checkpoint gates.")
		if gates != null:
			_assert(gates.get_child(0).get_child_count() == 3, "Checkpoint gates must have visible posts and a crossbeam.")
		_assert(circuit.get_node_or_null("HarbourlineStartFinishLine") is MeshInstance3D, "Preview must include the start/finish line.")
		_assert(preview.get_meta("road_sample_count", 0) == 512, "Preview must use the refined 512-sample road.")
		_assert(preview.get_meta("scenery_instance_count", 0) > 0, "Preview must report generated scenery instances.")
	var preview_valid := bool(preview.get_meta("preview_valid", false))
	preview.queue_free()
	if _failed or not preview_valid:
		quit(1)
	else:
		quit(0)

var _failed := false
func _assert(condition: bool, message: String) -> void:
	if not condition:
		_failed = true
		push_error("Harbourline preview regression failed: " + message)
