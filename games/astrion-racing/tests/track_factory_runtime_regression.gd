extends SceneTree

const Route = preload("res://scripts/track/track_definition.gd")
const Factory = preload("res://scripts/track/track_factory_runtime.gd")
const Scenery = preload("res://scripts/track/scenery_anchor_generator.gd")
const Planner = preload("res://scripts/track/scenery_batch_planner.gd")
const Builder = preload("res://scripts/track/scenery_multimesh_builder.gd")
const COUNT := 64

func _initialize() -> void:
	call_deferred("_run_regressions")

func _run_regressions() -> void:
	var points: Array[Vector3] = []
	for index in range(COUNT):
		var angle := TAU * float(index) / float(COUNT)
		points.append(Vector3(100.0 * cos(angle), 1.5 * sin(angle), 140.0 * sin(angle)))
	var definition := {"version": Route.CURRENT_VERSION, "road_width": 18.0, "centerline": points, "checkpoints": [0, 16, 32, 48], "sectors": [21, 42]}
	var result: Dictionary = Factory.build(definition)
	_assert(result["valid"], "A valid route must compose into a runtime circuit scene.")
	if result["valid"]:
		var factory_root: Node3D = result["root"]
		_assert(factory_root.name == "ASTRIONGeneratedCircuit", "Factory root must have a stable scene identity.")
		_assert(factory_root.get_node_or_null("GeneratedRoad") is MeshInstance3D, "Factory must create a rendered road mesh.")
		_assert(factory_root.get_node_or_null("GeneratedKerbs") is MeshInstance3D, "Factory must create alternating kerb geometry.")
		_assert(factory_root.get_node_or_null("GeneratedRunoff") is MeshInstance3D, "Factory must create left/right runoff geometry.")
		var collision_body := factory_root.get_node_or_null("GeneratedRoadCollision") as StaticBody3D
		_assert(collision_body != null, "Factory must create a static road collision body.")
		if collision_body != null:
			var collision := collision_body.get_node("RoadConcaveCollision") as CollisionShape3D
			_assert(collision.shape is ConcavePolygonShape3D, "Road collision must use a static concave polygon shape.")
			if collision.shape is ConcavePolygonShape3D:
				_assert((collision.shape as ConcavePolygonShape3D).get_faces().size() == result["collision_face_count"], "Collision shape must contain the exact generated road faces.")
		var gates := factory_root.get_node_or_null("GeneratedCheckpointGates") as Node3D
		_assert(gates != null and gates.get_child_count() == 4, "Factory must create one marker node per checkpoint.")
		_assert(result["checkpoint_count"] == 4, "Factory summary must report the checkpoint count.")
		_assert(result["barrier_guide_count"] == COUNT * 2, "Factory must validate and expose both barrier guide paths.")
		_assert(result["barrier_paths"]["left_points"].size() == COUNT and result["barrier_paths"]["right_points"].size() == COUNT, "Factory must return both complete barrier guide paths.")
		_assert(result["road_sample_count"] == COUNT, "Default factory geometry must preserve authored route resolution.")
		factory_root.free()

	var smoothed: Dictionary = Factory.build(definition, {"subdivisions_per_segment": 2})
	_assert(smoothed["valid"], "Runtime factory must compose all track layers from a spline-resampled route.")
	if smoothed["valid"]:
		_assert(smoothed["road_sample_count"] == COUNT * 2, "Road geometry must use the requested spline resolution.")
		_assert(smoothed["barrier_guide_count"] == COUNT * 4, "Barrier guides must use the same spline sample space as the road.")
		var smooth_gates := smoothed["root"].get_node("GeneratedCheckpointGates") as Node3D
		_assert(smooth_gates.get_child_count() == 4, "Spline remapping must preserve all checkpoint gates.")
		_assert(smooth_gates.get_child(1).get_meta("sample_index") == 32, "Checkpoint indices must be remapped to the denser sample space.")
		smoothed["root"].free()

	var banked := definition.duplicate(true)
	banked["bank_angles_degrees"] = []
	for index in range(COUNT):
		banked["bank_angles_degrees"].append(8.0)
	var banked_factory: Dictionary = Factory.build(banked, {"subdivisions_per_segment": 2})
	_assert(banked_factory["valid"], "Runtime factory must compose all circuit layers from a banked spline route.")
	if banked_factory["valid"]:
		_assert(banked_factory["banked_sample_count"] == COUNT * 2, "Factory must preserve interpolated banking in road geometry.")
		_assert(banked_factory["barrier_guide_count"] == COUNT * 4, "Banked barrier guides must share the spline sample space.")
		var banked_root: Node3D = banked_factory["root"]
		var banked_road: MeshInstance3D = banked_root.get_node("GeneratedRoad")
		var banked_road_arrays: Array = banked_road.mesh.surface_get_arrays(0)
		var banked_road_vertices: PackedVector3Array = banked_road_arrays[Mesh.ARRAY_VERTEX]
		_assert(banked_road_vertices[1].y > banked_road_vertices[0].y, "Factory road mesh must retain the positive bank direction.")
		var banked_gates: Node3D = banked_root.get_node("GeneratedCheckpointGates")
		_assert(banked_gates.get_child(0).transform.basis.y.x < -0.05, "Factory checkpoint gates must align to the banked surface.")
		banked_root.free()
	var anchors: Dictionary = Scenery.build(definition, 24.0, 18.0)
	var assets: Array[String] = ["lamp_modular", "tree_cypress"]
	var plan: Dictionary = Planner.build(anchors, assets, 64)
	var catalog := {"lamp_modular": BoxMesh.new(), "tree_cypress": SphereMesh.new()}
	var with_scenery: Dictionary = Factory.build(definition, {"scenery_batch_result": plan, "scenery_mesh_catalog": catalog})
	var offset_scenery: Dictionary = Factory.build(definition, {"scenery_batch_result": plan, "scenery_mesh_catalog": catalog, "scenery_local_offsets": {"lamp_modular": Vector3(0.0, 2.0, 0.0), "tree_cypress": Vector3(0.0, 5.0, 0.0)}})
	_assert(with_scenery["valid"], "Factory must optionally attach validated MultiMesh scenery.")
	if with_scenery["valid"]:
		_assert(with_scenery["scenery_instance_count"] == anchors["anchor_count"], "Factory must preserve every scenery placement.")
		_assert(with_scenery["root"].get_node_or_null("ASTRIONSceneryMultiMesh") is Node3D, "Factory must attach the generated MultiMesh root.")
		_assert(offset_scenery["valid"], "Factory must accept validated per-asset local placement offsets.")
		if offset_scenery["valid"]:
			root.add_child(with_scenery["root"])
			root.add_child(offset_scenery["root"])
			await process_frame
			var base_batches: Node3D = with_scenery["root"].get_node("ASTRIONSceneryMultiMesh")
			var offset_batches: Node3D = offset_scenery["root"].get_node("ASTRIONSceneryMultiMesh")
			var base_applied: Dictionary = Builder.apply_pending_transforms(base_batches)
			var offset_applied: Dictionary = Builder.apply_pending_transforms(offset_batches)
			_assert(base_applied["valid"] and offset_applied["valid"], "Static scenery transforms must materialize after both circuit roots enter the SceneTree.")
			print("ASTRION deferred scenery results: base=%s offset=%s base_in_tree=%s offset_in_tree=%s" % [str(base_applied), str(offset_applied), str(base_batches.is_inside_tree()), str(offset_batches.is_inside_tree())])
			for batch_index in range(offset_batches.get_child_count()):
				var base_batch := base_batches.get_child(batch_index) as MultiMeshInstance3D
				var offset_batch := offset_batches.get_child(batch_index) as MultiMeshInstance3D
				var expected_offset := 2.0 if offset_batch.name.begins_with("Scenery_lamp_modular") else 5.0
				var base_buffer: PackedFloat32Array = RenderingServer.multimesh_get_buffer(base_batch.multimesh.get_rid())
				var offset_buffer: PackedFloat32Array = RenderingServer.multimesh_get_buffer(offset_batch.multimesh.get_rid())
				_assert(base_buffer.size() == base_batch.multimesh.instance_count * 12 and offset_buffer.size() == offset_batch.multimesh.instance_count * 12, "MultiMesh transform buffers must contain twelve floats per 3D instance.")
				_assert(absf(base_buffer[3]) > 1.0 and absf(offset_buffer[3]) > 1.0, "MultiMesh instance buffers must retain their generated world-space positions.")
				if base_buffer.size() >= 12 and offset_buffer.size() >= 12:
					var expected_vertical_delta: float = base_buffer[5] * expected_offset
					_assert(is_equal_approx(offset_buffer[7] - base_buffer[7], expected_vertical_delta), "MultiMesh builder must persist the basis-scaled per-asset local offset in its row-major instance buffer.")
				_assert(offset_batch.physics_interpolation_mode == Node.PHYSICS_INTERPOLATION_MODE_OFF, "Static scenery MultiMesh nodes must opt out of Godot physics interpolation.")
		with_scenery["root"].free()
		if offset_scenery["valid"]:
			offset_scenery["root"].free()
	_assert(not Factory.build(definition, {"scenery_batch_result": plan})["valid"], "Partial scenery options must be rejected.")
	_assert(not Factory.build({"version": -1})["valid"], "Invalid TrackDefinition input must be rejected.")
	if _failed:
		quit(1)
		return
	print("ASTRION runtime track factory regression checks passed")
	quit(0)

var _failed := false
func _assert(condition: bool, message: String) -> void:
	if not condition:
		_failed = true
		push_error("TrackFactoryRuntime regression failed: " + message)
